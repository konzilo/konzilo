// What a site's components hold, checked by every reader that reads a body: Konzilo's by Konzilo's own
// check, and a site's own by the module of its files its site description names under
// `componentChecks`, which may import a package the site has installed. The editor's configuration
// gives both to the early check, which runs neither; the intake's command and the live preview run
// both, and the editor tells a reason in its interface language from the preview's answer alone.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handsFor, refusalsOf } from '../src/cms/body/check.js';
import { useComponents } from '../src/cms/body/components.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { partsShown, refusalShown } from '../src/cms/refusals.js';
import { reader } from '../src/intake/reader.js';
import { runnerOncePrepared } from '../src/preview/runner.js';
import { readSiteDescription } from '../src/site-description.js';
import { everyElement, namedImages, pagePath, pageSource } from './lib/intake.js';

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

// The site's own check: a booking says what is booked, in words of the check's own, and one on the
// raised surface holds something, given by name, about the setting, with what would put it right. It
// counts with a package the site has installed.
const CHECKS = `import { isEmpty } from '@fixture/counting';

export function componentProblems(name, attributes, blocks) {
  if (name !== 'site-booking') return [];
  if (attributes.surface === 'raised' && isEmpty(blocks)) return [{ name: 'raised-empty', values: { surface: attributes.surface }, attribute: 'surface', acts: [{ act: 'unset', attribute: 'surface' }] }];
  return isEmpty(blocks) ? ['a booking says what is booked'] : [];
}
`;
const PACKAGE = {
  'node_modules/@fixture/counting/package.json': JSON.stringify({ name: '@fixture/counting', type: 'module', exports: './index.js' }),
  'node_modules/@fixture/counting/index.js': 'export const isEmpty = (list) => list.length === 0;\n',
};

const declared = {
  ...everyElement,
  components: {
    'site-booking': {
      label: { en: 'Booking', sv: 'Bokning' },
      form: 'container',
      body: 'blocks',
      attributes: { surface: { type: 'string', label: { en: 'Surface', sv: 'Yta' }, values: ['page', 'raised'], default: 'page' } },
      reasons: {
        'raised-empty': {
          short: { en: 'Raised and empty', sv: 'Upphöjd och tom' },
          what: { en: 'A booking on the surface ‘{surface}’ shows nothing while it is empty.', sv: 'En bokning med ytan ”{surface}” visar ingenting så länge den är tom.' },
          how: { en: 'Add a block to the booking, or take the surface out.' },
        },
      },
    },
  },
  componentLabels: { list: { label: { sv: 'Serie' } } },
  componentChecks: 'component-checks.js',
  types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'site-booking', 'eyebrow', 'list-directive'] } },
};

// A site repository with that description and check, the package the check imports in its node_modules
// unless `installed` is false, and these files.
function siteRepository({ installed = true, files = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), `konzilo-site-checks-${process.pid}-`));
  folders.push(root);
  const all = { 'package.json': JSON.stringify({ name: 'site', private: true, type: 'module' }), 'site-description.json': JSON.stringify(declared), 'component-checks.js': CHECKS, ...(installed ? PACKAGE : {}), ...files };
  for (const [path, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  return root;
}
const read = (root) => readSiteDescription(join(root, 'site-description.json'));

describe('the editor\'s configuration, as konzilo-cms writes it, and its early check', () => {
  let root;
  let written;
  before(() => {
    root = siteRepository();
    const command = fileURLToPath(new URL('../bin/konzilo-cms.js', import.meta.url));
    const ran = spawnSync(process.execPath, [command, root, join(root, 'out/config.json')], {
      cwd: tmpdir(),
      encoding: 'utf8',
      env: { ...process.env, KONZILO_FORGEJO_ORIGIN: 'http://localhost:1', KONZILO_SITE_ORIGIN: 'http://localhost:2', KONZILO_REPOSITORY: 'a/b', KONZILO_OAUTH_CLIENT: 'c' },
    });
    assert.equal(ran.status, 0, ran.stderr);
    written = (name) => JSON.parse(readFileSync(join(root, 'out', name), 'utf8')).konzilo.components;
  });
  after(() => useComponents({}));

  test('gives the editor Konzilo\'s components and the site\'s, by their labels in each language', () => {
    const [swedish, english] = [written('config.sv.json'), written('config.en.json')];
    assert.deepEqual([swedish['site-booking'].label, english['site-booking'].label], ['Bokning', 'Booking']);
    assert.deepEqual([swedish['site-booking'].attributes.surface.label, english['site-booking'].attributes.surface.label], ['Yta', 'Surface']);
    assert.deepEqual(swedish['site-booking'].attributes.surface.values, ['page', 'raised']);
    assert.deepEqual([swedish.section.label, english.section.label], ['Sektion', 'Section']);
    assert.equal(swedish.list.label, 'Serie', 'the site\'s label over Konzilo\'s');
    assert.equal(swedish.list.element, 'list-directive');
  });

  test('has the early check read the components from the configuration, refuse by their labels, and run no check', () => {
    useComponents(written('config.sv.json'));
    const { elements } = read(root).types.page;
    assert.deepEqual(refusalsOf(':::site-booking{surface="raised"}\n\n::eyebrow[Over]\n\n:::', handsFor(reader, { elements })), []);
    const refused = refusalsOf(':::site-booking\n\nText\n\n:::\n\n::eyebrow[Over]', handsFor(reader, { elements: ['paragraph'] }));
    assert.deepEqual(refused.map(({ reason }) => reason.values.element), [{ label: 'Bokning' }, { label: 'Dårrad' }]);
    assert.deepEqual(refusalsOf(':::site-booking\n:::\n\n:::list\n\nNo list\n\n:::', handsFor(reader, { elements })), [], 'the intake alone refuses what a check refuses');
  });
});

describe('the intake\'s command', () => {
  test('refuses what Konzilo\'s check refuses of Konzilo\'s, and what the site\'s refuses of the site\'s own', () => {
    const root = siteRepository({
      files: {
        'source/pages/1a2b3c4d5e6f.md': pageSource(':::list\nNo list\n:::'),
        'source/pages/2b3c4d5e6f1a.md': pageSource(':::site-booking\n:::').replace('slug: "hello-world"', 'slug: "empty"'),
        'source/pages/6f5e4d3c2b1a.md': pageSource(':::list\n- One\n:::\n\n:::site-booking\nA room\n:::').replace('slug: "hello-world"', 'slug: "series"'),
      },
    });
    const command = fileURLToPath(new URL('../bin/konzilo-intake.js', import.meta.url));
    const result = spawnSync(process.execPath, [command, join(root, 'source'), '--no-roles', '--site', root, '--content', join(root, 'content')], { cwd: tmpdir(), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const refusals = Object.fromEntries(JSON.parse(result.stdout).refusals.map((one) => [one.file, one]));
    assert.deepEqual(Object.keys(refusals).sort(), ['pages/1a2b3c4d5e6f.md', 'pages/2b3c4d5e6f1a.md']);
    assert.equal(refusals['pages/1a2b3c4d5e6f.md'].name, 'no-list');
    assert.match(refusals['pages/2b3c4d5e6f1a.md'].message, /a booking says what is booked/);
    assert.match(readFileSync(join(root, 'content/pages/series.md'), 'utf8'), /:::list\n\n- One\n\n:::\n\n:::site-booking\n\nA room\n\n:::/);
  });
});

describe('the live preview, whose gate stands before the site\'s code is prepared', () => {
  const NOTHING = { refresh: async () => {}, head: () => 'a-commit', files: () => [], originals: () => [] };
  const draftOf = (body) => ({ path: pagePath, fields: { title: 'Hello world', slug: 'hello-world', status: 'published', body } });

  test('answers a draft at once by the description in the site\'s folder, and runs both checks once the code is prepared', async () => {
    // The site's folder, as the preview's container mounts it, with no package installed, and the
    // copy of its code the container prepares, with its packages.
    const described = read(siteRepository({ installed: false }));
    const work = siteRepository();
    const content = join(work, 'content');
    mkdirSync(content);
    let prepare;
    const prepared = new Promise((resolve) => {
      prepare = resolve;
    });
    const source = { ...NOTHING, files: () => [{ path: pagePath, contents: pageSource(':::site-booking\n\n::eyebrow[Over]\n\n:::') }] };
    const runner = runnerOncePrepared({ described, prepared, folder: work, content, source, images: async () => namedImages() });
    assert.equal(runner.problem({ path: pagePath, fields: {} }), null);
    assert.match(runner.problem({ path: 'elsewhere/1a2b3c4d5e6f.md', fields: {} }), /./);
    assert.equal(runner.at('/hello-world/'), null);
    prepare();
    await runner.show(null);
    assert.equal(runner.at('/hello-world/').refusals.length, 0);
    assert.match(readFileSync(join(content, 'pages/hello-world.md'), 'utf8'), /:::site-booking\n\n::eyebrow\[Over\]\n\n:::/);
    const { refusals } = await runner.take(draftOf(':::site-booking\n:::\n\n:::list\nNo list\n:::'));
    assert.deepEqual(refusals.map(({ block, name = null, reason }) => [block.path, name, name === null ? reason : null]), [['1', null, 'a booking says what is booked'], ['2', 'no-list', null]]);
  });

  test('answers a draft with a reason given by name, the site\'s or Konzilo\'s, which the editor tells in its interface language from the answer alone', async () => {
    const work = siteRepository();
    const content = join(work, 'content');
    mkdirSync(content);
    const runner = runnerOncePrepared({ described: read(work), prepared: Promise.resolve(), folder: work, content, source: NOTHING, images: async () => namedImages() });
    const answer = await runner.take(draftOf('Before\n\n:::site-booking{surface="raised"}\n:::\n\n:::list\nNo list\n:::'));
    // As the gate sends it to the pane, which loads nothing of the site's.
    const [refusal, konzilos, ...rest] = JSON.parse(JSON.stringify(answer)).refusals;
    assert.deepEqual(rest, []);
    assert.deepEqual({ block: refusal.block, line: refusal.line, attribute: refusal.attribute, written: refusal.written, acts: refusal.acts, name: refusal.name, values: refusal.values }, {
      block: { path: '2', name: 'site-booking' },
      line: 3,
      attribute: 'surface',
      written: { line: 3, column: 17, length: 16 },
      acts: [{ act: 'unset', path: '2', attribute: 'surface' }],
      name: 'raised-empty',
      values: { surface: 'raised' },
    });
    assert.deepEqual([konzilos.block.path, konzilos.name, konzilos.acts], ['3', 'no-list', [{ act: 'add', path: '3', block: 'list', at: 'end' }]]);
    try {
      useInterfaceLanguage('sv');
      // The site gives what to do in British English alone.
      assert.deepEqual(partsShown(refusal), { short: 'Upphöjd och tom', what: 'En bokning med ytan ”raised” visar ingenting så länge den är tom.', how: 'Add a block to the booking, or take the surface out.' });
      assert.equal(refusalShown(refusal), 'block 2 (site-booking): En bokning med ytan ”raised” visar ingenting så länge den är tom. Add a block to the booking, or take the surface out.');
      const swedish = partsShown(konzilos);
      useInterfaceLanguage('en');
      assert.deepEqual(partsShown(refusal), { short: 'Raised and empty', what: 'A booking on the surface ‘raised’ shows nothing while it is empty.', how: 'Add a block to the booking, or take the surface out.' });
      for (const [part, words] of Object.entries(partsShown(konzilos))) assert.notEqual(words, swedish[part], part);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('says what the site\'s check lacks once the code is prepared, and answers a draft all the same', async () => {
    const work = siteRepository({ installed: false });
    const runner = runnerOncePrepared({ described: read(work), prepared: Promise.resolve(), folder: work, content: join(work, 'content'), source: NOTHING });
    await assert.rejects(runner.ready, /the site's componentChecks, component-checks\.js, cannot be read: Cannot find package '@fixture\/counting'/);
    await assert.rejects(runner.refresh(), /cannot be read/);
    assert.equal(runner.problem({ path: pagePath, fields: {} }), null);
  });
});
