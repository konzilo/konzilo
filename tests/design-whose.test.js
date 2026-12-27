// Whom a site's design is from (ADR 0100): the intake, which reads the source repository, and the design's
// store, which reads Forgejo, go by one rule, so each of these holds both to the same history. Ada is an
// Admin and so is Bo; Ebba is an Editor, who may write to the source and tries to have a file of hers
// taken as an Admin's.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { designStore } from '../src/design/store.js';
import { zipFiles } from '../src/design/zip.js';
import { gitForgejo } from './lib/git-forgejo.js';
import { sourcePost } from './lib/intake.js';

const command = fileURLToPath(new URL('../bin/konzilo-intake.js', import.meta.url));
const description = {
  language: 'en_GB',
  images: { smallestWidth: 10, displayWidth: 10 },
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } },
};
const FONT = readFileSync(new URL('../src/design/default/typefaces/MonaSansMono-VF.woff2', import.meta.url));
const OTHER_FONT = readFileSync(new URL('../src/design/default/typefaces/STIXTwoMath-Regular.woff2', import.meta.url));
const FACE = { family: 'Quay', weight: '400', upright: 'typefaces/quay.woff2', license: 'typefaces/OFL.txt' };
const FONT_PATH = 'design/typefaces/quay.woff2';
const PAGE = '--kz-page-background-light';

// A design in one colour, with a typeface, as an Admin's file of it.
const zipOf = (color, font = FONT) => zipFiles([
  { name: 'design.json', content: JSON.stringify({ konzilo: '0.45', values: { [PAGE]: color }, assets: { typefaces: [FACE] } }) },
  { name: FACE.upright, content: font },
  { name: FACE.license, content: 'OFL 1.1\n' },
]);
// The design's file alone, as anyone may push it.
const fileOf = (color) => `${JSON.stringify({ konzilo: '0.45', values: { [PAGE]: color }, assets: { typefaces: [FACE] } }, null, 2)}\n`;

describe('whom the site\'s design is from', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-design-whose-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site with a post and its settings, saved by Ada, and what a build and the store say of it.
  const newSite = () => {
    const root = join(folder, String(count += 1));
    const forgejo = gitForgejo(join(root, 'source'));
    const post = (words = 'Text.') => sourcePost({ title: 'A', slug: 'a', status: 'published' }, words);
    forgejo.save('ada', { 'settings.json': '{"title":"The Harbour"}\n', 'articles/aaaaaaaaaaaa.md': post() }, { on: null });
    mkdirSync(join(root, 'content'));
    writeFileSync(join(root, 'site-description.json'), JSON.stringify(description));
    writeFileSync(join(root, 'reviewers.json'), '[]');
    const admins = ['ada', 'bo'];
    let record = null;
    const store = (known = (design) => design) => designStore({
      forgejo: 'http://forgejo',
      repository: 'harbour/source',
      token: 'secret',
      runs: '0.45',
      get: forgejo.get,
      pause: async () => {},
      known: {
        pushersOf: async (saves) => Object.fromEntries(saves.map(({ sha }) => [sha, forgejo.pushers[sha] ?? null])),
        admins: async () => admins,
        built: () => (record === null ? null : known(record.design)),
      },
    });
    const content = (path) => (existsSync(join(root, 'content', path)) ? readFileSync(join(root, 'content', path)) : null);
    return {
      ...forgejo,
      admins,
      post,
      store,
      // Runs the intake as a build does, and gives what it refuses, and what waits, of the design and the settings.
      build({ waiting = [] } = {}) {
        forgejo.checkout();
        const files = { admins, pushers: Object.fromEntries(Object.entries(forgejo.pushers).filter(([, login]) => login !== null)), unconfirmed: waiting };
        for (const [name, value] of Object.entries(files)) writeFileSync(join(root, `${name}.json`), JSON.stringify(value));
        const { status, stdout, stderr } = spawnSync(process.execPath, [command, join(root, 'source'), ...['admins', 'reviewers', 'pushers', 'unconfirmed'].flatMap((name) => [`--${name}`, join(root, `${name}.json`)])], { cwd: root, encoding: 'utf8', env: { ...process.env, KONZILO_VIDEO_SERVICES: 'off' } });
        assert.equal(status, 0, stderr);
        const report = JSON.parse(stdout);
        record = { source: forgejo.head(), design: report.design };
        return { refused: report.refusals.map(({ file, name }) => [file, name]), waits: report.unconfirmed.map(({ file }) => file) };
      },
      // The colour and the typeface the site is drawn in, and its title.
      drawn: () => {
        const file = content('design/design.json');
        const font = content(FONT_PATH);
        return { color: file && JSON.parse(file).values[PAGE], font: font && (font.equals(FONT) ? 'ours' : font.equals(OTHER_FONT) ? 'theirs' : 'another') };
      },
      title: () => JSON.parse(content('settings.json')).title,
      // The design the store says stands, and whether it says that the site is drawn in it.
      // It says the same whether it goes on from what the last build told of the history or reads it all.
      stands: async () => {
        const said = async (known) => {
          const { now, before: back, inUse } = await store(known).standingDesign();
          return [now.standard ? 'standard' : now.file, back === null ? null : back.standard ? 'standard' : back.file, inUse];
        };
        const whole = await said(({ history: _, ...design }) => design);
        assert.deepEqual(await said((design) => design), whole);
        return whole;
      },
    };
  };

  // Ada's design, built, in teal with our typeface.
  const drawnSite = async () => {
    const site = newSite();
    await site.store().importDesign(zipOf('teal'), { file: 'teal.zip' });
    assert.deepEqual(site.build(), { refused: [], waits: [] });
    return site;
  };
  // What Ada's own Git would push as a save of the design whole, made on the commit `on`.
  const wholeOn = (on, files = {}) => ({ ...files, 'design/saved.json': `${JSON.stringify({ on }, null, 2)}\n` });
  const TEAL = { color: 'teal', font: 'ours' };
  const REFUSED = (...paths) => ({ refused: paths.map((path) => [path, 'refusal.admin-file']), waits: [] });
  const TAKEN = REFUSED();

  describe('a file an Editor pushes', () => {
    test('while an Admin imports a design that has the file as it was does not come with it, and the import is made again', async () => {
      const site = await drawnSite();
      site.before(() => site.save('ebba', { [FONT_PATH]: OTHER_FONT }));
      const { saved } = await site.store().importDesign(zipOf('plum'), { file: 'plum.zip' });
      assert.equal(saved.commit, site.head());
      assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'plum', font: 'ours' }]);
      assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', true]);
    });

    test('while an Admin saves the design by another way than the store\'s is the Editor\'s still', async () => {
      const site = await drawnSite();
      const on = site.head();
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      site.save('ada', wholeOn(on, { 'design/design.json': fileOf('plum') }), { message: 'Import the design plum.zip' });
      assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
    });

    test('and puts back as it was, before the Admin\'s save, is the Editor\'s still, though the folder is as it was read', async () => {
      const site = await drawnSite();
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      const on = site.head();
      site.save('ebba', { [FONT_PATH]: FONT });
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      site.save('ada', wholeOn(on, { 'design/design.json': fileOf('plum') }));
      assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
    });

    test('before an Admin imports a design that has the same file is the Admin\'s with the rest', async () => {
      const site = await drawnSite();
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      assert.deepEqual(site.build(), REFUSED(FONT_PATH));
      // A post saved meanwhile changes nothing of the design.
      site.before(() => site.save('ebba', { 'articles/aaaaaaaaaaaa.md': site.post('New words.') }));
      await site.store().importDesign(zipOf('plum', OTHER_FONT), { file: 'plum.zip' });
      assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'plum', font: 'theirs' }]);
      assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', true]);
    });

    test('after an import is the Editor\'s, and stays so when an Admin changes another file of the design', async () => {
      const site = await drawnSite();
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
      site.save('bo', { 'design/design.json': fileOf('plum') });
      assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
      // The same design as the source now has, imported, is an Admin's whole.
      const { saved } = await site.store().importDesign(zipOf('plum', OTHER_FONT), { file: 'plum.zip' });
      assert.notEqual(saved.commit, null);
      assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'plum', font: 'theirs' }]);
    });
  });

  test('a file an Editor put beside the design, which it did not have, is the Editor\'s once an Admin\'s design has it', async () => {
    const site = await drawnSite();
    site.save('ebba', { 'design/pictures/ground.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>\n' });
    assert.deepEqual([site.build(), site.drawn()], [TAKEN, TEAL], 'it is in the design\'s way of nothing');
    assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
    site.save('bo', { 'design/design.json': fileOf('url("pictures/ground.svg")') });
    assert.deepEqual([site.build(), site.drawn()], [REFUSED('design/pictures/ground.svg'), TEAL]);
    assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
  });

  describe('a mark of the folder\'s', () => {
    test('that an Editor writes vouches for nothing, whatever commit it names', async () => {
      const site = await drawnSite();
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      site.save('ebba', wholeOn(site.head()));
      assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
    });

    test('that an Admin saves vouches for nothing where the commit it names is another than it was made on', async () => {
      for (const of of [() => 'f'.repeat(40), () => '', () => 'main', (site) => site.git('rev-parse', 'HEAD~2'), (site) => site.commit({ 'pages/x.md': 'x' })]) {
        const site = await drawnSite();
        site.save('ebba', { [FONT_PATH]: OTHER_FONT });
        site.save('ada', wholeOn(of(site)));
        assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL], String(of));
        assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
      }
      for (const text of ['', 'null', '{"on":{}}', '[]']) {
        const site = await drawnSite();
        site.save('ebba', { [FONT_PATH]: OTHER_FONT });
        site.save('ada', { 'design/saved.json': text });
        assert.deepEqual(site.build(), REFUSED(FONT_PATH), text);
        assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
      }
    });

    // The Editor brings the folder back to what an import replaced, and spoils the mark, so that an Admin who
    // undoes the spoilt mark by Git writes the import's own again, which names that folder.
    test('that an Admin puts back vouches for no folder an Editor has brought back', async () => {
      const site = newSite();
      site.save('ebba', { 'design/design.json': fileOf('crimson'), [FONT_PATH]: OTHER_FONT, 'design/typefaces/OFL.txt': 'x' });
      await site.store().importDesign(zipOf('teal'), { file: 'teal.zip' });
      assert.deepEqual(site.build(), TAKEN);
      const mark = site.git('show', 'main:design/saved.json');
      site.save('ebba', { 'design/design.json': fileOf('crimson'), [FONT_PATH]: OTHER_FONT, 'design/typefaces/OFL.txt': 'x', 'design/saved.json': null });
      site.save('ada', { 'design/saved.json': `${mark}\n` });
      const { refused } = site.build();
      assert.ok(refused.some(([path]) => path === 'design/design.json'));
      assert.deepEqual(site.drawn(), TEAL);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
    });
  });

  describe('a merge', () => {
    test('that changes a file neither side has so is whoever made it\'s', async () => {
      const site = await drawnSite();
      const mine = site.commit({ 'articles/aaaaaaaaaaaa.md': site.post('Mine.') }, { on: site.git('rev-parse', 'HEAD~1') });
      site.push('ebba', site.commit({ 'design/design.json': fileOf('crimson'), 'settings.json': '{"title":"Theirs"}\n' }, { on: [site.head(), mine] }));
      assert.deepEqual([site.build(), site.drawn(), site.title()], [REFUSED('settings.json', 'design/design.json'), TEAL, 'The Harbour']);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
    });

    test('that takes an older version of a file than the site has is whoever made it\'s', async () => {
      const site = await drawnSite();
      const old = site.head();
      await site.store().importDesign(zipOf('plum', OTHER_FONT), { file: 'plum.zip' });
      site.save('ada', { 'settings.json': '{"title":"The New Harbour"}\n' });
      assert.deepEqual(site.build(), TAKEN);
      // Of either side first, with commits dated as the Editor likes.
      const main = site.head();
      const mine = site.commit({ 'articles/aaaaaaaaaaaa.md': site.post('Mine.') }, { on: old, at: '2037-01-01T00:00:00Z' });
      for (const merge of [site.commit({}, { on: [main, mine], as: old }), site.commit({}, { on: [mine, main] })]) {
        assert.equal(site.git('rev-parse', `${merge}:design`), site.git('rev-parse', `${old}:design`));
        site.push('ebba', merge);
        assert.deepEqual([site.build().refused.map(([path]) => path).sort(), site.drawn(), site.title()], [['settings.json', 'design/design.json'].sort(), { color: 'plum', font: 'theirs' }, 'The New Harbour']);
        assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', true]);
        site.push('ebba', main);
      }
    });

    test('of a branch that has a file as the Editor put it back on main is not the older Admin\'s', async () => {
      const site = await drawnSite();
      const old = site.head();
      await site.store().importDesign(zipOf('plum', OTHER_FONT), { file: 'plum.zip' });
      assert.deepEqual(site.build(), TAKEN);
      site.save('ebba', { 'design/design.json': `${site.git('cat-file', 'blob', `${old}:design/design.json`)}\n`, [FONT_PATH]: FONT });
      const mine = site.commit({ 'articles/aaaaaaaaaaaa.md': site.post('Mine.') }, { on: old });
      site.push('ebba', site.commit({}, { on: [mine, site.head()] }));
      assert.deepEqual([site.build(), site.drawn().color], [REFUSED('design/design.json'), 'plum']);
      assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', true]);
    });

    test('of an Editor\'s own work with what an Admin saved meanwhile leaves the Admin\'s files the Admin\'s', async () => {
      const site = await drawnSite();
      const words = { 'articles/aaaaaaaaaaaa.md': site.post('Mine.') };
      const mine = site.commit(words);
      await site.store().importDesign(zipOf('plum', OTHER_FONT), { file: 'plum.zip' });
      site.save('ada', { 'settings.json': '{"title":"The New Harbour"}\n' });
      // As `git pull` makes it: the Editor's own commit first.
      site.push('ebba', site.commit(words, { on: [mine, site.head()], as: site.head() }));
      assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', false], 'before it is built too');
      assert.deepEqual([site.build(), site.drawn(), site.title()], [TAKEN, { color: 'plum', font: 'theirs' }, 'The New Harbour']);
      assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', true]);
    });

    test('that an Admin makes of an Editor\'s work does not make the Editor\'s files the Admin\'s, whatever mark it has', async () => {
      for (const mark of [() => ({}), (site) => wholeOn(site.head())]) {
        const site = await drawnSite();
        const theirs = site.commit({ [FONT_PATH]: OTHER_FONT, ...wholeOn('theirs') });
        site.pushers[theirs] = 'ebba';
        site.save('ada', { 'articles/aaaaaaaaaaaa.md': site.post('Ada\'s.') });
        site.push('ada', site.commit({ [FONT_PATH]: OTHER_FONT, ...mark(site) }, { on: [site.head(), theirs] }));
        assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
        assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
      }
    });
  });

  describe('a push nobody is named for yet', () => {
    test('lets nothing through, and is taken for whoever the host then names', async () => {
      for (const [login, built, drawn, stands] of [
        ['ebba', REFUSED(FONT_PATH), TEAL, ['teal.zip', 'standard', true]],
        ['ada', TAKEN, { color: 'teal', font: 'theirs' }, ['again.zip', 'teal.zip', true]],
      ]) {
        const site = await drawnSite();
        site.save('ebba', { [FONT_PATH]: OTHER_FONT });
        const unnamed = site.save(null, wholeOn(site.head()), { message: 'Import the design again.zip' });
        const { refused, waits } = site.build({ waiting: [unnamed] });
        assert.deepEqual([refused, site.drawn()], [[], TEAL]);
        assert.ok(waits.includes(FONT_PATH) || waits.includes('design/design.json'));
        assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
        site.named(unnamed, login);
        // The store knows it as soon as it is named, before the next build.
        assert.deepEqual((await site.stands()).slice(0, 2), stands.slice(0, 2));
        assert.deepEqual([site.build(), site.drawn()], [built, drawn]);
        assert.deepEqual(await site.stands(), stands);
      }
    });

    test('is nobody\'s for good once it is waited for no more', async () => {
      const site = await drawnSite();
      site.save('ebba', { [FONT_PATH]: OTHER_FONT });
      site.save(null, wholeOn(site.head()));
      assert.deepEqual([site.build(), site.drawn()], [REFUSED(FONT_PATH), TEAL]);
      assert.deepEqual(await site.stands(), ['teal.zip', 'standard', true]);
    });

    test('is the Admin\'s who made it to the store, which knows that, though the site refuses it', async () => {
      const site = await drawnSite();
      const lost = site.save(null, wholeOn(site.head(), { 'design/design.json': fileOf('plum') }), { message: 'Import the design plum.zip' });
      assert.deepEqual([site.build(), site.drawn()], [{ refused: [['design/design.json', 'refusal.pusher-unconfirmed']], waits: [] }, TEAL]);
      site.save('ebba', { 'articles/aaaaaaaaaaaa.md': site.post('New words.') });
      site.named(lost, 'ada');
      assert.deepEqual(await site.stands(), ['plum.zip', 'teal.zip', false]);
    });
  });

  test('a design somebody changed and put back is still the one the site is drawn in, and whose it was', async () => {
    const site = await drawnSite();
    const theirs = site.save('bo', { 'design/design.json': fileOf('plum') });
    assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'plum', font: 'ours' }]);
    site.save('ebba', { 'design/design.json': fileOf('crimson') });
    site.save('ebba', { 'design/design.json': fileOf('plum') });
    for (const built of [false, true]) {
      if (built) assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'plum', font: 'ours' }]);
      const { now, inUse } = await site.store().standingDesign();
      assert.deepEqual([now.commit, inUse], [theirs, true]);
    }
  });

  test('an older design of somebody who is an Admin no more is not the site\'s again by their own hand', async () => {
    const site = await drawnSite();
    const whole = (color, font) => ({ 'design/design.json': fileOf(color), [FONT_PATH]: font, ...wholeOn(site.head()) });
    const theirs = whole('crimson', OTHER_FONT);
    site.save('bo', theirs, { message: 'Import the design crimson.zip' });
    assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'crimson', font: 'theirs' }]);
    await site.store().importDesign(zipOf('plum', FONT), { file: 'plum.zip' });
    assert.deepEqual(site.build(), TAKEN);
    site.admins.splice(site.admins.indexOf('bo'), 1);
    assert.deepEqual(await site.stands(), ['plum.zip', 'crimson.zip', true]);
    site.save('bo', { ...theirs, ...wholeOn(site.head()) }, { message: 'Import the design crimson.zip' });
    assert.equal(site.drawn().color, 'plum');
    assert.deepEqual(await site.stands(), ['plum.zip', 'crimson.zip', true], 'before a build has read it');
    assert.deepEqual([site.build().refused.map(([path]) => path).includes('design/design.json'), site.drawn()], [true, { color: 'plum', font: 'ours' }]);
    assert.deepEqual(await site.stands(), ['plum.zip', 'crimson.zip', true]);
  });

  test('a design one Admin imports and another changes by Git is the other\'s, and is the one the site is drawn in', async () => {
    const site = await drawnSite();
    const theirs = site.save('bo', { 'design/design.json': fileOf('plum') });
    assert.deepEqual([site.build(), site.drawn()], [TAKEN, { color: 'plum', font: 'ours' }]);
    const { now, before: back, inUse } = await site.store().standingDesign();
    assert.deepEqual([now.commit, back.file, inUse], [theirs, 'teal.zip', true]);
    // And stays so once Bo is an Admin no more, since the site has taken it.
    site.admins.splice(site.admins.indexOf('bo'), 1);
    assert.deepEqual(site.build(), TAKEN);
    assert.equal((await site.store().standingDesign()).now.commit, theirs);
    assert.equal((await site.store().standingDesign()).inUse, true);
  });

  test('a file an Editor changes in a merge is the Editor\'s, of whatever kind', () => {
    const site = newSite();
    const first = site.head();
    site.build();
    const mine = site.commit({ 'articles/aaaaaaaaaaaa.md': site.post('Mine.') }, { on: first });
    site.save('ada', { 'articles/aaaaaaaaaaaa.md': site.post('Ada\'s.') });
    site.push('ebba', site.commit({ 'settings.json': '{"title":"Theirs"}\n' }, { on: [site.head(), mine] }));
    assert.deepEqual([site.build(), site.title()], [REFUSED('settings.json'), 'The Harbour']);
  });
});
