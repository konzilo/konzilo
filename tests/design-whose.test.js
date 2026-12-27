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
    folder = mkdtempSync(join(tmpdir(), 'konzilo-design-whose-'));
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
    const store = () => designStore({
      forgejo: 'http://forgejo',
      repository: 'harbour/source',
      token: 'secret',
      runs: '0.45',
      get: forgejo.get,
      pause: async () => {},
      known: {
        pushersOf: async (saves) => Object.fromEntries(saves.map(({ sha }) => [sha, forgejo.pushers[sha] ?? null])),
        admins: async () => admins,
        built: () => record?.design ?? null,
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
        const { status, stdout, stderr } = spawnSync(process.execPath, [command, join(root, 'source'), ...['admins', 'reviewers', 'pushers', 'unconfirmed'].flatMap((name) => [`--${name}`, join(root, `${name}.json`)])], { cwd: root, encoding: 'utf8', env: { ...process.env, KONZILO_CONTENT: '' || undefined, KONZILO_VIDEO_SERVICES: 'off' } });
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
      stands: async () => {
        const { now, before: back, inUse } = await store().standingDesign();
        return [now.standard ? 'standard' : now.file, back === null ? null : back.standard ? 'standard' : back.file, inUse];
      },
    };
  };

  test('a typeface an Editor pushes as an Admin imports a design is not taken as the Admin\'s', async () => {
    const site = newSite();
    await site.store().importDesign(zipOf('teal'), { file: 'teal.zip' });
    assert.deepEqual(site.build(), { refused: [], waits: [] });
    // The same typeface comes with the next design, so the import leaves the file as it is.
    site.before(() => site.save('ebba', { [FONT_PATH]: OTHER_FONT }));
    await site.store().importDesign(zipOf('plum'), { file: 'plum.zip' });
    site.build();
    assert.equal(site.drawn().font, 'ours');
  });

  test('a file an Editor changes in a merge is the Editor\'s', () => {
    const site = newSite();
    const first = site.head();
    site.build();
    const mine = site.commit({ 'articles/aaaaaaaaaaaa.md': site.post('Mine.') }, { on: first });
    site.save('ada', { 'articles/aaaaaaaaaaaa.md': site.post('Ada\'s.') });
    site.push('ebba', site.commit({ 'settings.json': '{"title":"Theirs"}\n' }, { on: [site.head(), mine] }));
    assert.deepEqual(site.build().refused, [['settings.json', 'refusal.admin-file']]);
    assert.equal(site.title(), 'The Harbour');
  });
});
