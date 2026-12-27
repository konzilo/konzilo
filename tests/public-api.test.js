// Konzilo's public API, docs/public-api.md, the one list a release is numbered against (ADR 0011,
// ADR 0112), holds an entry for every part of it that the code itself can list, and none for one
// that is gone: each source below is read from the code, so that one added without an entry fails
// here, naming it. An entry is a row of a table under the source's heading, and the names it
// stands for are the code spans of its first cell, and every row of the document links its
// detail. A part the code adds is listed by adding a source here and a table under its heading
// there.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { INTEGRATION_OPTIONS } from '../src/astro/index.js';
import { COLLECTION_GROUPS, PAGE_GROUPS } from '../src/cms/list-groups.js';
import { DESIGN_SCHEMA, MODES, SETTINGS, SHADOWS, SURFACE_KINDS, SURFACE_ROLES, TEXT_STYLES, TYPE_PARTS } from '../src/design/format.js';
import { COLUMN_TYPES } from '../src/format/column-types.js';
import { KONZILO_COMMANDS } from '../src/konzilo-commands.js';
import { CHECK_NAMES } from '../src/service/status-address.js';
import { TIMER_SETTINGS } from '../src/update/timer-settings.js';
import { CORE_FIELDS, FIELD_KINDS, FIELD_TYPES, SEO_FIELD, SETTING_TYPES, SITE_DESCRIPTION_KEYS, siteDescription } from '../src/site-description.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(core, path), 'utf8');
const DOCUMENT = 'docs/public-api.md';
const pkg = JSON.parse(read('package.json'));

// What `konzilo` prints for --help, before `--help`, as a person reads it.
const help = (...command) => {
  const run = spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...command, '--help'], { cwd: core, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
};

// The usage lines of the help, each `konzilo <command> …`.
const usageLines = (text) => text.split('\n').filter((line) => /^ {2}konzilo [a-z]/.test(line)).map((line) => line.trim());

// The `konzilo` command's subcommands, as its dispatcher takes them, refusing any other as unknown.
const subcommands = () => [...KONZILO_COMMANDS];

// What a site's own files and a server's settings set that Compose reads: every variable the
// core's Compose files interpolate but the pins of versions.env, which the site's Compose takes
// from the core, and every setting the site template's `.env` sets or shows.
function composeSettings() {
  const pins = spawnSync('sh', [join(core, 'scripts/versions')], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map((line) => line.split('=')[0]);
  assert.ok(pins.includes('NODE_RELEASE'), 'the pins are read');
  const files = readdirSync(join(core, 'compose')).filter((name) => name.endsWith('.yaml')).map((name) => read(`compose/${name}`));
  const interpolated = files.flatMap((text) => [...text.matchAll(/(?<!\$)\$\{([A-Z_][A-Z0-9_]*)/g)].map(([, name]) => name));
  const template = [...read('site-template/files/.env').matchAll(/^#?([A-Z][A-Z0-9_]*)=/gm)].map(([, name]) => name);
  return [...new Set([...interpolated, ...template])].filter((name) => !pins.includes(name));
}

// What a person sets in the launcher's environment: every KONZILO_ setting its modules read from
// `env`, the environment it is given.
const launcherSettings = () => [...new Set(readdirSync(join(core, 'src/launcher')).filter((name) => name.endsWith('.js'))
  .flatMap((name) => [...read(`src/launcher/${name}`).matchAll(/\benv\.(KONZILO_[A-Z0-9_]+)/g)].map(([, setting]) => setting)))];

// Where the public API's parts that the code lists are read from, each by the heading its
// entries stand under in the document.
const SOURCES = [
  { heading: 'The site description\'s keys', what: 'top-level key the site description\'s checker takes', names: () => [...SITE_DESCRIPTION_KEYS] },
  { heading: 'A type\'s fields of the core', what: 'field of the core a type declares by its name', names: () => [...Object.keys(CORE_FIELDS), SEO_FIELD] },
  { heading: 'The types of the site\'s own fields and settings', what: 'type a field or a setting of the site\'s own takes', names: () => [...new Set([...Object.keys(FIELD_TYPES), ...Object.keys(SETTING_TYPES)])] },
  { heading: 'The controls', what: 'control a field or a setting is shown with', names: () => [...new Set([...Object.values(FIELD_TYPES), ...Object.values(SETTING_TYPES)].flat())] },
  { heading: 'A form\'s fields', what: 'kind of a form\'s field', names: () => Object.keys(FIELD_KINDS) },
  { heading: 'A dataset\'s columns', what: 'type of a dataset\'s column', names: () => [...COLUMN_TYPES] },
  { heading: 'The Astro integration\'s options', what: 'option the Astro integration takes', names: () => [...INTEGRATION_OPTIONS] },
  { heading: 'A design\'s values', what: 'value a design may hold', names: () => [...Object.keys(DESIGN_SCHEMA.properties.values.properties), '--kz-<surface>-<role>-<mode>', '--kz-<surface>-opacity-<mode>', '--kz-shadow-<shadow>-<ground>', '--kz-type-<style>-<part>'] },
  { heading: 'The words in a value\'s name', what: 'word a value\'s name is made of', names: () => [...SURFACE_KINDS, ...SURFACE_ROLES, ...MODES, ...SHADOWS, ...TEXT_STYLES, ...TYPE_PARTS] },
  { heading: 'A design\'s settings', what: 'setting a design may make', names: () => [...SETTINGS.keys()] },
  { heading: 'The package\'s entry points', what: 'entry point of the package', names: () => Object.keys(pkg.exports).map((path) => `${pkg.name}${path.slice(1)}`) },
  { heading: 'The components', what: 'component the core gives a template', names: () => ['', 'components/', 'page-parts/', 'presentations/'].flatMap((folder) => readdirSync(join(core, 'src/astro', folder)).filter((name) => name.endsWith('.astro')).map((name) => `${folder}${name}`)) },
  { heading: 'The package\'s commands', what: 'command of the package', names: () => Object.keys(pkg.bin) },
  { heading: 'The settings Compose reads', what: 'setting Compose reads from `.env` or `server.env`', names: composeSettings },
  { heading: 'The konzilo command', what: '`konzilo` subcommand', names: () => subcommands().map((name) => `konzilo ${name}`) },
  { heading: 'The update timer\'s settings', what: 'setting of the update timer', names: () => [...TIMER_SETTINGS] },
  { heading: 'The launcher\'s settings', what: 'setting the launcher reads from its environment', names: launcherSettings },
  { heading: 'The groups of collections', what: 'group of the editor\'s list of collections', names: () => [...COLLECTION_GROUPS] },
  { heading: 'Konzilo\'s own pages', what: 'page of the editor\'s own', names: () => PAGE_GROUPS.flatMap(({ members }) => members) },
  { heading: 'What a monitor asks', what: 'check the status address names where it fails', names: () => [...CHECK_NAMES] },
];

// The lines of the document under `heading`, to the next heading of its level or above.
function section(heading) {
  const lines = read(DOCUMENT).split('\n');
  const at = lines.findIndex((line) => /^#{2,6} /.test(line) && line.replace(/^#+ /, '') === heading);
  assert.ok(at >= 0, `${DOCUMENT} has a heading ${heading}`);
  const level = lines[at].indexOf(' ');
  const end = lines.findIndex((line, index) => index > at && /^#{1,6} /.test(line) && line.indexOf(' ') <= level);
  return lines.slice(at + 1, end < 0 ? undefined : end);
}

// The rows of the tables in `lines`, each as its cells, the header rows left out.
function rows(lines) {
  const table = lines.filter((line) => line.startsWith('|'));
  const headers = new Set(table.flatMap((line, index) => (/^\|\s*:?-{3,}/.test(table[index + 1] ?? '') ? [line] : [])));
  return table.filter((line) => !headers.has(line) && !/^\|\s*:?-{3,}/.test(line)).map((line) => line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim()));
}

const codeSpans = (text) => [...text.matchAll(/`([^`]+)`/g)].map(([, name]) => name);

// The names the entries under `heading` stand for.
const entriesUnder = (heading) => rows(section(heading)).flatMap(([first]) => codeSpans(first));

for (const { heading, what, names } of SOURCES) {
  test(`has an entry for every ${what}, and none for one that is gone`, () => {
    const named = names();
    assert.ok(named.length > 0, `the code gives a ${what}`);
    const listed = entriesUnder(heading);
    assert.deepEqual(named.filter((name) => !listed.includes(name)), [], `each in the code has an entry under ${heading} in ${DOCUMENT}`);
    assert.deepEqual(listed.filter((name) => !named.includes(name)), [], `each under ${heading} in ${DOCUMENT} is in the code`);
  });
}

// The checker takes the keys the list is held to, and no other, so that the list is the checker's.
test('reads the site description\'s keys as its checker takes them', () => {
  const refused = (declared) => {
    try {
      siteDescription(declared);
      return [];
    } catch (error) {
      return [...error.message.matchAll(/^ {2}(\S+): is not part of the site description$/gm)].map(([, key]) => key);
    }
  };
  const every = Object.fromEntries([...SITE_DESCRIPTION_KEYS, 'unheardOf'].map((key) => [key, null]));
  assert.deepEqual(refused(every), ['unheardOf']);
});

// The dispatcher takes the subcommands its usage names, and refuses every other as unknown, so that
// the table is the dispatcher's own.
test('takes each `konzilo` subcommand its usage names, and refuses as unknown one it does not list', () => {
  assert.deepEqual([...new Set(usageLines(help()).map((line) => line.split(' ')[1]))].sort(), subcommands().sort());
  const unknown = spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), 'unheard-of'], { cwd: core, encoding: 'utf8' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^konzilo: unknown command 'unheard-of'$/m);
});

// The integration reads the options its list names and no other, so that the list is its own.
test('takes the Astro integration\'s options from its list, and no other', async () => {
  const { default: konzilo } = await import('../src/astro/index.js');
  const read = new Set();
  const given = new Proxy({}, { get: (target, name) => { read.add(name); return undefined; }, ownKeys: () => { read.add('…'); return []; } });
  konzilo(given);
  assert.deepEqual([...read].filter((name) => typeof name === 'string').sort(), [...INTEGRATION_OPTIONS].sort());
});

// Each subcommand's entry names every option its usage lines give, and none its help does not.
test('names every option of each `konzilo` subcommand that its usage gives, and none that its help does not', () => {
  const entries = new Map(rows(section('The konzilo command')).map(([first, second]) => [codeSpans(first)[0], codeSpans(second ?? '')]));
  for (const name of subcommands()) {
    const text = help(name);
    const usage = [...new Set(usageLines(text).flatMap((line) => line.match(/--[a-z][a-z0-9-]*/g) ?? []))];
    const listed = entries.get(`konzilo ${name}`) ?? [];
    assert.deepEqual(usage.filter((option) => !listed.includes(option)), [], `konzilo ${name}: each option of its usage has an entry`);
    const said = new Set(text.match(/--[a-z][a-z0-9-]*/g) ?? []);
    assert.deepEqual(listed.filter((option) => !said.has(option)), [], `konzilo ${name}: each option listed is in its help`);
  }
});

// Each entry points at where its detail is.
test('points every entry at its detail', () => {
  const text = read(DOCUMENT);
  const unlinked = rows(text.split('\n')).filter((cells) => !cells.some((cell) => /\]\([^)]+\)/.test(cell))).map((cells) => cells[0]);
  assert.deepEqual(unlinked, []);
});

// The release guide's version step and the changelog's opening lines lead to it.
test('is linked from the release guide\'s version step and the changelog\'s opening lines', () => {
  const step = read('docs/agents/release.md').split('\n').find((line) => line.startsWith('2. **The version.**'));
  assert.match(step, /\]\(\.\.\/public-api\.md\)/);
  const opening = read('CHANGELOG.md').split('\n## ')[0];
  assert.match(opening, /\]\(docs\/public-api\.md\)/);
});
