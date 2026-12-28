// What a Compose project is made of, read from its files, so that a slip shows in a
// minute rather than in the acceptance suite: every image is pinned in one place and
// by its digest, every volume says what it holds, and the proxy's list stands.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MODES } from '../src/update/timer-choice.js';
import { TIMER_SETTINGS, WINDOW } from '../src/update/timer-settings.js';

import { parse } from 'yaml';

import { ARRANGEMENT } from '../src/arrangement.js';
import { MOST_UNPACKED } from '../src/design/zip.js';
import { policySource } from '../src/local-names.js';
import { STATUS_ADDRESS } from '../src/service/status-address.js';
import { MOST_MEMORY } from '../src/trial/room.js';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

// A table of the guide's, by its section's heading: each variable with its default, or null where
// the default is said in words.
const tableOf = (heading) => {
  const readme = read('compose/README.md');
  const start = readme.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `a section ${heading}`);
  const end = readme.indexOf('\n## ', start + 1);
  const rows = readme.slice(start, end < 0 ? undefined : end).matchAll(/^\| `([A-Z_]+)` \| (`[^`]*`|[^|`]+?) \|/gm);
  return Object.fromEntries([...rows].map(([, name, value]) => [name, value.startsWith('`') ? value.slice(1, -1) : null]));
};

const compose = read('compose/compose.yaml');
const versions = read('versions.env');

test('names the images it builds by the site, so that sites on one machine keep their own', () => {
  const built = [...compose.matchAll(/^\s+image: (konzilo-\S+)$/gm)].map(([, reference]) => reference);
  assert.ok(built.length > 0);
  for (const reference of built) assert.match(reference, /^konzilo-(web|builder|service|typesense|backup):\$\{KONZILO_SITE\}$/, reference);
});

// A test's site removes its images by its name, since nothing else does: every one Compose
// builds, so that no run leaves one behind.
test('removes, in the acceptance suites, every image a site\'s Compose builds', () => {
  const built = [...compose.matchAll(/^\s+image: konzilo-([a-z]+):\$\{KONZILO_SITE\}$/gm)].map(([, kind]) => kind);
  const removed = [...read('acceptance/lib/site.js').matchAll(/`konzilo-([a-z]+):\$\{name\}`/g)].map(([, kind]) => kind);
  assert.deepEqual([...new Set(removed)].sort(), [...new Set(built)].sort());
});

test('names every image by a digest from versions.env, and holds no version of its own', () => {
  for (const [, reference] of compose.matchAll(/^\s+image: (\S+)$/gm)) {
    if (reference.startsWith('konzilo-')) continue;
    assert.match(reference, /@sha256:\$\{[A-Z_]+_DIGEST\}$/, reference);
  }
  assert.doesNotMatch(compose, /sha256:[0-9a-f]{8}/);
  for (const [, key] of compose.matchAll(/\$\{([A-Z_]+_DIGEST|FORGEJO|CADDY|NODE_RELEASE|TYPESENSE|MAILPIT)\}/g)) {
    assert.match(versions, new RegExp(`^${key}=`, 'm'), key);
  }
  // Every stage from an image by its digest, but one from nothing, `scratch`, which is no image.
  for (const dockerfile of ['compose/web/Dockerfile', 'compose/builder/Dockerfile', 'compose/service/Dockerfile', 'compose/typesense/Dockerfile', 'compose/backup/Dockerfile']) {
    for (const [, from] of read(dockerfile).matchAll(/^FROM (?:--platform=\S+ )?(\S+)/gm)) {
      if (from !== 'scratch') assert.match(from, /@sha256:\$\{[A-Z_]+_DIGEST\}$/, `${dockerfile}: ${from}`);
    }
  }
});

test('a digest in versions.env is a whole one', () => {
  for (const [, key, value] of versions.matchAll(/^([A-Z_]+_DIGEST)=(.*)$/gm)) {
    assert.match(value, /^[0-9a-f]{64}$/, key);
  }
});

// codeberg.org's registry serves the same image by the same digest, but refuses it, tag and
// digest alike, when it is under load, so that a fresh machine cannot bring a site up.
test('pulls Forgejo from data.forgejo.org, which versions.env says its digest is read from', () => {
  const image = /^\s+image: (\S*forgejo\S*)$/m.exec(compose)?.[1];
  assert.equal(image, 'data.forgejo.org/forgejo/forgejo:${FORGEJO}-rootless@sha256:${FORGEJO_DIGEST}');
  const source = image.slice(0, image.indexOf('@'));
  assert.ok(versions.split('\n').some((line) => line.startsWith('#') && line.includes(source)), source);
});

// The rootless image keeps app.ini, with the keys it generates, in its custom folder in the
// data folder (GITEA_APP_INI), so that a site already running keeps them where they are.
test('mounts Forgejo one volume, its data folder, which holds its settings too', () => {
  const forgejo = compose.slice(compose.indexOf('x-forgejo:'), compose.indexOf('\nservices:'));
  const volumes = [...forgejo.matchAll(/^ {4}- ([a-z-]+):(\S+)$/gm)].map(([, name, path]) => `${name}:${path}`);
  assert.deepEqual(volumes, ['forgejo-data:/var/lib/gitea']);
  assert.doesNotMatch(compose, /GITEA_APP_INI|GITEA_CUSTOM|GITEA_WORK_DIR/);
});

test('says what every volume holds, and lists none that is gone', () => {
  // The overlay's too, for a person of another user ID than the containers' user's (ADR 0011).
  const declared = [compose, read('compose/person.yaml')].flatMap((text) => text.slice(text.indexOf('\nvolumes:\n')).split('\n').slice(2)
    .map((line) => /^ {2}([a-z-]+):/.exec(line)?.[1])
    .filter(Boolean));
  assert.ok(declared.length > 0);
  const readme = read('compose/README.md');
  // The volumes' own section, since another table may name what is no volume, such as a level.
  const section = readme.slice(readme.indexOf('\n## What each volume holds\n'), readme.indexOf('\n## ', readme.indexOf('\n## What each volume holds\n') + 1));
  const listed = [...section.matchAll(/^\| `([a-z-]+)` \|/gm)].map((match) => match[1]);
  assert.deepEqual([...listed].sort(), [...declared].sort());
});

// What an archive holds of each volume, a whole one and a scrubbed one (ADR 0006), so that a
// volume added asks that question too.
test('says what an archive holds of every volume', () => {
  const table = read('compose/README.md').split('\n').filter((line) => /^\| `[a-z-]+` \|/.test(line) && line.split(' | ').length >= 4 && /^\| `[a-z-]+` \| (Authoritative|Derived|Transient|Secret)/.test(line));
  assert.ok(table.length > 0);
  for (const row of table) {
    const cells = row.replace(/^\| | \|$/g, '').split(' | ');
    assert.equal(cells.length, 5, row.slice(0, 40));
    assert.match(cells[4], /^(Whole: |Nothing|The release in use)/, cells[0]);
  }
  const archive = (volume) => table.find((row) => row.startsWith(`| \`${volume}\` |`)).replace(/ \|$/, '').split(' | ').at(-1);
  assert.match(archive('forgejo-data'), /^Whole: .*scrubbed: /);
  assert.match(archive('service-data'), /^Whole: .*scrubbed: /);
  assert.match(archive('state'), /^Whole: all of it; scrubbed: nothing$/);
});

// The data sources' settings, a secret one among them, their state, runs and failures are in the
// service's data alone, which the archive carries (ADR 0006), so the guide says so where it says
// what the archive must carry.
test('says that the service\'s data holds the data sources, their settings, secret ones among them, and that the archive carries them', () => {
  const row = read('compose/README.md').split('\n').find((line) => line.startsWith('| `service-data` |'));
  const [, , holds, lost] = row.split(' | ');
  assert.match(holds, /each data source's settings, secret ones among them, which an Admin sets on the \*Sources\* page/);
  assert.match(holds, /its state, its runs and its last failure/);
  assert.match(lost, /the data sources' settings and state/);
  assert.doesNotMatch(row.split(' | ')[1], /Derived|Transient/);
});

// What a server sets in place of a local copy's defaults, each in the guide's table with its
// default, so that a variable with a default no one is told of cannot slip in, the server
// overlay's among them, which a server's settings are. One that only another arrangement sets is
// in that table instead. An empty default is said in words, since a code span cannot be empty, and
// a default within a default is written as a plain `${NAME}`. The table names too the settings of
// `server.env` that Konzilo's command reads of it, which Compose has no default for, each by the
// module that reads it, and the update timer's, each with the default the timer takes.
const COMMAND_READS = Object.freeze({ KONZILO_RELEASE_ADDRESS: 'src/launcher/main.js', COMPOSE_FILE: 'src/site-compose.js' });
test('names every variable it or the server overlay has a default for in the guide, with that default', () => {
  const defaultsIn = (text) => Object.fromEntries([...text.matchAll(/\$\{([A-Z_]+):?-((?:[^${}]|\$\{[A-Z_]+(?::-)?\})*)\}/g)].map(([, name, value]) => [name, value === '' ? null : value.replaceAll(':-}', '}')]));
  const local = defaultsIn(compose);
  const overlay = defaultsIn(read('compose/server.yaml'));
  for (const [name, value] of Object.entries(overlay)) if (Object.hasOwn(local, name)) assert.equal(value, local[name], `${name} has one default`);
  const defaults = { ...local, ...overlay };
  assert.ok(Object.hasOwn(defaults, 'KONZILO_FORGEJO_MAIL'));
  assert.ok(Object.hasOwn(defaults, 'KONZILO_PUBLIC_HOST'));
  const arranged = tableOf('What another arrangement sets');
  const server = tableOf('What a server sets');
  for (const [name, module] of Object.entries(COMMAND_READS)) {
    assert.ok(!Object.hasOwn(defaults, name), `${name} has no default of Compose's`);
    assert.ok(Object.hasOwn(server, name), `${name} in the guide`);
    assert.match(read(module), new RegExp(`'server\\.env'\\)[^\\n]*\\.${name}\\b`), `${module} reads ${name} of server.env`);
  }
  assert.deepEqual(Object.fromEntries(TIMER_SETTINGS.map((name) => [name, server[name]])), { KONZILO_AUTO_UPDATE: MODES[0], KONZILO_AUTO_UPDATE_WINDOW: WINDOW });
  assert.deepEqual(Object.fromEntries(Object.entries(server).filter(([name]) => !Object.hasOwn(COMMAND_READS, name) && !TIMER_SETTINGS.includes(name))), Object.fromEntries(Object.entries(defaults).filter(([name]) => !Object.hasOwn(arranged, name))));
  for (const [name, value] of Object.entries(defaults)) if (Object.hasOwn(arranged, name)) assert.equal(arranged[name], value, name);
});

// Where each program finds its peers and its own folders (src/arrangement.js, ADR 0002): settings
// whose defaults are where Compose puts each, so that Compose sets none of them, and that a
// hosting layer or a site sets to arrange the same programs otherwise. Forgejo reads its own settings, so the host its
// webhook may reach is Compose's to pass on, with the host of the service for editors as its
// default.
test('sets none of the settings by which another arrangement places the programs', () => {
  for (const name of Object.keys(ARRANGEMENT)) assert.doesNotMatch(compose, new RegExp(`\\b${name}\\b`), name);
  assert.deepEqual([...compose.matchAll(/^.*KONZILO_WEBHOOK_HOST.*$/gm)].map(([line]) => line.trim()), ['FORGEJO__webhook__ALLOWED_HOST_LIST: ${KONZILO_WEBHOOK_HOST:-editors}']);
  assert.equal(new URL(ARRANGEMENT.KONZILO_PEER_EDITORS).hostname, 'editors');
});

test('reaches each peer in the web server where a setting says, by default where Compose puts it', () => {
  const caddyfile = read('compose/web/Caddyfile');
  // A matcher before the upstream may stand; and the server itself is no peer, where a save asks it
  // whether the saves are held, and where it hands on to itself one that waits (ADR 0099).
  const upstreams = [...caddyfile.matchAll(/^\t*reverse_proxy (?:@\w+ )?(\S+)/gm)].map(([, upstream]) => upstream).filter((upstream) => !['127.0.0.1:2081', 'unix//tmp/konzilo-saves.sock'].includes(upstream));
  assert.ok(upstreams.length >= 5);
  const seen = {};
  for (const upstream of upstreams) {
    const [, name, fallback] = /^\{\$(KONZILO_PEER_[A-Z]+):([^}]+)\}$/.exec(upstream) ?? [];
    assert.ok(name, `${upstream} is a setting`);
    assert.equal(fallback, ARRANGEMENT[name], name);
    seen[name] = fallback;
  }
  assert.deepEqual(Object.keys(seen).sort(), ['KONZILO_PEER_EDITORS', 'KONZILO_PEER_FORGEJO', 'KONZILO_PEER_PREVIEW', 'KONZILO_PEER_VISITORS']);
});

// A peer named outright, or a folder of a program's own, would hold every program to Compose's
// arrangement again.
test('names no peer and no folder of a program\'s own but through the settings', () => {
  const code = (path) => read(path).split('\n').filter((line) => !/^\s*(\/\/|#)/.test(line)).join('\n');
  // Each peer's host and port, from an origin, or as the mailbox's is given, by SMTP.
  const peers = Object.entries(ARRANGEMENT).filter(([name]) => name.startsWith('KONZILO_PEER_')).map(([, address]) => (URL.canParse(address) && address.includes('//') ? new URL(address).host : address));
  assert.ok(peers.includes('mailbox:1025'));
  for (const path of ['compose/seed/seed.js', 'bin/konzilo-builder.js', 'bin/konzilo-preview.js', 'bin/konzilo-service.js', 'src/service/local-mailbox.js', 'src/build/web-server.js', 'src/build/search-index.js', 'compose/web/Caddyfile']) {
    const text = code(path).replace(/\{\$KONZILO_PEER_[A-Z]+:[^}]+\}/g, '');
    for (const host of peers) assert.ok(!text.includes(host), `${path} names ${host}`);
  }
  for (const path of ['bin/konzilo-builder.js', 'bin/konzilo-preview.js', 'bin/konzilo-service.js', 'bin/konzilo-sources.js', 'compose/builder/prepare-site.sh']) {
    assert.doesNotMatch(code(path), /['"`]\/(secret|work)\b|\s\/work\b/, path);
  }
});

test('lists every setting of another arrangement in the guide, with its default', () => {
  assert.deepEqual(tableOf('What another arrangement sets'), { ...ARRANGEMENT, KONZILO_WEBHOOK_HOST: 'editors' });
});

// Another arrangement seeds people too, with each person's password from a file, so the guide
// says what the seed reads, from where, and where it keeps each key.
test('says, beside what another arrangement sets, what the seed reads and where it keeps the keys', () => {
  const readme = read('compose/README.md');
  const start = readme.indexOf('\n## What another arrangement sets\n');
  const section = readme.slice(start, readme.indexOf('\n## ', start + 1));
  const told = /^The seed, `compose\/seed\/seed\.js`, .*$/m.exec(section)?.[0] ?? '';
  for (const name of ['KONZILO_SITE', 'KONZILO_PEOPLE', 'KONZILO_ACCOUNT', 'KONZILO_ADMIN_ORIGIN', 'KONZILO_PREVIEW_ORIGIN']) {
    assert.match(read('compose/seed/seed.js') + read('src/people.js'), new RegExp(`\\b${name}\\b`), `the seed reads ${name}`);
    assert.ok(told.includes(`\`${name}\``), name);
  }
  for (const said of ['`/run/secrets`', '`instance-password`', '`account-password-<name>`', '`account-password`', '`/state`', '`account-totp`', '`account-name`', '`people/<name>-totp`']) {
    assert.ok(told.includes(said), said);
  }
  const mounted = /^ {4}secrets: \[(.*)\]$/m.exec(servicesOf(compose).seed)[1].split(', ');
  for (const secret of mounted) assert.ok(told.includes(`\`${secret}\``), secret);
});

// A local copy's people (ADR 0007, ADR 0008): the seed is told whom to make, and keeps each
// person's key in `state`, which the command that prints a code alone reads, with no network.
// The command is the entrypoint, so that `docker compose run --rm code <name>` names a person.
test('tells the seed its people, and lets the code command, alone with their keys, take a name', () => {
  const blocks = servicesOf(compose);
  assert.match(blocks.seed, /^ {6}KONZILO_ACCOUNT: \$\{KONZILO_ACCOUNT\}\n {6}KONZILO_PEOPLE: \$\{KONZILO_PEOPLE:-\}$/m);
  assert.match(blocks.seed, /^ {4}secrets: \[instance-password, account-password\]$/m);
  assert.match(blocks.code, /^ {4}entrypoint: \["node", "\/konzilo\/bin\/konzilo-code\.js"\]$/m);
  assert.doesNotMatch(blocks.code, /^ {4}command:/m);
  assert.match(blocks.code, /^ {4}network_mode: none$/m);
  assert.match(blocks.code, /^ {6}KONZILO_ACCOUNT: \$\{KONZILO_ACCOUNT\}$/m);
  assert.match(blocks.code, /^ {6}- state:\/state:ro$/m);
  for (const [name, block] of Object.entries(blocks)) {
    // A block ends with the comment over the next.
    const settings = block.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
    // The backup takes `state` whole into each archive (ADR 0006, ADR 0099), read-only, as does
    // its collection for an export.
    if (['backup', 'collect'].includes(name)) assert.match(settings, /^ {6}- state:\/state:ro$/m);
    else if (!['seed', 'code'].includes(name)) assert.doesNotMatch(settings, /- state:/, name);
    if (name !== 'seed') assert.doesNotMatch(settings, /KONZILO_PEOPLE/, name);
  }
});

// Compose's file as Compose reads it with `environment` as the site's `.env` and the shell give it:
// read, with each `<<:` merged, and in each value each `${NAME}`, `${NAME:-default}` and
// `${NAME-default}` put in, a default within a default too, `${NAME:+other}` as `other` where NAME
// is set, and `$$` as one `$`.
const resolved = (environment) => {
  const put = (text) => {
    let out = '';
    for (let at = 0; at < text.length;) {
      if (text.startsWith('$$', at)) {
        out += '$';
        at += 2;
      } else if (text.startsWith('${', at)) {
        let depth = 0;
        let end = at;
        for (; end < text.length; end += 1) {
          if (text.startsWith('${', end)) depth += 1;
          else if (text[end] === '}' && (depth -= 1) === 0) break;
        }
        const [, name, colon, sign, fallback] = /^([A-Za-z_][A-Za-z0-9_]*)(?:(:?)([-?+])([\s\S]*))?$/.exec(text.slice(at + 2, end));
        const value = environment[name];
        const missing = value === undefined || (colon === ':' && value === '');
        if (sign === '+') out += missing ? '' : put(fallback);
        else out += sign === '-' && missing ? put(fallback) : value ?? '';
        at = end + 1;
      } else {
        out += text[at];
        at += 1;
      }
    }
    return out;
  };
  const each = (value) => {
    if (typeof value === 'string') return put(value);
    if (Array.isArray(value)) return value.map(each);
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, each(one)]));
    return value;
  };
  return each(parse(compose, { merge: true }));
};

// Where a browser reaches each of the copy's four hosts, as each service is told it, by the host it
// names: every origin Compose writes, so that one left out of the local name shows here.
const ORIGINS = {
  forgejo: { FORGEJO__server__ROOT_URL: 'git', FORGEJO__cors__ALLOW_DOMAIN: 'admin' },
  'forgejo-init': { FORGEJO__server__ROOT_URL: 'git', FORGEJO__cors__ALLOW_DOMAIN: 'admin', KONZILO_ADMIN_ORIGIN: 'admin' },
  web: { KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview', KONZILO_ADMIN_ORIGIN: 'admin' },
  seed: { KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_PREVIEW_ORIGIN: 'preview' },
  builder: { KONZILO_ORIGIN: 'site', KONZILO_SITE_ORIGIN: 'site', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview' },
  editors: { KONZILO_PREVIEW_ORIGIN: 'preview', KONZILO_SITE_ORIGIN: 'site', KONZILO_LOCAL_MAILBOX: 'mail' },
  visitors: { KONZILO_SITE_ORIGIN: 'site' },
  preview: { KONZILO_SITE_ORIGIN: 'site', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview' },
  // The hosts an archive names, which the backup writes into each (ADR 0006, ADR 0099).
  backup: { KONZILO_SITE_ORIGIN: 'site', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview' },
};
// An update's trial builds for the origins the builder builds for (ADR 0013).
ORIGINS.trial = ORIGINS.builder;
const PORTS = { site: '4401', admin: '4402', git: '4403', preview: '4404', mail: '4405' };
// The four hosts the web server answers on, beside the local mailbox's page.
const HOSTS = ['site', 'admin', 'git', 'preview'];
const aSite = { KONZILO_SITE: 'acme', ...Object.fromEntries(Object.entries(PORTS).map(([host, port]) => [`KONZILO_PORT_${host.toUpperCase()}`, port])) };

// A local copy goes by one local name, `localhost` where its `.env` sets none (ADR 0002): each of its
// four hosts at its own port on that name, an IPv6 address in brackets.
test('writes every origin on the local name the site sets, on localhost where it sets none, each host on its own port', () => {
  for (const [name, setting] of [['localhost', {}], ['localhost', { KONZILO_LOCAL_HOST: '' }], ['acme.localhost', { KONZILO_LOCAL_HOST: 'acme.localhost' }], ['[::1]', { KONZILO_LOCAL_HOST: '[::1]' }], ['127.0.0.1', { KONZILO_LOCAL_HOST: '127.0.0.1' }]]) {
    const { services } = resolved({ ...aSite, ...setting });
    for (const [service, origins] of Object.entries(ORIGINS)) {
      for (const [variable, host] of Object.entries(origins)) {
        const written = `http://${name}:${PORTS[host]}${variable === 'FORGEJO__server__ROOT_URL' ? '/' : ''}`;
        assert.equal(services[service].environment[variable], written, `${service} ${variable} on ${name}`);
      }
      // And no other origin that names a host of the copy.
      for (const [variable, value] of Object.entries(services[service].environment)) {
        if (/^https?:\/\//.test(value)) assert.ok(Object.hasOwn(origins, variable), `${service} ${variable} is listed`);
      }
    }
    for (const [service, { environment }] of Object.entries(services)) {
      if (!Object.hasOwn(ORIGINS, service)) for (const value of Object.values(environment ?? {})) assert.doesNotMatch(String(value), /^https?:\/\//, service);
    }
    // Nothing left on localhost where the copy goes by another name: what within the copy reaches the
    // web server goes by 127.0.0.1, and a mail's sender is no host.
    if (name !== 'localhost') assert.doesNotMatch(JSON.stringify(services), /\/\/localhost\b/, name);
  }
});

// The web server's own network names it by the local name too, so that what shares its network, the
// seed, `builder` and `preview`, reaches Forgejo by the address an LFS answer names, whatever the
// machine's resolver makes of a name under .localhost.
test('lets what shares the web server\'s network reach it by the local name', () => {
  for (const [name, setting] of [['localhost', {}], ['acme.localhost', { KONZILO_LOCAL_HOST: 'acme.localhost' }], ['[::1]', { KONZILO_LOCAL_HOST: '[::1]' }]]) {
    const { services } = resolved({ ...aSite, ...setting });
    assert.deepEqual(services.web.networks, { default: { aliases: [name] }, search: null, visitors: null });
    for (const service of ['seed', 'builder', 'preview']) assert.equal(services[service].network_mode, 'service:web', service);
  }
});

// The editor's policy names Forgejo and the live preview as policySource() does, at each request,
// from the origins Compose hands the web server: a local copy's at [::1], which no policy can name,
// by the scheme http:, and any other as it is (ADR 0002).
test('names Forgejo and the live preview in the editor\'s policy as a policy can, a local copy\'s at [::1] by the scheme', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = /^\{\$KONZILO_HOST_ADMIN\}:\{\$KONZILO_PORT_ADMIN\} \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)[1];
  const policy = /^\t{3}Content-Security-Policy "([^"]+)"$/m.exec(admin)[1];
  assert.doesNotMatch(policy, /\{\$KONZILO_[A-Z]+_ORIGIN\}/, 'no origin as Compose writes it');
  for (const [name, placeholder] of [['FORGEJO', 'konzilo_forgejo_source'], ['PREVIEW', 'konzilo_preview_source']]) {
    const [, rules] = new RegExp(`^\\t{2}map \\{env\\.KONZILO_${name}_ORIGIN\\} \\{${placeholder}\\} \\{\\n([\\s\\S]*?)\\n\\t{2}\\}$`, 'm').exec(admin) ?? [];
    assert.ok(rules, `a map of KONZILO_${name}_ORIGIN`);
    const [, pattern, replacement] = /^\t{3}~(\S+) "([^"]+)"$/m.exec(rules);
    assert.match(rules, new RegExp(`^\\t{3}default \\{env\\.KONZILO_${name}_ORIGIN\\}$`, 'm'));
    // Caddy's map, a regular expression and else the default, as JavaScript reads the same.
    const mapped = (origin) => (new RegExp(pattern).test(origin) ? origin.replace(new RegExp(`${pattern}.*$`), replacement.replace('${1}', '$1')) : origin);
    for (const origin of ['http://localhost:4402', 'http://acme.localhost:4402', 'http://127.0.0.1:4402', 'http://[::1]:4402', 'http://[::1]', 'https://www.example.com', 'https://[2001:db8::1]:8443', 'http://[2001:db8::1]:4402', 'https://[::1]:4402']) {
      assert.equal(mapped(origin), policySource(origin), origin);
    }
    assert.ok(policy.includes(`{${placeholder}}`), placeholder);
  }
  assert.match(policy, /connect-src 'self' blob: data: \{konzilo_forgejo_source\} \{konzilo_preview_source\};/);
  assert.match(policy, /frame-src \{konzilo_preview_source\};/);
  assert.match(policy, /img-src 'self' data: blob: \{konzilo_forgejo_source\};/);
  assert.match(policy, /media-src 'self' blob: \{konzilo_forgejo_source\};/);
});

// On the loopback's two addresses, so that each host answers at http://[::1]:<port> as at
// http://127.0.0.1:<port>, whichever local name the copy goes by, and on nothing beyond: the web
// server's four hosts, a local copy's mailbox's page, and a developer's dev server, at the same
// port within as without, so that Astro says its address as the browser reaches it.
test('publishes ports on the web server, the local mailbox and a developer\'s dev server alone, and on this machine alone', () => {
  const blocks = compose.split(/^ {2}(?=[a-z-]+:\n)/m);
  const withPorts = blocks.filter((block) => /^ {4}ports:/m.test(block));
  assert.deepEqual(withPorts.map((block) => block.slice(0, block.indexOf(':'))).sort(), ['develop', 'mailbox', 'web']);
  assert.deepEqual(resolved(aSite).services.mailbox.ports, ['127.0.0.1:4405:8025', '[::1]:4405:8025']);
  assert.deepEqual(resolved({ ...aSite, KONZILO_PORT_DEV: '4406' }).services.develop.ports, ['127.0.0.1:4406:4406', '[::1]:4406:4406']);
  for (const setting of [{}, { KONZILO_LOCAL_HOST: '[::1]' }, { KONZILO_LOCAL_HOST: 'acme.localhost' }]) {
    const { ports } = resolved({ ...aSite, ...setting }).services.web;
    const wanted = HOSTS.map((host) => PORTS[host]).flatMap((port) => [`127.0.0.1:${port}:${port}`, `[::1]:${port}:${port}`]);
    assert.deepEqual([...ports].sort(), wanted.sort());
  }
});

// What the web server answers for (ADR 0002): its own names alone, a local copy's the loopback's,
// which a page elsewhere cannot make its own, as it can a name of its own that it makes lead to the
// loopback. Every other host is refused on each of the four, before anything else of the host's
// runs: a release's redirects and headers come before a `handle` in Caddy's order, and a `handle`
// with a path before one without, so each host's own is in the one `handle` that follows. The same
// goes for an error before any route, such as Caddy's own for an empty host, on the public site,
// whose errors would otherwise get its page not found.
test('answers for its own names alone, on each of its four hosts, and refuses every other first', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const code = (text) => text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  // The names by a setting, by default a local copy's, as Compose's own default gives them, so that
  // the web image started without it answers for the loopback's names, as each peer by default is
  // where Compose puts it; Caddy 2.11 reads a default with spaces as its names, one by one.
  const [, fallback] = /^\(own_hosts\) \{\n\t@foreign not host \{\$KONZILO_WEB_HOSTS:([^}]+)\}\n\thandle @foreign \{\n\t\trespond 421\n\t\}\n\}$/m.exec(code(caddyfile)) ?? [];
  assert.equal(fallback, 'localhost 127.0.0.1 ::1 *.localhost');
  // At its own level, as Caddy sorts it: the refusal, and one handle that holds the rest.
  const level = (block, depth) => code(block).split('\n').filter((line) => new RegExp(`^\\t{${depth}}[^\\t}]`).test(line)).map((line) => line.trim());
  // Each by its port locally and by its name on a server, the public host's with the names that
  // lead to it.
  const hosts = [...caddyfile.matchAll(/^\{\$KONZILO_HOST_([A-Z]+)\}:\{\$KONZILO_PORT_\1\}(?: \{\$KONZILO_REDIRECT_HOSTS\})? \{\n([\s\S]*?)\n\}$/gm)];
  assert.deepEqual(hosts.map(([, name]) => name).sort(), ['ADMIN', 'GIT', 'PREVIEW', 'SITE']);
  for (const [, name, block] of hosts) {
    const directives = level(block, 1);
    assert.equal(directives[0], 'import own_hosts', name);
    // `root` only sets where the files are, which the public site's errors read too, and the logs
    // of addresses not found and of searches only what is written of an answer, which nothing is
    // of a refusal.
    // Forgejo's names what writes to it, which waits while the backup holds the saves, and the second
    // it came in, which bounds how long, and whether Forgejo has anything of it yet (ADR 0099).
    const own = { SITE: ['import redirects_{$KONZILO_WEB_HTTPS:off}', 'log_skip', 'log not_found {', 'log searches {', 'handle {', 'handle_errors {'], GIT: ['@konzilo_write not method GET HEAD OPTIONS', 'vars {', 'handle {', 'handle_errors {'], ADMIN: ['handle {', 'handle_errors {'] }[name] ?? ['handle {'];
    assert.deepEqual(directives.slice(1).filter((line) => !line.startsWith('root ')), own, name);
  }
  const errors = hosts.find(([, name]) => name === 'SITE')[2].split('\n\thandle_errors {\n')[1];
  assert.deepEqual(level(errors, 2).filter((line) => !/^(@konzilo_not_found \{|vars |log_name |log_append )/.test(line)), ['handle @foreign {', 'handle {']);
  assert.match(errors, /^\t\thandle @foreign \{\n\t\t\trespond 421\n\t\t\}$/m);
  const adminErrors = hosts.find(([, name]) => name === 'ADMIN')[2].split('\n\thandle_errors {\n')[1];
  assert.deepEqual(level(adminErrors, 2), ['handle @foreign {', 'handle /_konzilo/health {']);
  assert.match(adminErrors, /^\t\thandle @foreign \{\n\t\t\trespond 421\n\t\t\}$/m);
  const gitErrors = hosts.find(([, name]) => name === 'GIT')[2].split('\n\thandle_errors {\n')[1];
  assert.deepEqual(level(gitErrors, 2), ['handle @foreign {', 'import forgejo_errors']);
  assert.match(gitErrors, /^\t\thandle @foreign \{\n\t\t\trespond 421\n\t\t\}$/m);
  // The names, a local copy's by default, which a server sets to its own; the web server alone reads them.
  const blocks = servicesOf(compose);
  assert.match(blocks.web, /^ {6}KONZILO_WEB_HOSTS: \$\{KONZILO_WEB_HOSTS:-localhost 127\.0\.0\.1 ::1 \*\.localhost\}$/m);
  for (const [name, block] of Object.entries(blocks)) if (name !== 'web') assert.doesNotMatch(block, /KONZILO_WEB_HOSTS/, name);
});

// The log of addresses not found (ADR 0040): Real Caddy writes it in the acceptance suite, which
// reads every line it writes.
test('logs the public host\'s addresses not found with the time and the path alone, and nothing of any other answer or host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const host = /^\{\$KONZILO_HOST_SITE\}:\{\$KONZILO_PORT_SITE\} \{\$KONZILO_REDIRECT_HOSTS\} \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)[1];
  assert.deepEqual(caddyfile.match(/^\t+log\b.*\{$/gm), ['\tlog not_found {', '\tlog searches {'], 'two logs, the public host\'s');
  assert.match(host, /^\tlog_skip$/m);
  const log = /^\tlog not_found \{\n([\s\S]*?)\n\t\}$/m.exec(host)[1];
  assert.match(log, /^\t\toutput file \/srv\/not-found\/not-found\.log \{$/m);
  const deleted = [...log.matchAll(/^\t{4}([a-z_]+) delete$/gm)].map(([, field]) => field).sort();
  assert.deepEqual(deleted, ['bytes_read', 'duration', 'request', 'resp_headers', 'size', 'status', 'user_id']);
  assert.match(log, /^\t{4}path regexp "\\\?\.\*" ""$/m);
  const errors = host.split('\n\thandle_errors {\n')[1];
  const matcher = /^\t\t@konzilo_not_found \{\n([\s\S]*?)\n\t\t\}$/m.exec(errors)[1].split('\n').map((line) => line.trim());
  assert.deepEqual(matcher, ['expression `{err.status_code} == 404`', 'method GET HEAD', 'not path /_konzilo /_konzilo/*', 'vars_regexp {http.request.orig_uri} ^/[^?]{0,299}(?:\\?|$)']);
  assert.match(errors, /^\t\tvars log_skip true\n\t\tvars @konzilo_not_found log_skip false\n\t\tlog_name @konzilo_not_found not_found\n\t\tlog_append @konzilo_not_found path \{http\.request\.orig_uri\}$/m);
  // Where the web server writes it, and the service reads it, each in a volume of its own.
  const blocks = servicesOf(compose);
  assert.match(blocks.web, /^ {6}- not-found-log:\/srv\/not-found$/m);
  assert.match(blocks.editors, /^ {6}- not-found-log:\/not-found-log:ro$/m);
  assert.match(blocks.editors, /^ {6}- not-found:\/not-found$/m);
  assert.match(blocks.editors, /^ {6}- site-public:\/public:ro$/m);
  for (const [name, block] of Object.entries(blocks)) if (!['web', 'editors'].includes(name)) assert.doesNotMatch(block, /not-found/, name);
});

// The log of searches without results (ADR 0053): a line for each GET of the route to search that
// asks for its first page with words, not every post, with the time, the words and the language
// the search is filtered by alone, in a log of its own, which the service folds. The words are
// bounded loosely, the service counting those of at most 100 characters once trimmed. Real Caddy
// writes it in the acceptance suite, which reads every line it writes.
test('logs each first page of a search with words, with the time, the words and their language alone, in a log of its own that the service folds', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const host = /^\{\$KONZILO_HOST_SITE\}:\{\$KONZILO_PORT_SITE\} \{\$KONZILO_REDIRECT_HOSTS\} \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)[1];
  const log = /^\tlog searches \{\n([\s\S]*?)\n\t\}$/m.exec(host)[1];
  assert.match(log, /^\t\toutput file \/srv\/searches\/searches\.log \{\n\t\t\troll_size 10MiB\n\t\t\troll_keep 1\n\t\t\troll_uncompressed\n\t\t\}$/m);
  const deleted = [...log.matchAll(/^\t{4}([a-z_]+) delete$/gm)].map(([, field]) => field).sort();
  assert.deepEqual(deleted, ['bytes_read', 'duration', 'request', 'resp_headers', 'size', 'status', 'user_id']);
  assert.match(log, /^\t{4}message_key ""\n\t{4}level_key ""\n\t{4}name_key ""$/m);
  // Before the route to search, which the build writes, so that a site that has none yet logs as
  // one that has.
  const handle = /^\thandle \{\n([\s\S]*?)\n\t\}$/m.exec(host)[1];
  const matcher = /^\t\t@konzilo_searched \{\n([\s\S]*?)\n\t\t\}$/m.exec(handle)[1].split('\n').map((line) => line.trim());
  assert.deepEqual(matcher.slice(0, 3), ['method GET', 'path /_konzilo/search', 'expression `{query.q} != "*" && {query.q}.matches("(?s)^.{1,400}$") && {query.page}.matches("^(?:0*1)?$")`']);
  // The first page, however its number is written; and the language of the search page's filter,
  // `language:=<locale>`, or none, by the one pattern of the variables, which a request matches
  // when it matches any of them.
  const [, page] = /\{query\.page\}\.matches\("(.*?)"\)/.exec(matcher[2]);
  for (const [given, first] of [['', true], ['1', true], ['01', true], ['001', true], ['0', false], ['2', false], ['10', false], ['1 ', false]]) assert.equal(new RegExp(page).test(given), first, given);
  const [, language] = /^vars_regexp konzilo_language \{query\.filter_by\} `(.*)`$/.exec(matcher[3]);
  assert.equal(matcher.length, 4);
  for (const [filter, locale] of [
    ['', undefined],
    ['language:=sv_SE', 'sv_SE'],
    ['language:=de_DE_formal && type:=post && slugs_topics:=[`rivers`]', 'de_DE_formal'],
    ['type:=post && language:=en_GB', 'en_GB'],
    ['type:=post', undefined],
    ['language:=sv_SE_', undefined],
    ['language:=sv_SE}', undefined],
    ['xlanguage:=sv_SE', undefined],
    ['language:="sv_SE"', undefined],
  ]) {
    const found = new RegExp(language).exec(filter);
    assert.ok(found !== null, filter);
    assert.equal(found[1], locale, filter);
  }
  assert.match(handle, /^\t\tvars @konzilo_searched log_skip false\n\t\tlog_name @konzilo_searched searches\n\t\tlog_append @konzilo_searched q \{query\.q\}\n\t\tlog_append @konzilo_searched language \{re\.konzilo_language\.1\}$/m);
  assert.ok(handle.indexOf('@konzilo_searched {') < handle.indexOf('import /srv/search/search-route'));
  // The web server writes it in a volume of its own, which the service reads, and the service keeps
  // its counts in another, reading the search the route runs from where the build writes it, and
  // reaching Typesense in search's network.
  const blocks = servicesOf(compose);
  assert.match(blocks.web, /^ {6}- searches-log:\/srv\/searches$/m);
  assert.match(blocks.editors, /^ {6}- searches-log:\/searches-log:ro$/m);
  assert.match(blocks.editors, /^ {6}- searches:\/searches$/m);
  assert.match(blocks.editors, /^ {6}- search-route:\/search-route:ro$/m);
  for (const [name, block] of Object.entries(blocks)) if (!['web', 'editors'].includes(name)) assert.doesNotMatch(block, /- searches/, name);
  assert.match(read('compose/web/Dockerfile'), /mkdir -p \/srv\/not-found \/srv\/searches && chown 1000:1000 \/srv\/not-found \/srv\/searches/);
  assert.match(read('compose/builder/Dockerfile'), / \/searches \/searches-log /);
  // The page is the service's, in its role for editors, on the admin host alone.
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const paths = /@service path (.*)$/m.exec(admin)[1].split(' ');
  for (const path of ['/_konzilo/searches-without-results', '/_konzilo/searches-without-results.csv', '/_konzilo/searches-without-results/*']) assert.ok(paths.includes(path), path);
  const readme = read('compose/README.md');
  assert.match(readme, /^\| `searches-log` \| Transient \|/m);
  assert.match(readme, /^\| `searches` \| Transient \|/m);
});

test('mounts Docker\'s socket nowhere', () => {
  assert.doesNotMatch(compose, /docker\.sock/);
});

// Forgejo's own commands take a password as an argument alone, which every list of processes shows, so
// none of its containers is handed the administrator's, and the step between its first and itself, which
// also sees to its key (ADR 0005, ADR 0007), has Forgejo's data, that password and nothing else.
test('hands the administrator\'s password to the step before Forgejo starts, with Forgejo\'s data alone, and to none of Forgejo\'s own containers', () => {
  const { services } = parse(compose, { merge: true });
  const step = services['forgejo-secrets'];
  assert.deepEqual([step.secrets, step.volumes, step.network_mode, step.environment, step.ports], [['instance-password'], ['forgejo-data:/forgejo-data'], 'none', undefined, undefined]);
  assert.deepEqual([step.read_only, step.cap_drop, step.restart], [true, ['ALL'], 'no']);
  assert.deepEqual(step.depends_on, { 'forgejo-init': { condition: 'service_completed_successfully' } });
  assert.deepEqual(services.forgejo.depends_on, { 'forgejo-secrets': { condition: 'service_completed_successfully' } });
  for (const [name, { image = '', secrets = [] }] of Object.entries(services)) if (image.includes('/forgejo:')) assert.ok(!secrets.includes('instance-password'), name);
});

// A site takes what the server it runs on has (ADR 0005): no container is held to a ceiling on the
// processor, by any of the ways Compose has to set one, so that a larger server alone makes the
// work faster, with no setting changed, and Docker never refuses to start a container on a machine
// with fewer processors than a ceiling names. Each service of `compose.yaml`, and each the server
// overlay adds, weighs what it does while the processors are busy, and is held to its memory and
// its processes. What works in the background states an eighth of the rest's shares, so that under
// contention the public site, `visitors`, Forgejo, which editors wait on, Typesense and `editors`
// come before the builds, the live preview, the data sources and their proxy, the purge, the
// backup and an export's collection, and a build takes what they leave free.
test('holds no container to a ceiling on the processor, weighs the background below the site, and limits every container\'s memory and processes', () => {
  const services = (path) => parse(read(path), { merge: true, customTags: [{ tag: '!override', collection: 'seq', resolve: (seq) => seq }] }).services;
  const core = services('compose/compose.yaml');
  const overlay = services('compose/server.yaml');
  const person = services('compose/person.yaml');
  const added = Object.fromEntries(Object.entries({ ...overlay, ...person }).filter(([name]) => !Object.hasOwn(core, name)));
  assert.deepEqual(Object.keys(added).sort(), ['person', 'settings', 'sources-proxy'], 'the overlays add the checker of a server\'s settings, the data sources\' way out there, and the copy of a person\'s files');
  const all = { ...core, ...added };
  const CEILINGS = ['cpus', 'cpu_quota', 'cpu_period', 'cpu_count', 'cpu_percent', 'cpuset'];
  for (const [name, service] of [...Object.entries(core), ...Object.entries(overlay), ...Object.entries(person)]) {
    for (const key of CEILINGS) assert.ok(!Object.hasOwn(service, key), `${name} is held to no ceiling on the processor, but states ${key}:`);
    assert.equal(service.deploy?.resources?.limits?.cpus, undefined, `${name} is held to no ceiling on the processor, but states deploy.resources.limits.cpus`);
  }
  assert.doesNotMatch(read('compose/compose.yaml'), /^\s+(cpus|cpu_quota|cpuset):/m);
  assert.doesNotMatch(read('compose/server.yaml'), /^\s+(cpus|cpu_quota|cpuset):/m);
  assert.doesNotMatch(read('compose/person.yaml'), /^\s+(cpus|cpu_quota|cpuset):/m);
  for (const [name, service] of Object.entries(all)) {
    assert.ok(Number.isInteger(service.cpu_shares), `${name} states cpu_shares: beside mem_limit:`);
    assert.ok(service.mem_limit, `${name} states mem_limit:`);
    assert.ok(Number.isInteger(service.pids_limit), `${name} has pids_limit:`);
  }
  const BACKGROUND = ['builder', 'preview', 'sources', 'sources-proxy', 'purge', 'backup', 'collect'];
  for (const name of BACKGROUND) assert.equal(all[name].cpu_shares, 128, `${name} works in the background`);
  // An update's trial weighs less than the live site's own builds, and the proof of its data's steps
  // as much (ADR 0013).
  for (const [name, weight] of [['trial', 64], ['trial-data', 128], ['trial-forgejo', 128]]) assert.equal(all[name].cpu_shares, weight, name);
  // It may hold what the builder may, or what the site gives its builder, and the look at the
  // server's memory counts on as much.
  assert.equal(all.builder.mem_limit, '3g');
  assert.equal(all.trial.mem_limit, '${KONZILO_TRIAL_MEMORY:-3g}');
  assert.equal(MOST_MEMORY, 3 * 1024 ** 3);
  for (const [name, service] of Object.entries(all)) if (!BACKGROUND.includes(name) && !name.startsWith('trial')) assert.equal(service.cpu_shares, 1024, `${name} weighs Docker's default`);
});

// The git host's part of the Caddyfile, Forgejo's, whose handles run in order, up to its errors,
// which hold no path of their own.
const forgejoHost = () => {
  const caddyfile = read('compose/web/Caddyfile');
  return caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_GIT}')).split('\n\thandle_errors {\n')[0];
};
// The way each of Forgejo's host's handles passes a request on, a snippet of its own.
const forgejoProxy = () => {
  const caddyfile = read('compose/web/Caddyfile');
  return /^\(forgejo_proxy\) \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)?.[1] ?? '';
};

// Each write asks the hold itself, as it goes, whatever the web server has checked or not (ADR 0099): a
// check beside the requests knows nothing as the settings come into force, and lets them through. That
// real Caddy does so is held in the acceptance suite.
test('lets a write to Forgejo go on its own question about the hold alone, and only once', () => {
  const caddyfile = read('compose/web/Caddyfile');
  assert.doesNotMatch(caddyfile, /^\t*(health_|fail_duration)/m, 'nothing goes by a check made beside the requests');
  const proxy = forgejoProxy();
  const [, asks, goes] = /^\troute @konzilo_write \{\n\t\treverse_proxy 127\.0\.0\.1:2081 \{\n([\s\S]*?)\n\t\t\}\n(?:\t\t#.*\n)*\t\treverse_proxy \{\$KONZILO_PEER_FORGEJO:\S+\} \{\n([\s\S]*?)\n\t\t\}\n\t\}$/m.exec(proxy);
  assert.match(asks, /^\t\t\tmethod GET\n\t\t\trewrite \/\{args\[0\]\}\n\t\t\theader_up -\*$/m, 'a question of its own, with nothing of the request');
  assert.match(asks, /^\t\t\t@konzilo_yes status 200\n\t\t\thandle_response @konzilo_yes \{\n\t\t\t\tvars konzilo_sent yes\n\t\t\t\}$/m);
  assert.doesNotMatch(goes, /^\t*lb_/m, 'never tried again after its answer, without another');
  // How long it asks, whether it asks again, and whether it is handed on: one time, from when it came.
  const seconds = /^\t\t\tlb_try_duration (\d+)s$/m.exec(asks)[1];
  assert.match(asks, new RegExp(`^\\t\\t\\tlb_retry_match expression \`\\{rp\\.status_code\\} != 200 && int\\(\\{time\\.now\\.unix\\}\\) - int\\(\\{vars\\.konzilo_since\\}\\) < ${seconds}\`$`, 'm'));
  const question = /^http:\/\/127\.0\.0\.1:2081 \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)[1];
  assert.match(question, /^\t\ttry_files \/saves-held-\{time\.now\.unix\} \/update-held-\{time\.now\.unix\} \/purge-held-\{time\.now\.unix\}$/m, 'the backup, an update and a purge');
  assert.match(question, /^\t\trespond @konzilo_saves_held 503\n\t\trespond 200\n\t\}$/m, 'the hold is the last it looks at');

  // A write that waits as the settings are read again is handed on to the server itself.
  const errors = /^\(forgejo_errors\) \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)[1];
  const matcher = /^\(forgejo_waits_on\) \{\n\t@konzilo_waits_on \{\n([\s\S]*?)\n\t\}\n\}$/m.exec(caddyfile)[1].split('\n').map((line) => line.trim());
  assert.deepEqual(matcher, [
    'not method GET HEAD OPTIONS',
    `expression \`({vars.konzilo_sent} != "yes" || {err.message}.startsWith("dial ")) && int({time.now.unix}) - int({vars.konzilo_since}) < ${seconds}\``,
  ], 'only what Forgejo has nothing of');
  const socket = /^\t\treverse_proxy (unix\/\/tmp\/\S+) \{$/m.exec(errors)[1];
  // Handed on again only while its body is untouched, which is asked for as it goes to Forgejo.
  assert.match(errors, /^\t\t\theader_up Expect 100-continue$/m);
  const [, held] = /^\t\t\t\texpect_continue_timeout (\d+)m$/m.exec(errors);
  assert.ok(held * 60 > seconds, 'held back for longer than it waits');
  const inside = new RegExp(`^http:// \\{\\n\\tbind ${socket}\\n([\\s\\S]*?)\\n\\}$`, 'm').exec(caddyfile)?.[1];
  assert.ok(inside, 'the server listens on the socket it hands on to');
  assert.match(inside, /^\t\tkonzilo_since \{header\.X-Konzilo-Since\}\n\t\tkonzilo_sent no$/m);
  assert.match(inside, /^\timport forgejo_proxy saves-with-forgejo$/m);
  assert.match(errors, /^\timport forgejo_waits_on\n\thandle @konzilo_waits_on \{\n\t\treverse_proxy unix/m);
  // As its settings are left in their turn it says so, and hands on nothing itself, so that a write
  // holds no more connections the more often they change.
  assert.match(inside, /^\t\timport forgejo_waits_on\n\t\thandle @konzilo_waits_on \{\n\t\t\theader X-Konzilo-Again 1\n\t\t\trespond 503\n\t\t\}$/m);
  assert.match(errors, /^\t\t\tlb_retry_match expression `\{rp\.header\.X-Konzilo-Again\} == "1"`$/m);
  assert.match(caddyfile, new RegExp(`^\\tservers ${socket} \\{\\n\\t\\ttrusted_proxies_unix\\n\\t\\}$`, 'm'), 'told whom the request is from');
  assert.match(errors, /^\thandle \{\n\t\terror \{err\.message\} \{err\.status_code\}\n\t\}$/m, 'any other error as it is');
});

test('refuses making tokens and keys before anything else reaches Forgejo', () => {
  const host = forgejoHost();
  // The root, closed, where a colleague's account recovery ends, leads on to the editor, whose
  // sign-in has them set up a second factor first.
  assert.match(host, /^\t\t@root path \/\n\t\thandle @root \{\n\t\t\tredir \{\$KONZILO_ADMIN_ORIGIN\}\/ 303\n\t\t\}$/m);
  assert.match(servicesOf(compose).web, /^ {6}KONZILO_ADMIN_ORIGIN: http:\/\/\$\{KONZILO_LOCAL_HOST:-localhost\}:\$\{KONZILO_PORT_ADMIN\}$/m);
  assert.match(host, /@refused path_regexp \(\?i\)\^\/api\/v1\/\(users\/\[\^\/\]\+\/tokens\|user\/applications\|user\/keys\|user\/gpg_keys\)/);
  const proxy = forgejoProxy();
  assert.match(proxy, /header_up -X-Real-IP/);
  assert.equal((proxy.match(/reverse_proxy \{\$KONZILO_PEER_FORGEJO:/g) ?? []).length, 2);
  assert.equal((proxy.match(/header_up -X-Real-IP/g) ?? []).length, 2, 'each way to Forgejo');
  assert.doesNotMatch(host, /reverse_proxy/, 'every way through by the snippet');
});

// What reaches Forgejo is what ADR 0007 lists, and nothing more, nor less: the link beside a
// recovery key that goes on to the editor leads to the root, which the proxy sends on to the editor,
// and opens no path of its own.
test('lets through to Forgejo the paths ADR 0007 lists, and no other', () => {
  const host = forgejoHost();
  const open = /^\t\t@open \{\n([\s\S]*?)\n\t\t\}$/m.exec(host)?.[1];
  assert.ok(open, 'one list of what is open');
  const paths = [...open.matchAll(/^\t+path (.+)$/gm)].flatMap(([, line]) => line.split(' '));
  assert.deepEqual(paths, [
    '/user/login', '/user/login/*', '/user/two_factor', '/user/two_factor/*', '/user/webauthn', '/user/webauthn/*', '/user/logout',
    '/user/forgot_password', '/user/recover_account',
    '/user/settings/change_password',
    '/user/settings/security', '/user/settings/security/*',
    '/login/oauth/*', '/assets/*', '/avatars/*', '/api/v1/*', '/api/forgejo/*', '/api/healthz',
  ]);
  assert.match(host, /^\t\t@repository path_regexp \^\/\{\$KONZILO_REPOSITORY\}\(\\\.git\/info\/lfs\|\/media\|\/raw\)\/$/m);
  assert.match(host, /^\t\t@contentObjects path \/\{\$KONZILO_CONTENT_REPOSITORY\}\.git\/info\/lfs\/\*$/m);
  const adr = read('docs/adr/0007-sign-in-through-the-customers-own-forgejo-with-two-factors-and-close-the-rest-at-the-proxy.md');
  const listed = /\*\*Only these paths reach Forgejo:\*\* (.*?), since Forgejo's LFS answers/.exec(adr)?.[1];
  assert.ok(listed, 'ADR 0007 lists the paths that reach Forgejo');
  const bare = (path) => path.replace(/\/?\*$/, '');
  const sorted = (list) => [...new Set(list.map(bare))].sort();
  const named = [...listed.matchAll(/`([^`]+)`/g)].map(([, path]) => path);
  assert.deepEqual(sorted(named.filter((path) => !path.startsWith('/<org>/'))), sorted(paths), 'what @open passes on');
  assert.deepEqual(sorted(named.filter((path) => path.startsWith('/<org>/'))), sorted(['/<org>/<repo>.git/info/lfs/*', '/<org>/<repo>/media/*', '/<org>/<repo>/raw/*', '/<org>/content.git/info/lfs/*']), 'what @repository and @contentObjects pass on');
  // Besides `@open`, only the source repository's media and LFS and the content repository's LFS
  // objects are passed on; the root is a redirect (the test above).
  assert.equal((host.match(/import forgejo_proxy saves$/gm) ?? []).length, 3);
  assert.deepEqual([...host.matchAll(/^\t\thandle (@\w+) \{$/gm)].map(([, name]) => name), ['@refused', '@root', '@open', '@repository', '@contentObjects']);
});

test('reads a release\'s rules from beside its pages, where no visitor reaches them', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const host = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_SITE}'), caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'));
  assert.match(host, /root \* \/srv\/site\/current\/pages/);
  // A glob, since a file named outright that is not there stops the server before the first build.
  assert.match(host, /import \/srv\/site\/current\/web-rules\*\.caddy/);
  assert.match(compose, /"--watch"/);
});

test('keeps Forgejo\'s settings closed', () => {
  for (const [key, value] of [
    ['service__DISABLE_REGISTRATION', '"true"'],
    ['service__REQUIRE_SIGNIN_VIEW', '"true"'],
    ['service.explore__DISABLE_USERS_PAGE', '"true"'],
    ['security__GLOBAL_TWO_FACTOR_REQUIREMENT', 'all'],
    ['security__LOGIN_REMEMBER_DAYS', '"0"'],
    ['server__DISABLE_SSH', '"true"'],
  ]) {
    assert.ok(compose.includes(`FORGEJO__${key}: ${value}`), key);
  }
});

// Search (ADR 0053, ADR 0005): Typesense in a network of its own, which only the web server and
// what shares its network reach, with no port and no way out, its admin key read from a file the
// seed writes, never from the environment or its command.
test('runs Typesense in a network of its own, with no port and its key in a file', () => {
  const blocks = Object.fromEntries(compose.split(/^ {2}(?=[a-z-]+:\n)/m).slice(1).map((block) => [block.slice(0, block.indexOf(':')), block]));
  const typesense = blocks.typesense;
  assert.ok(typesense, 'a service of its own');
  assert.match(typesense, /^ {4}<<: \*hardened$/m);
  assert.match(typesense, /^ {4}networks: \[search\]$/m);
  assert.doesNotMatch(typesense, /^ {4}ports:/m);
  assert.match(typesense, /"--config", "\/secret\/typesense\.ini"/);
  assert.doesNotMatch(typesense, /TYPESENSE_API_KEY|--api-key/);
  assert.deepEqual(Object.keys(resolved(aSite).services.web.networks), ['default', 'search', 'visitors']);
  // The service in its role for editors searches it too, as the route does, for the log of
  // searches without results, from the site's own network, which has a way out.
  assert.deepEqual(resolved(aSite).services.editors.networks, ['default', 'search']);
  assert.match(compose, /^ {2}search:\n {4}internal: true$/m);
  for (const [name, block] of Object.entries(blocks)) {
    if (!['web', 'typesense', 'editors'].includes(name)) assert.doesNotMatch(block, /^ {4}networks:.*search/m, name);
  }
  assert.match(read('compose/typesense/Dockerfile'), /^USER 1000:1000$/m);
});

test('reads the route to search from where the build writes it, and says when Typesense does not answer', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const host = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_SITE}'), caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'));
  // A glob, since there is none before the first build.
  assert.match(host, /import \/srv\/search\/search-route\*\.caddy/);
  assert.match(host, /handle_errors \{[\s\S]*@search_down \{\n\t\t\t\tpath \/_konzilo\/search\n\t\t\t\texpression `\{err\.status_code\} >= 500`\n\t\t\t\}/);
  assert.match(host, /respond `\{"message":"Search does not answer\."\}` 502/);
  assert.match(compose, /- search-route:\/srv\/search:ro/);
  assert.match(compose, /- search-route:\/search-route\n/);
});

// Typesense makes every collection its log or its snapshot holds again at each start, by default
// several at once, each on a thread of its own, and until 31.0 the first of them race for a table a
// library fills at its first use: a thread that reads it half filled writes outside its memory,
// which ends Typesense or leaves a field out of search (ADR 0053).
test('makes Typesense read back its collections one at a time, for as long as its version makes several at once unsafely', () => {
  const major = Number(/^TYPESENSE=(\d+)\./m.exec(versions)[1]);
  const { command } = resolved(aSite).services.typesense;
  for (const option of ['--thread-pool-size', '--num-collections-parallel-load']) {
    const at = command.indexOf(option);
    if (major < 31) assert.equal(at < 0 ? 'no such option' : command[at + 1], '1', option);
    else assert.equal(at, -1, `Typesense 31.0 fills the table safely, so ${option} goes`);
  }
});

// Each service's block, by its name, from the services alone, since a network may take a
// service's name.
const servicesOf = (text) => Object.fromEntries(text.slice(text.indexOf('\nservices:\n'), text.indexOf('\nsecrets:\n')).split(/^ {2}(?=[a-z-]+:\n)/m).slice(1).map((block) => [block.slice(0, block.indexOf(':')), block]));
const siteHost = () => {
  const caddyfile = read('compose/web/Caddyfile');
  return caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_SITE}'), caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'));
};

// The service in its role for visitors (ADR 0044, ADR 0005): a container of its own, locked down
// as every other, in a network with no way out that it shares with the web server alone, and its
// data in a volume of its own.
test('runs the service for visitors in a container of its own, which the web server alone reaches, its data in a volume of its own', () => {
  const blocks = servicesOf(compose);
  const visitors = blocks.visitors;
  assert.ok(visitors, 'a service of its own');
  assert.match(visitors, /^ {4}<<: \*hardened$/m);
  assert.match(visitors, /^ {4}mem_limit: /m);
  assert.match(visitors, /^ {4}networks: \[visitors\]$/m);
  assert.doesNotMatch(visitors, /^ {4}ports:/m);
  assert.match(visitors, /^ {4}command: \["node", "\/konzilo\/bin\/konzilo-service\.js", "visitors"\]$/m);
  assert.match(visitors, /^ {6}- service-data:\/service-data$/m);
  // The releases, read-only, whose release in use holds its consent revision (ADR 0049), where the
  // builder writes them, a folder the image makes the program's own, so that a volume a role
  // mounts first takes the builder's owner. The role for editors reads them too, for the log of
  // addresses not found (ADR 0040).
  assert.match(visitors, /^ {6}- site-public:\/public:ro$/m);
  assert.match(blocks.editors, /^ {6}- site-public:\/public:ro$/m);
  assert.match(blocks.builder, /^ {6}- site-public:\/public$/m);
  // The backup takes the release in use into each archive, read-only, as does its collection for
  // an export (ADR 0099).
  for (const backup of ['backup', 'collect']) assert.match(blocks[backup], /^ {6}- site-public:\/public:ro$/m, backup);
  for (const [name, block] of Object.entries(blocks)) {
    if (!['web', 'builder', 'visitors', 'editors', 'backup', 'collect', 'trial'].includes(name)) assert.doesNotMatch(block, /site-public:/, name);
  }
  // The site's folder, not its description alone: a mount of one file holds on to the file it was
  // made with, and a description replaced, as Git writes one, would never reach the service.
  for (const role of ['visitors', 'editors']) {
    assert.match(blocks[role], /^ {6}- \$\{KONZILO_SITE_DIR:-\.\}:\/site:ro$/m, role);
  }
  assert.doesNotMatch(compose, /site-description\.json:\/site\//, 'no file of the site\'s mounted alone');
  assert.match(visitors, /KONZILO_SITE_ORIGIN: http:\/\/\$\{KONZILO_LOCAL_HOST:-localhost\}:\$\{KONZILO_PORT_SITE\}/);
  assert.match(blocks.editors, /^ {4}command: \["node", "\/konzilo\/bin\/konzilo-service\.js", "editors"\]$/m);
  assert.match(compose, /^ {2}visitors:\n {4}internal: true$/m);
  for (const [name, block] of Object.entries(blocks)) {
    if (!['web', 'visitors'].includes(name)) assert.doesNotMatch(block, /^ {4}networks:.*visitors/m, name);
    // The backup copies it by SQLite's backup API, as the service writes it (ADR 0099).
    // An update's trial copies it likewise, to prove its steps on the copy (ADR 0013).
    if (!['visitors', 'editors', 'backup', 'collect', 'trial-data'].includes(name)) assert.doesNotMatch(block, /service-data:/, name);
  }
  // A volume takes its first owner from the folder it is mounted on.
  assert.match(read('compose/builder/Dockerfile'), /mkdir -p [^\n]*\/service-data\b[^\n]*&& chown 1000:1000 [^\n]*\/service-data\b/);
});

// A form's submissions (ADR 0045): the service in its role for editors reads them from the same
// data, and a person's, and the admin host passes their addresses to it, which asks Forgejo who
// is asking.
test('lets the service for editors read the forms\' submissions, on the admin host alone', () => {
  const blocks = servicesOf(compose);
  assert.match(blocks.editors, /^ {6}- service-data:\/service-data$/m);
  assert.match(blocks.editors, /^ {4}networks: \[default, search\]$/m, 'in the site\'s own network, which reaches Forgejo, and search\'s');
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ');
  assert.ok(matcher, 'a matcher of its own');
  for (const path of ['/_konzilo/submissions', '/_konzilo/submissions/*', '/_konzilo/mail', '/_konzilo/personal-data', '/_konzilo/personal-data.csv']) assert.ok(matcher.includes(path), path);
  assert.match(/handle @service \{\n([\s\S]*?)\n\t\t\}/.exec(admin)?.[1] ?? '', /reverse_proxy \{\$KONZILO_PEER_EDITORS:http:\/\/editors:4100\} \{/);
});

// The consent records (ADR 0049): the service in its role for visitors takes them on the public
// host, as it takes every path below the prefix but search and the consent scripts' files, and in
// its role for editors gives them to an Admin on the admin host alone.
test('passes a visitor\'s consent record to the service for visitors, and an Admin\'s page of them to the service for editors on the admin host alone', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ');
  for (const path of ['/_konzilo/consent-records', '/_konzilo/consent-records.csv']) assert.ok(matcher.includes(path), path);
  const visitors = /@konzilo_visitors \{\n([\s\S]*?)\n\t\t\}/.exec(siteHost())?.[1];
  assert.match(visitors, /path \/_konzilo\/\*/);
  assert.match(visitors, /not \{\n\t+path \/_konzilo\/consent\/\*\n\t+method GET HEAD\n\t+\}/, 'the consent scripts\' files alone are the release\'s');
  assert.doesNotMatch(siteHost(), /consent-records/);
});

// The locks of the editor's forms (ADR 0073) are the service's, in its role for editors, on the
// admin host, where a tab's call for them is held open until they change.
test('passes the locks of the editor\'s forms to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  for (const path of ['/_konzilo/locks', '/_konzilo/locks/*']) assert.ok(matcher.includes(path), path);
  assert.doesNotMatch(/handle @service \{\n([\s\S]*?)\n\t\t\}/.exec(admin)?.[1] ?? '', /response_header_timeout/, 'a call held open is no fault');
});

// A form's revisions (ADR 0074) are read by the service for editors, which knows who pushed what.
test('passes a form\'s revisions to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/revisions'));
});

// The deleted posts, terms and image library entries (ADR 0077) are listed by the service for
// editors, from the same history.
test('passes the deleted entries to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/deleted'));
});

// The list of titles internal links are chosen from (ADR 0035) is the service for editors', which
// the field asks on the admin host.
test('passes the list of titles to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/titles'));
});

// A post's coming versions (ADR 0098) are the service for editors', which the post's form asks on
// the admin host.
test('passes a post\'s coming versions to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/coming-versions'));
});

// What the Redirects page lists beside the site's rules (ADR 0036) is the service for editors',
// which the page asks on the admin host.
test('passes what the Redirects page lists to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/redirects'));
});

// The *Design* page (ADR 0100): asked of the service for editors on the admin host, which takes a
// design's file, which may be large, at the import's own address, and at every other no more
// than the most any other of the service's takes. A save of a design waits for a backup's hold as the
// web server has a save to Forgejo wait.
test('passes the Design page to the service for editors, and takes a file as large as a design at its import alone', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  for (const path of ['/_konzilo/design', '/_konzilo/design/*']) assert.ok(matcher.includes(path), path);
  const handled = /handle @service \{\n([\s\S]*?)\n\t\t\}/.exec(admin)?.[1] ?? '';
  assert.match(handled, /^\t{3}@design_import path \/_konzilo\/design\/import$/m);
  assert.match(handled, /^\t{3}@no_design_import not path \/_konzilo\/design\/import$/m);
  assert.deepEqual([...handled.matchAll(/^\t{3}request_body (\S+) \{\n\t{4}max_size (\S+)\n\t{3}\}$/gm)].map(([, who, most]) => [who, most]), [['@design_import', '50MB'], ['@no_design_import', '4MB']]);
  assert.match(read('src/service/design-admin.js'), /^const LARGEST_FILE = MOST_UNPACKED;$/m);
  assert.equal(MOST_UNPACKED, 50_000_000);
  const largest = Math.max(...readdirSync(fileURLToPath(new URL('../src/service/', import.meta.url))).filter((file) => file.endsWith('.js')).flatMap((file) => [...read(`src/service/${file}`).matchAll(/_LIMIT = ([\d_]+)(?: \* (1024))?;/g)].map(([, number, times]) => Number(number.replaceAll('_', '')) * Number(times ?? 1))));
  assert.equal(largest, 4_000_000, 'the most any other body of the service\'s may be');
  assert.match(read('bin/konzilo-service.js'), /designs: \{ held: \(\) => savesHeldIn\(BACKUP_CONTROL\) \}/);
});

// Every page of the service for editors that the editor asks on the admin host reaches it there,
// and ADR 0044, which lists every endpoint of the role, names each (waves.md).
test('passes every page of the service for editors to it on the admin host, and names each in ADR 0044', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  // Each path a module of the role names, but those of the role for visitors.
  const visitors = ['forms.js', 'consent-records.js'];
  const pages = readdirSync(fileURLToPath(new URL('../src/service/', import.meta.url)))
    .filter((file) => file.endsWith('.js') && !visitors.includes(file))
    .flatMap((file) => [...read(`src/service/${file}`).matchAll(/_PATH = '(\/_konzilo\/[a-z-]+)'/g)].map(([, path]) => path));
  assert.ok(pages.includes('/_konzilo/privacy-texts') && pages.includes('/_konzilo/users'), pages.join(' '));
  for (const path of pages) assert.ok(matcher.includes(path), `the web server passes ${path}`);
  const adr = read('docs/adr/0044-take-visitors-requests-at-one-service-below-konzilo-and-keep-nothing-of-the-visitor.md');
  const forEditors = /^- \*\*For editors,\*\*.*$/m.exec(adr)?.[0] ?? '';
  for (const path of new Set(matcher.map((one) => one.replace(/\/\*$|\.csv$|\/search$/, '')))) assert.ok(forEditors.includes(`\`${path}\``), `ADR 0044 names ${path}`);
});

// The policy's violations (ADR 0051): browsers report them on the public host, where the web
// server passes them to the service for visitors with every other reserved path, and an Admin reads
// their counts on the admin host, from the service for editors.
test('passes the policy\'s violation reports to the service for visitors, and their counts to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/violations'));
  const visitors = /@konzilo_visitors \{\n([\s\S]*?)\n\t\t\}/.exec(siteHost())?.[1] ?? '';
  assert.match(visitors, /^\t\t\tpath \/_konzilo\/\*$/m);
  assert.doesNotMatch(visitors, /violations/, 'not held back');
});

// The incoming feeds (ADR 0079) are an Admin's on the *Feeds* page, which the service for editors
// answers, one feed at a time below it.
test('passes the incoming feeds to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/feeds'));
  assert.ok(matcher.includes('/_konzilo/feeds/*'));
});

// An Admin's purge (ADR 0078): asked of the service for editors on the admin host, and made by a
// program of its own, which alone mounts the credential that can rewrite the source's history,
// with no port, nothing of the site's code, the folder it shares with the builder, where it holds
// the builds back, and the folder it shares with the service alone, where a purge is asked for
// and a passage searched, which the builder, running the site's code, cannot write; Forgejo lets
// go at once of what no ref reaches when the purge asks it to.
test('passes an Admin\'s purge to the service for editors, and keeps its credential to the purge alone', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/purge'));
  const blocks = servicesOf(compose);
  assert.match(blocks.purge, /^ {4}command: \["node", "\/konzilo\/bin\/konzilo-purge\.js"\]$/m);
  assert.match(blocks.purge, /^ {6}- purge-secret:\/secret:ro$/m);
  assert.match(blocks.purge, /^ {6}- build-control:\/control$/m);
  for (const [name, block] of Object.entries(blocks)) {
    if (['purge', 'editors'].includes(name)) assert.match(block, /^ {6}- purge-control:\/purge-control$/m, name);
    // The backup reads how a purge stands, which it waits for, read-only (ADR 0099).
    else if (['backup', 'collect'].includes(name)) assert.match(block, /^ {6}- purge-control:\/purge-control:ro$/m, name);
    else assert.doesNotMatch(block, /purge-control/, name);
  }
  assert.match(compose, /^volumes:[\s\S]*^ {2}purge-control:$/m);
  assert.match(read('compose/builder/Dockerfile'), /mkdir -p [^\n]*\/purge-control\b[^\n]*&& chown 1000:1000 [^\n]*\/purge-control\b/);
  assert.doesNotMatch(blocks.purge, /^ {4}ports:/m);
  assert.doesNotMatch(blocks.purge, /\/site:ro|KONZILO_CORE/, 'nothing of the site\'s code');
  for (const [name, block] of Object.entries(blocks)) {
    if (!['purge', 'seed'].includes(name)) assert.doesNotMatch(block, /purge-secret/, name);
  }
  assert.match(blocks.seed, /^ {6}- purge-secret:\/purge-secret$/m);
  assert.match(compose, /^ {4}FORGEJO__git__GC_ARGS: --prune=now$/m);
  assert.match(compose, /^ {4}FORGEJO__git_0X2E_config__gc_0X2E_reflogExpireUnreachable: now$/m);
  assert.match(compose, /^ {4}FORGEJO__cron_0X2E_gc_lfs__OLDER_THAN: 1m$/m);
  assert.match(compose, /^ {4}FORGEJO__repository__DISABLE_FORKS: "true"$/m, 'a fork would keep all a purge takes');
  assert.match(read('compose/builder/Dockerfile'), /mkdir -p [^\n]*\/purge-secret\b[^\n]*&& chown 1000:1000 [^\n]*\/purge-secret\b/);
});

// A build that takes the content repository anew, as after a purge, downloads its published
// documents from Forgejo's LFS, whose answers lead to Forgejo's own origin: the proxy lets that
// repository's LFS through there, and nothing else of it (ADR 0078).
test('lets the content repository\'s LFS objects through at Forgejo\'s origin, and nothing else of it', () => {
  const caddyfile = read('compose/web/Caddyfile');
  assert.match(caddyfile, /^\t+@contentObjects path \/\{\$KONZILO_CONTENT_REPOSITORY\}\.git\/info\/lfs\/\*$/m);
  assert.equal([...caddyfile.matchAll(/KONZILO_CONTENT_REPOSITORY/g)].length, 1);
  assert.match(compose, /^ {6}KONZILO_CONTENT_REPOSITORY: \$\{KONZILO_SITE\}\/content$/m);
});

// The *Users* page (ADR 0008): asked of the service for editors on the admin host, which asks a
// program of its own to add a colleague, the one that mounts the credential that may make an
// account and change a team, with no port, nothing of the site's code, and a folder it shares with
// the service alone. The seed makes the credential, and gives the service the names of the people
// it puts back in their teams at every start.
test('passes the Users page to the service for editors, and keeps the credential that adds a colleague to the accounts\' program alone', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/users'));
  assert.ok(matcher.includes('/_konzilo/users/*'));
  const blocks = servicesOf(compose);
  assert.match(blocks.accounts, /^ {4}command: \["node", "\/konzilo\/bin\/konzilo-accounts\.js"\]$/m);
  assert.match(blocks.accounts, /^ {4}<<: \*hardened$/m);
  assert.match(blocks.accounts, /^ {6}- accounts-secret:\/secret:ro$/m);
  assert.match(blocks.accounts, /^ {6}seed: \{ condition: service_completed_successfully \}$/m);
  assert.doesNotMatch(blocks.accounts, /^ {4}ports:/m);
  assert.doesNotMatch(blocks.accounts, /\/site:ro|KONZILO_CORE|build-control/, 'nothing of the site\'s code, and no build');
  for (const [name, block] of Object.entries(blocks)) {
    if (['accounts', 'editors'].includes(name)) assert.match(block, /^ {6}- accounts-control:\/accounts-control$/m, name);
    else assert.doesNotMatch(block, /accounts-control/, name);
    if (!['accounts', 'seed'].includes(name)) assert.doesNotMatch(block, /accounts-secret/, name);
  }
  assert.match(blocks.seed, /^ {6}- accounts-secret:\/accounts-secret$/m);
  for (const volume of ['accounts-secret', 'accounts-control']) {
    assert.match(compose, new RegExp(`^volumes:[\\s\\S]*^ {2}${volume}:$`, 'm'), volume);
    assert.match(read('compose/builder/Dockerfile'), new RegExp(`mkdir -p [^\\n]*/${volume}\\b[^\\n]*&& chown 1000:1000 [^\\n]*/${volume}\\b`), volume);
  }
  const seed = read('compose/seed/seed.js');
  assert.match(seed, /const ACCOUNTS_TOKEN = '\/accounts-secret\/token';/);
  const made = /if \(!existsSync\(ACCOUNTS_TOKEN\)\) \{\n([\s\S]*?)\n {2}\}/.exec(seed)?.[1];
  assert.ok(made, 'made once, at whichever start finds it missing');
  assert.match(made, /scopes: \['write:admin', 'write:organization', 'read:user'\]/);
  assert.match(made, /\/users\/konzilo\/tokens/);
  assert.match(seed, /const SEEDED_PEOPLE = '\/editors-secret\/people\.json';/);
  assert.match(read('bin/konzilo-service.js'), /join\(secrets, 'people\.json'\)/);
  assert.match(read('bin/konzilo-service.js'), /accountsControl\('\/accounts-control'\)/);
});

// Data sources (ADR 0044, ADR 0005): a container of their own, locked down as every other, which
// prepares the site's code as the builder and the live preview do, in a network of its own with a
// way out and nothing else of the site's on it, and takes each run from the service for editors in
// a folder the two alone share, kept in memory, so that the source's settings, handed in with its
// run, are written to no disk. It holds no credential, mounts none of the service's data and no
// secret, and is told nothing but the hosts its fetches may reach despite a private address.
test('runs data sources in a container of their own, with a way out, nothing of the service\'s, and a hand-in it shares with the service for editors alone', () => {
  const blocks = servicesOf(compose);
  const sources = blocks.sources;
  assert.ok(sources, 'a service of its own');
  assert.match(sources, /^ {4}<<: \*hardened$/m);
  assert.match(sources, /^ {4}build: \*builder$/m);
  assert.match(sources, /^ {4}mem_limit: /m);
  assert.match(sources, /^ {4}init: true$/m);
  assert.match(sources, /^ {4}command: \["node", "\/konzilo\/bin\/konzilo-sources\.js"\]$/m);
  assert.match(sources, /^ {4}networks: \[sources\]$/m);
  assert.doesNotMatch(sources, /^ {4}(ports|secrets|network_mode|depends_on):/m);
  assert.match(sources, /test: \["CMD", "test", "-f", "\/tmp\/ready"\]/);
  const mounts = [...sources.matchAll(/^ {6}- (\S+)$/gm)].map(([, mount]) => mount);
  assert.deepEqual(mounts, ['sources-work:/work', 'sources-control:/sources-control', '${KONZILO_SITE_DIR:-.}:/site:ro', '${KONZILO_CORE}:${KONZILO_CORE}:ro']);
  const told = [...sources.slice(sources.indexOf('environment:')).matchAll(/^ {6}([A-Z_]+):/gm)].map(([, name]) => name);
  assert.deepEqual(told, ['KONZILO_SOURCE_PRIVATE_HOSTS']);
  for (const [name, block] of Object.entries(blocks)) {
    if (name !== 'sources') assert.doesNotMatch(block, /^ {4}networks:.*\bsources\b/m, name);
    if (['sources', 'editors'].includes(name)) assert.match(block, /^ {6}- sources-control:\/sources-control$/m, name);
    else assert.doesNotMatch(block, /sources-control|sources-work/, name);
  }
  // Its own network, with a way out, as `default` has.
  const networks = compose.slice(compose.indexOf('\nnetworks:\n'), compose.indexOf('\nvolumes:\n'));
  assert.match(networks, /^ {2}sources:$/m);
  assert.doesNotMatch(networks, /^ {2}sources:\n {4}internal: true$/m);
  // The hand-in in memory alone, owned by the programs' user.
  assert.match(compose, /^ {2}sources-control:\n {4}driver_opts:\n {6}type: tmpfs\n {6}device: tmpfs\n {6}o: "size=64m,uid=\$\{KONZILO_CONTAINER_UID:-1000\},gid=\$\{KONZILO_CONTAINER_UID:-1000\},mode=0700"$/m);
  assert.match(compose, /^ {2}sources-work:$/m);
  assert.match(read('compose/builder/Dockerfile'), /mkdir -p [^\n]*\/sources-control\b[^\n]*&& chown 1000:1000 [^\n]*\/sources-control\b/);
  assert.match(read('bin/konzilo-sources.js'), /sourcesControl\('\/sources-control'\)/);
});

// Forgejo's own mail (ADR 0003): off unless a site turns it on, so that a server that names no SMTP
// server sends none and adds no one; a server names an SMTP server, its password in a file, which a
// local copy has empty, and a local copy names its mailbox; the service tells whether Forgejo sends
// from Forgejo's own page (ADR 0007), and whether its mail lands in the mailbox from its SMTP
// server.
test('sends no mail from Forgejo unless a site turns it on, and lets a server give it an SMTP server, its password as a file', () => {
  for (const line of [
    'FORGEJO__mailer__ENABLED: ${KONZILO_FORGEJO_MAIL:-false}',
    'FORGEJO__mailer__PROTOCOL: ${KONZILO_FORGEJO_MAIL_PROTOCOL:-}',
    'FORGEJO__mailer__FROM: ${KONZILO_FORGEJO_MAIL_FROM:-konzilo@localhost.invalid}',
    'FORGEJO__mailer__SMTP_ADDR: ${KONZILO_FORGEJO_SMTP_ADDR:-}',
    'FORGEJO__mailer__SMTP_PORT: ${KONZILO_FORGEJO_SMTP_PORT:-}',
    'FORGEJO__mailer__USER: ${KONZILO_FORGEJO_SMTP_USER:-}',
    'FORGEJO__mailer__PASSWD__FILE: /run/secrets/forgejo-smtp-password',
    'FORGEJO__log__LEVEL: Warn',
  ]) assert.ok(compose.includes(`\n    ${line}\n`), line);
  const blocks = servicesOf(compose);
  for (const name of ['forgejo', 'forgejo-init']) assert.match(blocks[name], /^ {4}secrets: \[[^\]]*\bforgejo-smtp-password\b[^\]]*\]$/m, name);
  assert.match(compose, /^ {2}forgejo-smtp-password:\n {4}file: \$\{KONZILO_FORGEJO_SMTP_PASSWORD_FILE:-\$\{KONZILO_CORE\}\/compose\/forgejo\/no-password\}$/m);
  assert.equal(read('compose/forgejo/no-password'), '');
  assert.doesNotMatch(compose, /dummy|log_0X2E_mail/, 'no mail written to a log');
  assert.match(blocks.editors, /^ {6}KONZILO_FORGEJO_SMTP_ADDR: \$\{KONZILO_FORGEJO_SMTP_ADDR:-\}\n {6}KONZILO_FORGEJO_SMTP_PORT: \$\{KONZILO_FORGEJO_SMTP_PORT:-\}$/m);
});

// A local copy's mailbox (ADR 0003, ADR 0005): Mailpit, the vendor's image, locked down as every
// other, started by its profile alone, which a local copy's `.env` names and a server never does,
// so that Compose with no adapters starts as before. It keeps the mail in memory, in no volume, asks
// nothing of the network, and nothing waits for it.
test('runs a local copy\'s mailbox only where the copy\'s settings choose it, locked down, keeping nothing', () => {
  const blocks = servicesOf(compose);
  const mailbox = blocks.mailbox;
  assert.ok(mailbox, 'a service of its own');
  assert.match(mailbox, /^ {4}image: axllent\/mailpit:\$\{MAILPIT\}@sha256:\$\{MAILPIT_DIGEST\}$/m);
  assert.match(mailbox, /^ {4}<<: \*hardened$/m);
  assert.match(mailbox, /^ {4}user: "1000:1000"$/m);
  assert.match(mailbox, /^ {4}mem_limit: /m);
  assert.match(mailbox, /^ {4}profiles: \[local-mailbox\]$/m);
  assert.match(mailbox, /^ {6}MP_DISABLE_VERSION_CHECK: "true"$/m);
  assert.match(mailbox, /^ {4}healthcheck:/m);
  assert.doesNotMatch(mailbox, /^ {4}(volumes|secrets|depends_on|network_mode):/m);
  for (const [name, block] of Object.entries(blocks)) {
    if (name !== 'mailbox') assert.doesNotMatch(block, /^ {4}profiles: \[[^\]]*local-mailbox/m, name);
    assert.doesNotMatch(block.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n'), /^ {6}mailbox:/m, `${name} waits for no mailbox`);
  }
  const settings = read('site-template/files/.env');
  assert.match(settings, /^COMPOSE_PROFILES=local-mailbox$/m);
  assert.match(settings, /^KONZILO_PORT_MAIL=@PORT_MAIL@$/m);
});

// The mail a local copy once wrote to a log is gone, with whatever read its settings (compass X19):
// no file but the record of releases names them.
test('names no mail written to a log anywhere', () => {
  // Written in pieces, so that this file names neither.
  const gone = new RegExp(`${['KONZILO', 'MAIL', 'TO', 'LOG'].join('_')}|PROTOCOL=${'dum'}my\\b|\`${'dum'}my\``);
  const files = spawnSync('git', ['ls-files'], { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' }).stdout.split('\n').filter((file) => file !== '' && file !== 'CHANGELOG.md' && existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url))));
  const naming = files.filter((file) => /\.(js|mjs|json|md|yaml|yml|sh|env)$|^\.env$|\/\.env$|^bin\//.test(file)).filter((file) => gone.test(read(file)));
  assert.deepEqual(naming, []);
});

// The search for a passage an Admin is shown before its purge (ADR 0078), asked of the service for
// editors on the admin host, which asks the purge's program.
test('passes the search for a passage to the service for editors, on the admin host', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const admin = caddyfile.slice(caddyfile.indexOf(':{$KONZILO_PORT_ADMIN}'), caddyfile.indexOf(':{$KONZILO_PORT_PREVIEW}'));
  const matcher = /@service path (.*)$/m.exec(admin)?.[1].split(' ') ?? [];
  assert.ok(matcher.includes('/_konzilo/purge/search'));
});

// Who pushed what a private account pushed, Forgejo's feed tells only those who run it, so the
// service reads the feed by a token of the instance's account that can do nothing but read.
test('lets the service for editors read who pushed each commit', () => {
  const seed = read('compose/seed/seed.js');
  assert.match(seed, /const SERVICE_PUSHES_TOKEN = '\/editors-secret\/pushes-token';/);
  const made = /if \(!existsSync\(SERVICE_PUSHES_TOKEN\)\) \{\n([\s\S]*?)\n {2}\}/.exec(seed)?.[1];
  assert.ok(made, 'made once, at whichever start finds it missing');
  assert.match(made, /scopes: \['read:repository'\]/);
  assert.match(made, /\/users\/konzilo\/tokens/);
  assert.match(read('bin/konzilo-service.js'), /join\(secrets, 'pushes-token'\)/);
});

// Mail (ADR 0003, ADR 0045): the service in its role for editors mails the forms' submissions, so
// the role for visitors keeps no way out; it is told the local mailbox's page where the copy has
// one; and who is an Admin, which only an Admin may set mail by, the service asks Forgejo by a
// credential of its own that reads the teams and nothing else.
test('mails from the service for editors alone, tells it of a local mailbox, and lets it read who is an Admin', () => {
  const blocks = servicesOf(compose);
  assert.equal(resolved(aSite).services.editors.environment.KONZILO_LOCAL_MAILBOX, 'http://localhost:4405');
  const withoutMailbox = { ...aSite };
  delete withoutMailbox.KONZILO_PORT_MAIL;
  assert.equal(resolved(withoutMailbox).services.editors.environment.KONZILO_LOCAL_MAILBOX, '', 'none where the copy has no mailbox');
  for (const [name, block] of Object.entries(blocks)) {
    if (name !== 'editors') assert.doesNotMatch(block, /KONZILO_LOCAL_MAILBOX/, name);
  }
  assert.match(blocks.editors, /^ {6}- editors-secret:\/secret:ro$/m);
  const seed = read('compose/seed/seed.js');
  assert.match(seed, /const SERVICE_ROLES_TOKEN = '\/editors-secret\/roles-token';/);
  const made = /if \(!existsSync\(SERVICE_ROLES_TOKEN\)\) \{\n([\s\S]*?)\n {2}\}/.exec(seed)?.[1];
  assert.ok(made, 'made once, at whichever start finds it missing');
  assert.match(made, /scopes: \['read:organization'\]/);
  assert.match(read('bin/konzilo-service.js'), /join\(secrets, 'roles-token'\)/);
});

// The site's status address (ADR 0003), which anyone may ask: nothing of who asks goes on to the
// service, whose own answer it is, and where the service is gone the web server says so itself.
test('passes the status address on with nothing of the request, and answers it itself where the service for editors does not', () => {
  const admin = /^\{\$KONZILO_HOST_ADMIN\}:\{\$KONZILO_PORT_ADMIN\} \{\n([\s\S]*?)\n\}$/m.exec(read('compose/web/Caddyfile'))[1];
  const [normal, errors] = admin.split('\n\thandle_errors {\n');
  const handled = /^\t\thandle (\S+) \{\n([\s\S]*?)\n\t\t\}$/gm;
  const own = [...normal.matchAll(handled)].find(([, path]) => path === STATUS_ADDRESS)?.[2];
  assert.ok(own, 'a handle of its own');
  assert.match(own, /reverse_proxy \{\$KONZILO_PEER_EDITORS:http:\/\/editors:4100\} \{/);
  assert.deepEqual([...own.matchAll(/^\t+header_up (.*)$/gm)].map(([, line]) => line), ['-*', 'User-Agent ""']);
  const told = [...errors.matchAll(handled)].find(([, path]) => path === STATUS_ADDRESS)?.[2];
  assert.match(told ?? '', /^\t\t\theader Cache-Control "no-store"$/m);
  assert.match(told ?? '', /^\t\t\trespond "program-down\n" 503$/m);
});

// Else a mistyped address below the prefix, the status address' among them, would answer 200 with the
// editor's page, and a monitor that asks it would never tell of anything.
test('answers 404 on the admin host for every path below the prefix that nothing there takes, never the editor\'s page', () => {
  const admin = /^\{\$KONZILO_HOST_ADMIN\}:\{\$KONZILO_PORT_ADMIN\} \{\n([\s\S]*?)\n\}$/m.exec(read('compose/web/Caddyfile'))[1];
  assert.match(admin, /^\t\t@unknown path \/_konzilo \/_konzilo\/\*\n\t\thandle @unknown \{\n\t\t\theader Cache-Control "no-store"\n\t\t\trespond 404\n\t\t\}$/m);
  // Caddy takes handles by matchers of several paths in the order they stand.
  const at = (text) => {
    assert.ok(admin.includes(text), text);
    return admin.indexOf(text);
  };
  assert.ok(at('handle @service {') < at('handle @unknown {'));
  assert.ok(at('handle @unknown {') < at('try_files {path} /index.html'));
});

// The one way the service for editors has to tell whether `visitors` and the preview answer, whose
// networks it is not in (ADR 0002): whether each does, and nothing more of either.
test('tells inside the site alone whether the service for visitors and the preview answer, and passes nothing else on to them', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const block = /^http:\/\/:2082 \{\n([\s\S]*?)\n\}$/m.exec(caddyfile)?.[1];
  assert.ok(block, 'a listener of its own');
  assert.equal(new URL(ARRANGEMENT.KONZILO_PEER_WEB).host, 'web:2082');
  for (const [path, peer, health] of [['/visitors', 'VISITORS', '/health'], ['/preview', 'PREVIEW', '/_konzilo/preview/health']]) {
    const handled = new RegExp(`^\\thandle ${path} \\{\\n([\\s\\S]*?)\\n\\t\\}$`, 'm').exec(block)?.[1];
    assert.ok(handled, path);
    assert.match(handled, new RegExp(`^\\t\\trewrite ${health}$`, 'm'));
    assert.match(handled, new RegExp(`reverse_proxy \\{\\$KONZILO_PEER_${peer}:`));
    assert.match(handled, /^\t\t\theader_up -\*$/m);
  }
  assert.match(block, /^\thandle \{\n\t\trespond 404\n\t\}$/m);
  assert.doesNotMatch(compose, /2082/, 'published nowhere');
});

// What the web server passes on to the service (ADR 0044): the request's method, path, query and
// body with its type, `Origin`, `Referer` and `Sec-Fetch-Site`, the visitor's address and the host
// it came to, and nothing else.
test('passes every path below /_konzilo/ to the service but search and the consent scripts\' files, with what ADR 0044 lists alone', () => {
  const host = siteHost();
  const matcher = /@konzilo_visitors \{\n([\s\S]*?)\n\t\t\}/.exec(host)?.[1];
  assert.ok(matcher, 'a matcher of its own');
  assert.match(matcher, /^\t\t\tpath \/_konzilo\/\*$/m);
  assert.match(matcher, /^\t\t\tnot path \/_konzilo\/search \/_konzilo\/search\/\*$/m);
  assert.match(matcher, /^\t\t\tnot \{\n\t\t\t\tpath \/_konzilo\/consent\/\*\n\t\t\t\tmethod GET HEAD\n\t\t\t\}$/m);
  const handled = /handle @konzilo_visitors \{\n([\s\S]*?)\n\t\t\}\n/.exec(host)?.[1];
  assert.ok(handled);
  assert.match(handled, /request_body \{\n\t\t\t\tmax_size 1MB\n\t\t\t\}/);
  assert.match(handled, /reverse_proxy \{\$KONZILO_PEER_VISITORS:http:\/\/visitors:4200\} \{/);
  const passed = [...handled.matchAll(/^\t\t\t\theader_up (\S+)(?: (.*))?$/gm)].map(([, name, value]) => [name, value ?? null]);
  assert.deepEqual(passed, [
    ['-*', null],
    ['Content-Type', '{http.request.header.Content-Type}'],
    ['Origin', '{http.request.header.Origin}'],
    ['Referer', '{http.request.header.Referer}'],
    ['Sec-Fetch-Site', '{http.request.header.Sec-Fetch-Site}'],
    ['X-Konzilo-Client', '{http.request.remote.host}'],
    ['X-Konzilo-Host', '{http.request.hostport}'],
    // Go names itself where a request names no browser, and names none where the name is empty.
    ['User-Agent', '""'],
  ]);
  assert.ok(host.indexOf('handle @konzilo_visitors') < host.indexOf('file_server'), 'before the release\'s files');
});

// While the service does not answer, a form's post gets the release's page that says it was not
// sent (ADR 0045), as the dev server gives it.
test('gives a form the service does not answer the release\'s page that says it was not sent', () => {
  const errors = siteHost().slice(siteHost().indexOf('handle_errors'));
  assert.match(errors, /@form_down \{\n\t\t\t\tpath \/_konzilo\/forms\/\*\n\t\t\t\texpression `\{err\.status_code\} >= 500`\n\t\t\t\}/);
  const handled = /handle @form_down \{\n([\s\S]*?)\n\t\t\t\}/.exec(errors)?.[1];
  assert.ok(handled);
  assert.match(handled, /method GET/);
  assert.match(handled, /rewrite \* \/_konzilo\/form-not-sent\.html/);
  assert.match(handled, /header Cache-Control no-store/);
  assert.match(handled, /file_server/);
  assert.ok(errors.indexOf('handle @form_down') < errors.lastIndexOf('rewrite * /404.html'), 'before a page not found');
});

// The web image builds the editor's bundle from the files of the core it copies, so each file the
// bundle's page imports, at any depth, and each the build reads, must be among them, or the image
// cannot be built.
test('copies into the web image every file of the core the editor\'s bundle imports, and its build reads', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const copied = [...read('compose/web/Dockerfile').matchAll(/^COPY (?!--)(.+) \S+$/gm)].flatMap(([, sources]) => sources.split(' '));
  const isCopied = (file) => copied.some((source) => file === source || file.startsWith(`${source}/`));
  const seen = new Set();
  const missing = [];
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const path = file.slice(root.length);
    if (!isCopied(path)) missing.push(path);
    if (!file.endsWith('.js')) return;
    for (const specifier of readFileSync(file, 'utf8').matchAll(/\bfrom\s+['"](\.[^'"]+)['"]|\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)|^\s*import\s+['"](\.[^'"]+)['"]/gm).map((match) => match.slice(1)).map((found) => found.find(Boolean))) {
      const next = resolve(dirname(file), specifier);
      if (existsSync(next)) walk(next);
    }
  };
  const page = resolve(root, 'src/cms/index.html');
  const entries = [...readFileSync(page, 'utf8').matchAll(/<script [^>]*src="(\.[^"]+)"/g)].map(([, src]) => resolve(dirname(page), src));
  assert.ok(entries.length > 0, 'the page\'s scripts');
  // The build itself, with what it imports and the license texts its notices take.
  entries.push(resolve(root, 'scripts/build-editor.js'), resolve(root, 'src/cms/notice-texts.json'));
  for (const entry of entries) walk(entry);
  assert.ok(seen.size > 50, `the bundle's files, ${seen.size} of them`);
  assert.deepEqual(missing, []);
});

// The builder's image installs the core's dependencies alone, with no peer such as Astro, so
// whatever a site's Astro must read runs in the site's own dependencies, as a program of its own
// (the build's Astro and its search documents). Each program the image runs, and all it imports.
test('runs nothing in the builder\'s image that imports a package the image does not install', () => {
  const installed = new Set(Object.keys(JSON.parse(read('package.json')).dependencies));
  const root = fileURLToPath(new URL('../', import.meta.url));
  const programs = ['compose/seed/seed.js', 'bin/konzilo-builder.js', 'bin/konzilo-service.js', 'bin/konzilo-preview.js', 'bin/konzilo-sources.js', 'src/sources/child.js', 'bin/konzilo-sources-proxy.js', 'bin/konzilo-code.js', 'bin/konzilo-intake.js', 'bin/konzilo-cms.js', 'bin/konzilo-develop.js', 'bin/konzilo-person.js', 'bin/konzilo.js', 'bin/konzilo-demo-content.js'];
  const seen = new Set();
  const outside = [];
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm)) {
      if (!specifier) continue;
      if (specifier.startsWith('.')) {
        const next = resolve(dirname(file), specifier);
        if (next.endsWith('.js') && existsSync(next)) walk(next);
        continue;
      }
      const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
      if (!specifier.startsWith('node:') && !builtinModules.includes(name) && !installed.has(name)) outside.push(`${file.slice(root.length)}: ${specifier}`);
    }
  };
  for (const program of programs) walk(resolve(root, program));
  assert.deepEqual(outside, []);
});

// The backup's reach (ADR 0099): the one container with a way out mounts read-only what it only
// reads, and the collection `konzilo export` runs has neither its secrets nor its way out.
test('mounts read-only what the backup only reads, and gives the export\'s collection neither the backup\'s secrets nor its way out', () => {
  const blocks = servicesOf(compose);
  for (const name of ['backup', 'collect']) {
    for (const volume of ['forgejo-data:/forgejo-data:ro', 'state:/state:ro', 'site-public:/public:ro', 'purge-control:/purge-control:ro', '${KONZILO_SITE_DIR:-.}:/site:ro']) {
      assert.ok(blocks[name].includes(`      - ${volume}\n`), `${name}: ${volume}`);
    }
  }
  assert.match(blocks.backup, /^ {4}networks: \[backup\]$/m);
  assert.match(blocks.backup, /^ {4}secrets: \[backup-key, /m);
  assert.match(blocks.collect, /^ {4}network_mode: none$/m);
  assert.match(blocks.collect, /^ {4}profiles: \[tools\]$/m, 'run only when asked');
  assert.doesNotMatch(blocks.collect, /secrets:|KONZILO_BACKUP_/);
});
