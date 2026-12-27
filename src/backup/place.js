// The files of a backup destination as they lie there (ADR 0099), for what restic itself neither says
// nor does, since it reads nothing of a destination that does not open or has no configuration: which
// keys and other files it holds, what one of them holds, and taking one away. rclone, which the backup's image holds, reaches a
// folder, an S3 storage and an SFTP server as well as its own remotes, by the access restic has, and a
// REST server answers for its own files. What restic reaches otherwise, Azure, Google Cloud Storage
// and Swift, is not reached here.

// What reached the destination's files and failed, as rclone or the server said it.
export class PlaceFailure extends Error {}

// The remote as rclone's settings in the environment make it, by a name of its own.
const REMOTE = 'place';
const remoteOf = (settings) => Object.fromEntries(Object.entries(settings).map(([name, value]) => [`RCLONE_CONFIG_${REMOTE.toUpperCase()}_${name}`, value]));
const joined = (root, path) => (path === '' ? root : `${root}${root.endsWith(':') || root.endsWith('/') ? '' : '/'}${path}`);

// Where the repository `repository` lies for rclone, { root, environment }, with the access
// `variables` and ssh's settings in the file `sshConfig`; or null where rclone is not how it is
// reached here.
export function rcloneOf(repository, { variables = {}, sshConfig }) {
  if (repository.startsWith('/')) return { root: repository, environment: {} };
  if (repository.startsWith('rclone:')) return { root: repository.slice('rclone:'.length), environment: {} };
  if (repository.startsWith('sftp:')) {
    const url = repository.startsWith('sftp://') ? new URL(repository) : null;
    const [, host, path] = url ? [null, `${url.username ? `${decodeURIComponent(url.username)}@` : ''}${url.hostname}`, decodeURIComponent(url.pathname.slice(1))] : /^sftp:([^:]*):(.*)$/.exec(repository) ?? [];
    if (!host || !path) return null;
    return { root: `${REMOTE}:${path}`, environment: remoteOf({ TYPE: 'sftp', SSH: `ssh -F ${sshConfig}${url?.port ? ` -p ${url.port}` : ''} ${host}`, SHELL_TYPE: 'none' }) };
  }
  if (repository.startsWith('s3:')) {
    const [, scheme = 'https:', endpoint, path] = /^s3:(https?:)?(?:\/\/)?([^/]+)\/(.+)$/.exec(repository) ?? [];
    if (!endpoint) return null;
    const region = variables.AWS_DEFAULT_REGION || /^s3[.-](?:dualstack\.)?([a-z0-9-]+)\.amazonaws\.com$/.exec(endpoint)?.[1] || 'us-east-1';
    return { root: `${REMOTE}:${path.replace(/\/+$/, '')}`, environment: remoteOf({ TYPE: 's3', PROVIDER: 'Other', ENV_AUTH: 'true', ENDPOINT: `${scheme}//${endpoint}`, REGION: region }) };
  }
  return null;
}

// The files a REST server holds of the repository at `address`, as restic's own protocol lists them.
const TYPES = ['keys', 'locks', 'snapshots', 'index', 'data'];
function restPlace(address, { RESTIC_REST_USERNAME: user, RESTIC_REST_PASSWORD: password }, get) {
  const url = new URL(address.endsWith('/') ? address : `${address}/`);
  const name = user ?? decodeURIComponent(url.username);
  url.username = '';
  const ask = async (path, init = {}) => {
    const answer = await Promise.resolve(get(new URL(path, url), { ...init, headers: { accept: 'application/vnd.x.restic.rest.v2', ...(name ? { authorization: `Basic ${Buffer.from(`${name}:${password ?? ''}`).toString('base64')}` } : {}) } })).catch((error) => {
      throw new PlaceFailure(error.cause?.message ?? error.message);
    });
    if (!answer.ok && answer.status !== 404) throw new PlaceFailure(`the server answered ${answer.status}`);
    return answer;
  };
  // The names in the folder `type`, none where there is none.
  const named = async (type) => {
    const answer = await ask(`${type}/`);
    return answer.ok ? (await answer.json()).map(({ name: file }) => file) : [];
  };
  return {
    keys: () => named('keys'),
    // The protocol says of no file when it was written.
    times: async () => new Map(),
    async files({ deep = true } = {}) {
      const files = (await ask('config', { method: 'HEAD' })).ok ? ['config'] : [];
      for (const type of deep ? TYPES : []) files.push(...(await named(type)).map((file) => `${type}/${file}`));
      return files;
    },
    read: async (path) => (await ask(path)).text(),
    remove: async (path) => void await ask(path, { method: 'DELETE' }),
  };
}

// The files of the repository `repository`, or null where they are not reached here: { keys(),
// files({ deep }), times(type), read(path), remove(path) }, `keys()` the keys' IDs alone, and each path
// as restic lays a repository out, `keys/<ID>`, one file twice where the storage keeps two of one name,
// and those of its own folder alone where not `deep`; `times(type)` when each file in the folder `type`
// was written, by its ID, in ms by the storage's clock, one the storage does not say of left out. Each
// throws a PlaceFailure where it fails.
// `run(args, environment)`: rclone, giving { status, out, said }. It is handed a destination of its
// own as an argument, so that `repository` and `variables` are as asVariables() gives them (rclone.js).
export function placeOf(repository, { variables = {}, sshConfig, run, get = fetch }) {
  if (repository.startsWith('rest:')) return restPlace(repository.slice('rest:'.length), variables, get);
  const at = rcloneOf(repository, { variables, sshConfig });
  if (at === null) return null;
  const rclone = async (...args) => {
    const done = await run(args, at.environment).catch((error) => {
      throw new PlaceFailure(error.message);
    });
    if (done.status !== 0) throw new PlaceFailure(done.said.trim().split('\n').at(-1) || `rclone ended with ${done.status}`);
    return done.out;
  };
  const listed = async (root, ...options) => (await rclone('lsf', ...options, '--files-only', root)).split('\n').filter(Boolean);
  return {
    keys: () => listed(joined(at.root, 'keys')),
    files: ({ deep = true } = {}) => listed(at.root, ...(deep ? ['--recursive'] : [])),
    async times(type) {
      const asked = Date.now();
      const files = JSON.parse(await rclone('lsjson', '--files-only', '--no-mimetype', '--use-server-modtime', joined(at.root, type)));
      // rclone gives the moment it is asked for a storage that says none.
      return new Map(files.map(({ Name: file, ModTime: at }) => [file, Date.parse(at)]).filter(([, at]) => at < asked));
    },
    read: (path) => rclone('cat', joined(at.root, path)),
    remove: async (path) => void await rclone('deletefile', joined(at.root, path)),
  };
}
