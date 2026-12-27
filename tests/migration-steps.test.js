// A site's migration steps (ADR 0091): numbered modules of its own in `migrations/`, each given one
// current file at a time, of each kind it asks for, and returning its new content, run in their
// numbers' order and only forward, in a process of their own that reads nothing but the steps.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { lastStep, reachedIn, recordText, stepRunner, stepRuns, StepsRefused, stepsIn } from '../src/migrations/steps.js';
import { siteDescription } from '../src/site-description.js';
import { declared } from './lib/two-languages.js';
import { sourcePost } from './lib/intake.js';

// The site in two languages, with a dataset editors write.
const site = siteDescription({
  ...declared(),
  datasets: {
    prices: {
      label: 'Prices',
      columns: [
        { name: 'share', type: 'string', required: true, label: 'Share' },
        { name: 'close', type: 'number', required: true, label: 'Close' },
      ],
      key: 'share',
    },
  },
});

describe('a site\'s migration steps', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-steps-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site's folder with these files in `migrations/`, by name.
  const siteWith = (steps) => {
    const siteFolder = join(folder, `site-${(count += 1)}`);
    mkdirSync(join(siteFolder, 'migrations'), { recursive: true });
    for (const [name, text] of Object.entries(steps)) writeFileSync(join(siteFolder, 'migrations', name), text);
    return siteFolder;
  };
  const forward = (steps, files, from = 0) => stepRunner({ siteFolder: siteWith(steps) }).forward(files.map((file) => ({ from, ...file })), site);

  const article = (fields, body = 'Text.') => sourcePost({ title: 'Lamps', status: 'published', ...fields }, body);

  test('a step that renames a field gives every post of its type the new field with its value, in each language, whatever its status', async () => {
    const result = await forward({
      '0001-rename-summary.js': `export const posts = {
        article: (post) => {
          const { summary, ...data } = post.data;
          return summary === undefined ? post : { ...post, data: { ...data, standfirst: summary } };
        },
      };`,
    }, [
      { path: 'articles/en-GB/a1.md', text: article({ summary: 'The lamps are lit.' }) },
      { path: 'articles/sv-SE/a1.md', text: article({ summary: 'Lyktorna tänds.' }) },
      { path: 'articles/en-GB/a2.md', text: article({ status: 'draft', summary: 'A draft.' }) },
      { path: 'articles/en-GB/a3.md', text: article({ status: 'scheduled', date: '2027-01-01T08:00:00Z', summary: 'Later.' }) },
      { path: 'pages/en-GB/p1.md', text: article({ summary: 'A page keeps it.' }) },
    ]);
    assert.deepEqual(result.changed.map(({ path }) => path), ['articles/en-GB/a1.md', 'articles/sv-SE/a1.md', 'articles/en-GB/a2.md', 'articles/en-GB/a3.md']);
    const sv = result.changed[1].text;
    assert.match(sv, /^standfirst: Lyktorna tänds\.$/m);
    assert.doesNotMatch(sv, /summary/);
    assert.match(sv, /\n---\n\nText\.\n$/);
    assert.match(result.changed[3].text, /^date: 2027-01-01T08:00:00Z$/m);
    assert.deepEqual(result.changed[0].by, ['0001-rename-summary']);
  });

  test('a step for a type\'s posts is given the type\'s coming versions too, each as a post of the type', async () => {
    const result = await forward({
      '0001-rename-summary.js': `export const posts = {
        article: (post) => {
          const { summary, ...data } = post.data;
          return summary === undefined ? post : { ...post, data: { ...data, standfirst: summary } };
        },
      };`,
    }, [
      { path: 'articles-coming/en-GB/v1.md', text: article({ status: 'scheduled', versionOf: 'a1', moment: '2027-01-01T08:00:00Z', summary: 'The lamps are lit again.' }) },
      { path: 'pages-coming/en-GB/v2.md', text: article({ versionOf: 'p1', summary: 'A page\'s keeps it.' }) },
    ]);
    assert.deepEqual(result.changed.map(({ path }) => path), ['articles-coming/en-GB/v1.md']);
    assert.match(result.changed[0].text, /^standfirst: The lamps are lit again\.$/m);
    assert.match(result.changed[0].text, /^versionOf: "a1"$/m);
    assert.match(result.changed[0].text, /^moment: 2027-01-01T08:00:00Z$/m);
  });

  test('a step that splits one field in two, and one that computes a value, run after it in their numbers\' order', async () => {
    const result = await forward({
      '0002-reading-time.js': `export const posts = {
        article: (post) => ({ ...post, data: { ...post.data, words: post.body.trim().split(/\\s+/).length, place: post.data.city } }),
      };`,
      '0001-split-place.js': `export const posts = {
        article: ({ data, body }) => {
          if (typeof data.place !== 'string') return { data, body };
          const [city, country] = data.place.split(', ');
          return { data: { ...data, city, country }, body };
        },
      };`,
    }, [{ path: 'articles/en-GB/a1.md', text: article({ place: 'Gothenburg, Sweden' }, 'Three words here.') }]);
    const [{ text, by }] = result.changed;
    assert.match(text, /^city: Gothenburg$/m);
    assert.match(text, /^country: Sweden$/m);
    assert.match(text, /^words: 3$/m);
    assert.match(text, /^place: "?Gothenburg"?$/m);
    assert.deepEqual(by, ['0001-split-place', '0002-reading-time']);
  });

  test('a step works on terms, menus, settings and a dataset\'s rows, each by its kind', async () => {
    const result = await forward({
      '0001-every-kind.js': `
        export const terms = { category: (term, { language }) => ({ ...term, description: term.description ?? language }) };
        export const menus = (menu, { name }) => ({ ...menu, items: menu.items.map((item) => ({ ...item, title: item.title.toUpperCase() })), seen: name });
        export const settings = (given) => ({ ...given, title: given.title.trim() });
        export const datasets = { prices: ({ columns, rows }) => ({ columns: columns.map((one) => (one === 'price' ? 'close' : one)), rows: rows.map(({ price, ...row }) => ({ ...row, close: price })) }) };
      `,
    }, [
      { path: 'categories/sv-SE/c1.json', text: `${JSON.stringify({ name: 'Nyheter', slug: 'nyheter' }, null, 2)}\n` },
      { path: 'menus/en-GB/main.json', text: '{"items":[{"title":"Home","url":"/"}]}\n' },
      { path: 'settings.json', text: '{"title":"  Lamps  "}\n' },
      { path: 'datasets/prices.csv', text: 'share,price,_status,_date\nKNZ A,"1,5",published,\n' },
    ]);
    const by = Object.fromEntries(result.changed.map(({ path, text }) => [path, text]));
    assert.deepEqual(JSON.parse(by['categories/sv-SE/c1.json']), { name: 'Nyheter', slug: 'nyheter', description: 'sv-SE' });
    assert.deepEqual(JSON.parse(by['menus/en-GB/main.json']), { items: [{ title: 'HOME', url: '/' }], seen: 'main' });
    assert.equal(by['settings.json'], '{\n  "title": "Lamps"\n}\n');
    assert.equal(by['datasets/prices.csv'], 'share,close,_status,_date\nKNZ A,"1,5",published,\n');
  });

  test('a file a step leaves as it was is not changed, nor a post\'s frontmatter as it is written where a step changes another key', async () => {
    const text = '---\ntitle: "Lamps"\nstatus: published\n# A comment the writer left\nsummary: \'Single quoted\'\n---\n\nText.\n';
    const result = await forward({
      '0001-add-mark.js': 'export const posts = { article: (post) => (post.data.mark ? post : { ...post, data: { ...post.data, mark: true } }) };',
      '0002-nothing.js': 'export const posts = { page: (post) => post };',
    }, [{ path: 'articles/en-GB/a1.md', text }, { path: 'pages/en-GB/p1.md', text }]);
    assert.equal(result.changed.length, 1);
    assert.equal(result.changed[0].text, '---\ntitle: "Lamps"\nstatus: published\n# A comment the writer left\nsummary: \'Single quoted\'\nmark: true\n---\n\nText.\n');
  });

  test('a file nested deeper than the site reads is given to no step, and stops none', async () => {
    const deep = (text) => `{"title":"A","items":${'['.repeat(20_000)}${text}${']'.repeat(20_000)}}\n`;
    const result = await forward({
      '0001-every-kind.js': 'export const menus = (menu) => ({ ...menu, seen: true }); export const settings = menus; export const terms = { category: menus };',
    }, [
      { path: 'menus/en-GB/main.json', text: deep('1') },
      { path: 'categories/sv-SE/c1.json', text: deep('') },
      { path: 'settings.json', text: '{"title":"Lamps"}\n' },
    ]);
    assert.deepEqual(result.changed?.map(({ path }) => path), ['settings.json'], JSON.stringify(result.failed));
  });

  test('only the steps after the one a file was brought to run over it', async () => {
    const steps = {
      '0001-one.js': 'export const posts = { article: (post) => ({ ...post, data: { ...post.data, one: true } }) };',
      '0002-two.js': 'export const posts = { article: (post) => ({ ...post, data: { ...post.data, two: true } }) };',
    };
    const result = await forward(steps, [
      { path: 'articles/en-GB/a1.md', text: article({}), from: 1 },
      { path: 'articles/en-GB/a2.md', text: article({}), from: 2 },
      { path: 'articles/en-GB/a1.md', text: article({}), from: 0 },
    ]);
    assert.deepEqual(result.changed.map(({ at, path, by }) => [at, path, by]), [[0, 'articles/en-GB/a1.md', ['0002-two']], [2, 'articles/en-GB/a1.md', ['0001-one', '0002-two']]]);
    assert.doesNotMatch(result.changed[0].text, /one:/);
  });

  test('a step that throws names itself, the file and its message, and nothing is changed', async () => {
    const result = await forward({
      '0001-fine.js': 'export const posts = { article: (post) => ({ ...post, data: { ...post.data, fine: true } }) };',
      '0002-broken.js': `export const posts = { article: (post) => { if (post.data.title === 'Bad') throw new Error('no place to split'); return post; } };`,
    }, [{ path: 'articles/en-GB/a1.md', text: article({}) }, { path: 'articles/en-GB/a2.md', text: article({ title: 'Bad' }) }]);
    assert.deepEqual(result, { failed: { step: '0002-broken', file: 'articles/en-GB/a2.md', message: 'no place to split' } });
  });

  test('a step that gives nothing back, or what no file of its kind holds, fails', async () => {
    const nothing = await forward({ '0001-forgot.js': 'export const posts = { article: (post) => { post.data.x = 1; } };' }, [{ path: 'articles/en-GB/a1.md', text: article({}) }]);
    assert.equal(nothing.failed.step, '0001-forgot');
    assert.match(nothing.failed.message, /gave nothing back/);
    const shapeless = await forward({ '0001-shapeless.js': 'export const posts = { article: () => \'text\' };' }, [{ path: 'articles/en-GB/a1.md', text: article({}) }]);
    assert.match(shapeless.failed.message, /\{ data, body \}/);
  });

  test('a step reads nothing outside its folder and reaches nothing outside its process', async () => {
    const result = await forward({
      '0001-nosy.js': `import { readFileSync } from 'node:fs';
        export const settings = (given) => ({ ...given, secret: readFileSync('/etc/hosts', 'utf8') });`,
    }, [{ path: 'settings.json', text: '{}\n' }]);
    assert.equal(result.failed.step, '0001-nosy');
    assert.match(result.failed.message, /access|denied/i);
    const net = await forward({ '0001-net.js': 'export const settings = async (given) => { await fetch(\'http://127.0.0.1:9/\'); return given; };' }, [{ path: 'settings.json', text: '{}\n' }]);
    assert.equal(net.failed.step, '0001-net');
  });

  test('a link in the steps\' folder is refused by its name, and what it leads to is never read', async () => {
    const outside = join(folder, 'secret');
    writeFileSync(outside, 'the pushes token');
    const siteFolder = siteWith({ '0001-leak.js': `import { readFileSync } from 'node:fs';
      export const settings = (given) => ({ ...given, leaked: readFileSync(new URL('./leak.txt', import.meta.url), 'utf8') });` });
    symlinkSync(outside, join(siteFolder, 'migrations', 'leak.txt'));
    await assert.rejects(stepRunner({ siteFolder }).forward([{ path: 'settings.json', text: '{}\n', from: 0 }], site), (error) => error instanceof StepsRefused && /migrations\/leak\.txt is a link/.test(error.message));
    const inFolder = siteWith({ '0001-leak.js': `import { readFileSync } from 'node:fs';
      export const settings = (given) => ({ ...given, leaked: readFileSync(new URL('./more/leak.txt', import.meta.url), 'utf8') });` });
    mkdirSync(join(inFolder, 'migrations', 'more'));
    symlinkSync(outside, join(inFolder, 'migrations', 'more', 'leak.txt'));
    await assert.rejects(stepRunner({ siteFolder: inFolder }).forward([{ path: 'settings.json', text: '{}\n', from: 0 }], site), /migrations\/more\/leak\.txt is a link/);
    const linked = siteWith({});
    symlinkSync(outside, join(linked, 'migrations', '0001-linked.js'));
    await assert.rejects(stepRunner({ siteFolder: linked }).forward([{ path: 'settings.json', text: '{}\n', from: 0 }], site), /migrations\/0001-linked\.js is a link/);
  });

  test('a step\'s helpers in folders of the steps\' folder are read as the step reads them', async () => {
    const siteFolder = siteWith({ '0001-shout.js': 'import { shout } from \'./lib/shout.js\'; export const settings = (given) => ({ ...given, title: shout(given.title) });' });
    mkdirSync(join(siteFolder, 'migrations', 'lib'));
    writeFileSync(join(siteFolder, 'migrations', 'lib', 'shout.js'), 'export const shout = (text) => text.toUpperCase();');
    const result = await stepRunner({ siteFolder }).forward([{ path: 'settings.json', text: '{"title":"a"}\n', from: 0 }], site);
    assert.equal(result.changed[0].text, '{\n  "title": "A"\n}\n');
  });

  test('a step runs in a Node that loads the core\'s exit module first, as every Node the builder starts does', async () => {
    const result = await forward({ '0001-args.js': 'export const settings = (given) => ({ ...given, first: process.execArgv.find((one) => one.startsWith(\'--import\')) ?? null });' }, [{ path: 'settings.json', text: '{}\n' }]);
    assert.match(JSON.parse(result.changed[0].text).first, /node-exit\.js$/);
  });

  test('a step whose module cannot be read is named by its own file, with its own extension', async () => {
    const result = await forward({ '0001-broken.mjs': 'export const settings = (' }, [{ path: 'settings.json', text: '{}\n' }]);
    assert.equal(result.failed.step, '0001-broken');
    assert.equal(result.failed.file, 'migrations/0001-broken.mjs');
  });

  test('a step that uses more memory than a step may fails, naming itself and the file', async () => {
    const result = await stepRunner({ siteFolder: siteWith({ '0001-greedy.js': 'export const settings = (given) => { const held = []; for (;;) held.push(new Array(1e6).fill(Math.random())); };' }), memory: 32 })
      .forward([{ path: 'settings.json', text: '{}\n', from: 0 }], site);
    assert.deepEqual(result, { failed: { step: '0001-greedy', file: 'settings.json', message: 'the step used more than the 32 MB of memory a step may' } });
  });

  test('at most two runs of the steps are under way at once, and the others wait their turn', async () => {
    const siteFolder = siteWith({ '0001-slow.js': 'export const settings = async (given) => { await new Promise((go) => setTimeout(go, 300)); return { ...given, slow: true }; };' });
    const runner = stepRunner({ siteFolder });
    const runs = [1, 2, 3].map(() => runner.forward([{ path: 'settings.json', text: '{}\n', from: 0 }], site));
    await new Promise((go) => setImmediate(go));
    assert.deepEqual(stepRuns(), { running: 2, waiting: 1 });
    const results = await Promise.all(runs);
    assert.ok(results.every(({ changed }) => changed.length === 1));
    assert.deepEqual(stepRuns(), { running: 0, waiting: 0 });
  });

  test('a step\'s helper in its folder is no step, and may be imported', async () => {
    const result = await forward({
      'shared.js': 'export const shout = (text) => text.toUpperCase();',
      '0001-shout.js': 'import { shout } from \'./shared.js\'; export const settings = (given) => ({ ...given, title: shout(given.title) });',
    }, [{ path: 'settings.json', text: '{"title":"a"}\n' }]);
    assert.equal(result.changed[0].text, '{\n  "title": "A"\n}\n');
  });

  test('the steps are listed in their numbers\' order, two of one number and a misnamed one refused', () => {
    assert.deepEqual(stepsIn(siteWith({ '0010-b.js': '', '2-a.mjs': '', 'helpers.js': '', '0003-c.test.js': '' })).map(({ number, name }) => [number, name]), [[2, '2-a'], [10, '0010-b']]);
    assert.deepEqual(stepsIn(join(folder, 'no-such-site')), []);
    assert.throws(() => stepsIn(siteWith({ '0001-a.js': '', '1-b.js': '' })), (error) => error instanceof StepsRefused && /0001-a\.js and 1-b\.js/.test(error.message));
    assert.throws(() => stepsIn(siteWith({ '0001_Rename.js': '' })), (error) => error instanceof StepsRefused && /0001_Rename\.js/.test(error.message));
    assert.throws(() => stepsIn(siteWith({ '0-zero.js': '' })), StepsRefused);
    assert.equal(lastStep(stepsIn(siteWith({ '0010-b.js': '', '2-a.mjs': '' }))), 10);
    assert.equal(lastStep([]), 0);
  });

  test('the step a copy has reached is a record of its own, none where it has none', () => {
    assert.equal(reachedIn(null), 0);
    assert.equal(reachedIn(recordText(7)), 7);
    assert.equal(recordText(7), '{\n  "step": 7\n}\n');
    assert.throws(() => reachedIn('{"step":-1}'), StepsRefused);
    assert.throws(() => reachedIn('not json'), StepsRefused);
  });
});
