// A site's Compose project, as the `konzilo` command sees it from the machine whose Docker runs it:
// what `docker compose config` resolves in the site's folder, with the machine's own settings, and
// the few things the command asks of Docker. It reaches a volume only through a throwaway container
// with no network, which mounts what it needs, or a container of a service of the project's own,
// the backup's among them, which collects the site's parts (ADR 0099), and no container gets
// Docker's socket (ADR 0005). On a server, Compose reads the server's settings after the site's
// `.env`, as the server's own `docker compose` does.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { passwordsMissing } from '../developer/local-passwords.js';
import { letContainersRead } from '../developer/person-overlay.js';
import { thisPerson, userOn } from '../developer/person.js';
import { isLocalName } from '../local-names.js';
import { recordedFolders, storeOf } from '../launcher/store.js';
import { heldSite } from '../update/site-hold.js';
import { siteCompose, siteComposeEnvironment } from '../site-compose.js';
import { Refusal } from './refusal.js';

// What the site's Compose project, or Docker, keeps the command from, said in plain words.
export class ProjectRefusal extends Refusal {}

// The volumes an archive takes something of (compose/README.md, What each volume holds): Forgejo's
// data and the service's, which are authoritative, the seed's `state`, which a whole archive
// carries, and the releases, of which it carries the one in use.
export const CARRIED = Object.freeze(['forgejo-data', 'service-data', 'state', 'site-public']);

// The Compose file by which a container that sends an archive, or answers the command, has no log.
const UNLOGGED = fileURLToPath(new URL('unlogged.yaml', import.meta.url));

// How long a container that is going already may take to go, in ms.
const GOING = 30_000;

// The origins the site answers on, as its builder is given them, in the order of its hosts.
const ORIGINS = ['KONZILO_SITE_ORIGIN', 'KONZILO_ADMIN_ORIGIN', 'KONZILO_FORGEJO_ORIGIN', 'KONZILO_PREVIEW_ORIGIN'];

// What the resolved configuration `config`, as `docker compose config --format json` gives it,
// says of the project: its name, the site's, each volume's name in Docker by its name in the
// project, but one it did not make, the core's image and Forgejo's, whether its Compose files build
// the core's, the version of Forgejo it pins, the hosts the site answers on and whether they are a
// local copy's (ADR 0002), and the file the instance's password is read from.
export function projectOf(config) {
  const { builder, forgejo, seed } = config.services ?? {};
  if (!builder || !forgejo || !seed) throw new ProjectRefusal('this folder\'s Compose project is not a Konzilo site: it has no builder, Forgejo or seed. Run the command in the site\'s folder');
  // A volume the project names but did not make, `external`, as a backup destination on a disk of
  // its own may be, is none of the site's, and an import never removes it.
  const volumes = Object.fromEntries(Object.entries(config.volumes ?? {}).filter(([, volume]) => volume?.external !== true).map(([name, volume]) => [name, volume?.name ?? `${config.name}_${name}`]));
  const forgejoVersion = /:(\d+\.\d+\.\d+)(?:-[a-z]+)?(?:@|$)/.exec(forgejo.image)?.[1];
  if (!forgejoVersion) throw new ProjectRefusal(`Forgejo's image, ${forgejo.image}, names no version, which an archive records. Pin it as the core's compose.yaml does`);
  const hosts = [...new Set(ORIGINS.map((name) => builder.environment?.[name]).filter(Boolean).map((origin) => new URL(origin).hostname))];
  return {
    name: config.name,
    site: seed.environment?.KONZILO_SITE ?? config.name,
    volumes,
    images: { core: builder.image, forgejo: forgejo.image },
    // What the site gives its builder: how long it waits for a command, or null where it says
    // nothing, and how much memory it may hold, in bytes.
    builder: { limit: builder.environment?.KONZILO_COMMAND_TIME_LIMIT || null, memory: builder.mem_limit ? String(builder.mem_limit) : null },
    builds: Boolean(seed.build),
    forgejo: forgejoVersion,
    hosts,
    local: hosts.length > 0 && hosts.every(isLocalName),
    instancePassword: config.secrets?.['instance-password']?.file ?? null,
  };
}

// How a person starts the site in its folder, on a server where `server` says so: by Konzilo's command
// on both, since the folder holds no Compose file, so that `docker compose` finds none there.
export const startOf = (server) => (server ? 'konzilo start' : 'konzilo up');

// A command's failure, with what it said.
const failed = (what, { status, stderr }) => new Error(`${what} failed (${status}): ${String(stderr ?? '').trim()}`);

// The environment `environment` Compose is run in from the site's folder `folder`: the release's
// Compose file, the site's folder, and the site's `.env`, its `server.env` after it where the folder
// holds a server's settings, and the release's pins, as every Compose command of a site has them
// (src/site-compose.js, compose/README.md, A site on a server of its own); for `person`, whose files
// a local copy's services may be given a copy of (ADR 0011).
export function composeEnvironment(folder, environment = process.env, { person = thisPerson() } = {}) {
  return siteComposeEnvironment({ site: folder, env: environment, user: userOn({ site: folder, env: environment, person }) });
}

// Docker, as the command uses it, from the site's folder `folder` with the environment `given`, a
// server's settings read as composeEnvironment() says, for `person`: the project's own commands, and
// throwaway containers.
export function dockerOf({ folder, env: given = process.env, person }) {
  const environmentOf = (at) => composeEnvironment(at, given, { person });
  let env = environmentOf(folder);
  // Before anything is done, since an import or a restore takes the site's data away before the
  // first container that reads one of the release's files.
  const copied = Boolean(env.KONZILO_PERSON_USER);
  if (copied) letContainersRead(env);
  // The same, for a container of its own whose answer the command reads, which has no log
  // (unlogged.yaml).
  const unlogged = () => ({ ...env, COMPOSE_FILE: `${env.COMPOSE_FILE}:${UNLOGGED}` });
  // Docker's arguments, a Compose command's with the site's folder, or `at`, as its project's.
  const full = (args, at = folder) => (args[0] === 'compose' ? siteCompose(at, args.slice(1)) : args);
  // Its standard streams, with the open file by which this process holds the site, where it does, so
  // that the site is held until Docker has done what it was asked, though this process is killed.
  const stdio = () => ['pipe', 'pipe', 'pipe', ...(heldSite() === null ? [] : [heldSite()])];
  const sync = (args, { input, at = folder, logged = true } = {}) => {
    const here = logged ? env : unlogged();
    const done = spawnSync('docker', full(args, at), { cwd: at, env: at === folder ? here : environmentOf(at), input, maxBuffer: 1 << 28, stdio: stdio() });
    if (done.error?.code === 'ENOENT') throw new ProjectRefusal('Docker is not installed here, or not on the PATH: run the command on the machine whose Docker runs the site');
    if (done.error) throw done.error;
    return done;
  };
  const must = (args, options) => {
    const done = sync(args, options);
    if (done.status !== 0) throw failed(`docker ${args.slice(0, 2).join(' ')}`, done);
    return done.stdout.toString();
  };
  // The backup's program with `args` in a container of `service`'s own, with no log, since what it
  // says is an archive or a part of one (unlogged.yaml), which starts nothing it depends on: where
  // the services read a copy of the site's folder, that is brought up to now first
  // (compose/person.yaml). `site`: the name of the site whose backups it is to read, where it is
  // another than the project's.
  const programIn = (service, args, { site } = {}) => {
    if (copied) {
      const copying = sync(['compose', '--progress', 'quiet', 'run', '--rm', '--no-deps', '-T', 'person']);
      if (copying.status !== 0) {
        const missing = passwordsMissing({ site: folder, env: given });
        throw missing ? new ProjectRefusal(missing) : failed('copying the site\'s folder for the services', copying);
      }
    }
    return spawn('docker', full(['compose', '--progress', 'quiet', 'run', '--rm', '--no-deps', '-T', ...(site === undefined ? [] : ['--env', `KONZILO_SITE=${site}`]), service, 'node', '/konzilo/bin/konzilo-backup.js', ...args]), { cwd: folder, env: unlogged(), stdio: stdio() });
  };
  // The arguments of a throwaway container: removed when it ends, with no network, with each of
  // `volumes`, by its name in Docker, at its path, and called `name` where it is given one.
  const throwaway = ({ image, volumes = {}, user, entrypoint, name, interactive = false, command }) => [
    'run', '--rm', '--network', 'none', ...(name ? ['--name', name] : []), ...(interactive ? ['-i'] : []),
    ...(user ? ['--user', user] : []),
    ...(entrypoint !== undefined ? ['--entrypoint', entrypoint] : []),
    ...Object.entries(volumes).flatMap(([volume, path]) => ['--volume', `${volume}:${path}`]),
    image, ...command,
  ];
  // The arguments that run a service's command in a container of its own.
  const serviceRun = (service, command, { volumes = [], environment = {} }) => ['compose', '--progress', 'quiet', 'run', '--rm', '--no-deps', '-T', ...volumes.flatMap((volume) => ['--volume', volume]), ...Object.entries(environment).flatMap(([name, value]) => ['--env', `${name}=${value}`]), service, ...command];
  return {
    // The project as `docker compose config` resolves it, of the site's folder, or of `at`, a copy of
    // it as it will be once it has taken an archive's files (project-filled.js).
    project(at = folder) {
      const done = sync(['compose', 'config', '--format', 'json'], { at });
      if (done.status !== 0) {
        const said = `as docker compose config says: ${String(done.stderr).trim().replace(/\.$/, '')}`;
        throw new ProjectRefusal(at === folder ? `this folder's Compose project cannot be read, ${said}. Run the command in the site's folder` : `the site files that would take the place of this folder's make no Compose project that can be read, ${said}. Nothing is changed`);
      }
      return projectOf(JSON.parse(done.stdout));
    },
    // The same Docker, whose Compose has the site go by the name `site`, as if the folder's `.env` said
    // it: a server's own settings, which Compose reads after that, name it still where they do.
    named(site) {
      const settings = join(folder, 'server.env');
      const own = given.KONZILO_SITE ?? (existsSync(settings) ? parseEnv(readFileSync(settings, 'utf8')).KONZILO_SITE : undefined);
      return dockerOf({ folder, env: { ...given, KONZILO_SITE: own ?? site }, person });
    },
    // Reads anew which files Compose is given, once the site's folder holds others.
    filesTaken() {
      env = environmentOf(folder);
    },
    // The same Docker, whose Compose has a project of this process's own in place of the site's,
    // `name`, by which a backup destination is read for a site whose project holds nothing yet. For a
    // container, Compose makes every volume and network its service uses, which would be the site's
    // and pass for its data, while another command may fill the site's meanwhile. `project` is its
    // name, and remove() takes away all it made.
    aside(name) {
      const project = `${name}-reads-${process.pid}`;
      const own = dockerOf({ folder, env: { ...given, COMPOSE_PROJECT_NAME: project }, person });
      return { ...own, project, remove: () => own.compose('down', '--volumes', '--remove-orphans') };
    },
    // What tells whose the project `name` is, { made, recorded }: the folders its services' containers
    // were made from, each once, and those of the sites this account has run Konzilo in, whichever
    // theirs are. One `docker compose run` made, as `konzilo dev` does, holds none of the site's data.
    foldersOf: (name) => ({
      made: [...new Set(must(['ps', '--all', '--filter', `label=com.docker.compose.project=${name}`, '--filter', 'label=com.docker.compose.oneoff=False', '--format', '{{.Label "com.docker.compose.project.working_dir"}}']).split('\n').filter(Boolean))],
      recorded: recordedFolders(storeOf(given)),
    }),
    compose: (...args) => must(['compose', ...args]),
    // The project's command `args`, `input` its standard input.
    composeWith: ({ input }, ...args) => must(['compose', ...args], { input }),
    // Why Docker does not answer this account, its own last words, or null where it does.
    silent() {
      const { status, stderr } = sync(['version', '--format', '{{.Server.Version}}']);
      return status === 0 ? null : String(stderr).trim().split('\n').at(-1);
    },
    // The volumes and networks of the project that its service `service` uses and Docker does not
    // have, by their names there, which a container of the service's would make.
    lacking(service) {
      const config = JSON.parse(must(['compose', 'config', '--format', 'json']));
      const { volumes = [], networks = {} } = config.services[service];
      const uses = { volume: volumes.filter(({ type, source }) => type === 'volume' && source).map(({ source }) => config.volumes[source]), network: Object.keys(networks).map((name) => config.networks[name]) };
      return Object.entries(uses).flatMap(([kind, used]) => {
        const listed = must([kind, 'ls', '--format', '{{.Name}}']).split('\n');
        return used.filter((one) => one?.external !== true && !listed.includes(one?.name)).map((one) => one?.name);
      });
    },
    // When Docker last started the container `id`, a moment, its year 1 where it never did.
    startedAt: (id) => must(['inspect', '--type', 'container', '--format', '{{.State.StartedAt}}', id]).trim(),
    // The volumes of `names` that Docker has.
    existing(names) {
      const listed = new Set(must(['volume', 'ls', '--format', '{{.Name}}']).split('\n'));
      return names.filter((name) => listed.has(name));
    },
    // A volume of the project, made as Compose makes one, so that `docker compose down --volumes`
    // removes it.
    createVolume: (project, volume, name) => must(['volume', 'create', '--label', `com.docker.compose.project=${project}`, '--label', `com.docker.compose.volume=${volume}`, name]),
    removeVolume: (name) => must(['volume', 'rm', name]),
    // The images Docker has by their digests, each `<name>@sha256:<digest>`. One pulled by its digest
    // alone, as the core's are, has no tag, and is listed only among all of them where Docker keeps its
    // images by overlay2, as it does with a server's user namespaces.
    images: () => [...new Set(must(['image', 'ls', '--all', '--digests', '--format', '{{.Repository}}@{{.Digest}}']).split('\n').filter((one) => /@sha256:[0-9a-f]{64}$/.test(one)))],
    // Removes the image `reference`, unless a container uses it, which Docker then refuses.
    removeImage: (reference) => must(['image', 'rm', reference]),
    // Runs a throwaway container to its end, `input` its standard input, and gives what it wrote.
    run: (options) => must(throwaway({ ...options, interactive: options.input !== undefined }), { input: options.input }),
    // Starts a throwaway container, and gives the child process, its streams piped.
    start: (options) => spawn('docker', throwaway({ ...options, interactive: true }), { cwd: folder, env, stdio: stdio() }),
    // Starts the backup's program with `args` in a container of the `collect` service's own, which
    // mounts what the backup mounts, with neither its secrets nor its way out, and gives the child
    // process, its streams piped. Compose says nothing of its own, not even as it builds the image
    // first, which it would otherwise say on the standard output that carries what the program
    // writes.
    collect: (args) => programIn('collect', args),
    // Starts the backup's program with `args` in a container of the `backup` service's own, with its
    // secrets and its way out, to reach a destination, as collect() starts it, for the backups of the
    // site `site` where it is another than the project's.
    backup: (args, options) => programIn('backup', args, options),
    // Runs a service's command in a container of its own, which mounts what the service mounts and
    // `volumes`, `input` its standard input, with no log, and gives what it wrote.
    runService: (service, command, { input, volumes = [] } = {}) => must(serviceRun(service, command, { volumes }), { input, logged: false }),
    // Starts the same, and gives the child process, its streams piped, so that what it writes is read
    // as it writes it, and so that it can be told that this process has gone by its standard input's
    // end. `site`: the folder its container has as the site's, where it is another. `settings`: what
    // the Compose files read beside the project's own. `environment`: what the container's own is
    // beside the service's.
    startService: (service, command, { volumes, site, settings = {}, environment } = {}) => spawn('docker', full(serviceRun(service, command, { volumes, environment })), { cwd: folder, env: { ...env, ...settings, ...(site === undefined ? {} : { KONZILO_SITE_DIR: site }) }, stdio: stdio() }),
    // Starts `command` in the container of `service` that runs, and gives the child process, as
    // startService() does.
    startIn: (service, command) => spawn('docker', full(['compose', 'exec', '-T', service, ...command]), { cwd: folder, env, stdio: stdio() }),
    // Runs Docker's command `args`, one of the project's where it is Compose's, to its end, whatever its
    // status, while this process goes on: { status, signal, stdout, stderr, error }, as spawnSync()
    // gives it, for a program whose status and output say more than that it failed. heard() gives each
    // line it writes on its standard error to `onLine` as it comes.
    done(...args) {
      return this.heard(() => {}, ...args);
    },
    heard: (onLine, ...args) => new Promise((resolve) => {
      const child = spawn('docker', full(args), { cwd: folder, env, stdio: stdio() });
      createInterface({ input: child.stderr }).on('line', onLine);
      const said = { stdout: [], stderr: [] };
      for (const stream of ['stdout', 'stderr']) child[stream].on('data', (chunk) => said[stream].push(chunk));
      const answer = (more) => resolve({ status: null, signal: null, stdout: Buffer.concat(said.stdout).toString(), stderr: Buffer.concat(said.stderr).toString(), ...more });
      child.on('error', (error) => answer({ error }));
      child.on('close', (status, signal) => answer({ status, signal }));
      child.stdin.end();
    }),
    // What the project's one-off containers of `services` left, removed: the containers, and those of
    // its `volumes` and `networks`, by their names in the project, that Docker has. A container that
    // is going already, as one does by itself once it has ended, is waited for, since Docker removes
    // none twice, nor a volume that a container still has.
    sweep({ services, volumes, networks }) {
      const { name } = JSON.parse(must(['compose', 'config', '--format', 'json']));
      const containers = () => services.flatMap((service) => must(['ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${name}`, '--filter', `label=com.docker.compose.service=${service}`]).split('\n').filter(Boolean));
      const until = Date.now() + GOING;
      for (let left = containers(); left.length > 0; left = containers()) {
        const done = sync(['rm', '--force', '--volumes', ...left]);
        if (done.status === 0) break;
        if (Date.now() > until || !/is already in progress|No such container/.test(done.stderr)) throw failed('docker rm --force', done);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      }
      for (const [kind, names] of [['volume', volumes], ['network', networks]]) {
        const listed = must([kind, 'ls', '--format', '{{.Name}}']).split('\n');
        for (const one of names.map((given) => `${name}_${given}`)) if (listed.includes(one)) must([kind, 'rm', one]);
      }
    },
  };
}

// Waits for `child` to end, and gives what it wrote on its standard error, or throws, saying it.
export function ended(child, what) {
  const said = [];
  child.stderr.on('data', (chunk) => said.push(chunk));
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (status) => {
      const text = Buffer.concat(said).toString();
      if (status === 0) resolve(text);
      else reject(new Error(`${what} failed (${status}): ${text.trim()}`));
    });
  });
}
