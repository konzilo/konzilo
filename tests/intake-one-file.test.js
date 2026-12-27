// One file never stops a run: whatever a source file holds, however deep, long or broken, it is refused alone, with
// a reason that says what to do, or taken, in a time an editor can wait, and every other post goes out.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { reader } from '../src/intake/reader.js';
import { everyElement, namedImages, pageSource, run, sourcePost, written } from './lib/intake.js';
import { working } from './lib/worked.js';

const HEAVY = 'pages/1a2b3c4d5e6f.md';
const OTHER = 'pages/2b3c4d5e6f7a.md';
const other = sourcePost({ title: 'Another page', slug: 'another-page', status: 'published' }, 'Words.');
const page = { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'section', 'callout'] };
const site = { ...everyElement, types: { page } };

// Longer than a run of any of these takes on a slow machine, and shorter than each took that never came to its end.
const WAITED = 20_000;

/** The refusals of `source` as a page beside another, which goes out all the same: each { name, values, block, line }. */
function refusedOf(source) {
  const worked = working();
  const result = run({ [HEAVY]: source, [OTHER]: other }, site);
  const took = worked();
  assert.ok(took < WAITED, `the run took ${took} ms`);
  assert.ok(written(result)['pages/another-page.md'], 'the other page goes out');
  assert.deepEqual(result.refusals.filter(({ file }) => file !== HEAVY), []);
  return result.refusals.map(({ name, values, block, line }) => ({ name, values, block, line }));
}
const refusedBody = (body) => refusedOf(pageSource(body));

const nested = (depth, open, inner, close = '') => `${open.repeat(depth)}${inner}${close.repeat(depth)}`;
const containers = (depth) => [...Array.from({ length: depth }, (_, at) => `${':'.repeat(depth - at + 2)}callout{status="info"}`), 'Words.', ...Array.from({ length: depth }, (_, at) => ':'.repeat(at + 3))].join('\n\n');

describe('a body nested deeper than anybody writes', () => {
  const deep = (block, line) => ({ name: 'refusal.body-deep', values: { most: 100 }, block, line });
  const cases = [
    ['1,200 quotations one within another', nested(1200, '> ', 'Words.'), 'quote'],
    ['100,000 quotations one within another', nested(100_000, '>', 'Words.'), 'quote'],
    ['lists one within another', Array.from({ length: 200 }, (_, at) => `${'  '.repeat(at)}- One`).join('\n'), 'list'],
    ['lists on one line', nested(3000, '1. ', 'One'), 'list'],
    ['components one within another', containers(150), 'callout'],
    ['bold and italic one within another', `${nested(3000, '*a **b ', 'c')}${'***'.repeat(3000)}`, 'paragraph'],
    ['raw marks one within another', nested(3000, 'a<sup>b<sub>', 'c', '</sub></sup>'), 'paragraph'],
  ];
  for (const [what, body, name] of cases) {
    test(`${what} are refused alone, at their block`, () => {
      assert.deepEqual(refusedBody(`First.\n\n${body}`), [deep({ path: '2', name }, 9)]);
    });
  }
});

describe('a body with more of one mark than the site goes through', () => {
  const marks = (mark, path = '1', name = 'paragraph') => [{ name: 'refusal.body-marks', values: { mark }, block: { path, name }, line: 7 }];
  const table = (rows) => `| A | B |\n| --- | --- |\n${'| 10:30 | 11:45 |\n'.repeat(rows)}`;
  const cases = [
    ['100,000 colons in one paragraph are refused', 'a:b '.repeat(100_000), marks(':')],
    ['as many in 1,000 paragraphs are taken', `${'a:b '.repeat(100)}\n\n`.repeat(1000), []],
    ['2,000 rows of times in a table are taken', table(2000), []],
    ['a table of 40,000 rows of times is refused', table(40_000), marks(':', '1', 'table')],
    ['as many times in a block of code are taken', `~~~\n${'10:30 11:45\n'.repeat(40_000)}~~~`, []],
    ['50,000 prices in one paragraph are taken', '$5 and '.repeat(50_000), []],
    ['50,000 dollar signs before a link are refused', '$ [a](/b/) '.repeat(50_000), marks('$')],
    ['colons before the ends of 50,000 lines are refused', 'Words:\n'.repeat(50_000), marks(':')],
    ['50,000 times and spans of code in one paragraph are refused', '10:30 `a` '.repeat(50_000), marks(':')],
    ['50,000 headings with a colon, none with an empty line after it, are refused', '# a:b\n'.repeat(50_000), marks(':', '1', 'heading')],
    ['as many with an empty line after each are taken', '## a:b\n\n'.repeat(5000), []],
    ['50,000 colons right before a letter beyond ASCII are refused', 'a:å\n\n'.repeat(50_000), marks(':')],
    ['50,000 footnotes each on the line after a text beyond ASCII are refused', 'å\n[^1]: a\n\n'.repeat(50_000), marks('[^1]:')],
    ['3,000 footnotes on lines of their own are taken', `${Array.from({ length: 3000 }, (_, at) => `Så[^${at + 1}].`).join('\n\n')}\n\n${Array.from({ length: 3000 }, (_, at) => `[^${at + 1}]: Så här: https://www.example.org/${at}/`).join('\n')}`, []],
    ['one word of 50,000 www. is refused', 'www._'.repeat(50_000), marks('www.')],
    ['one word of 200,000 underscores and letters is refused', '_a'.repeat(200_000), marks('_')],
    ['what costs no more until it is written is refused at its block', `First.\n\n${'a&#95;'.repeat(60_000)}`, [{ ...marks('_', '2')[0], line: 9 }]],
    ['200,000 brackets and italics in one text beyond ASCII are refused', ']å*a* '.repeat(200_000), marks('*')],
    ['2,000 rows of links and times in a table are taken', `| A | B |\n| --- | --- |\n${'| [Föreningen](https://www.example.org/a/) | 18:30 |\n'.repeat(2000)}`, []],
    ['10,000 links in a list are taken', '- [One](https://www.example.org/a/): two\n'.repeat(10_000), []],
    ['2,000 web addresses in one paragraph are taken', 'See https://www.example.org/a/?b=c now. '.repeat(2000), []],
  ];
  for (const [what, body, refusals] of cases) test(what, () => assert.deepEqual(refusedBody(body), refusals));
});

describe('a body that is long, on one line or in many', () => {
  const taken = [
    ['tags that open none', '\\<a '.repeat(50_000)],
    ['comments that never close', '\\<!-- '.repeat(50_000)],
    ['processing instructions that never close', '\\<? '.repeat(50_000)],
    ['declarations that never close', '\\<!a '.repeat(50_000)],
    ['ampersands', '&amp '.repeat(50_000)],
    ['one word', 'a'.repeat(1_000_000)],
    ['spans of code', '`a` b '.repeat(20_000)],
    ['runs of backticks in a block of code', `~~~\n${'` '.repeat(200_000)}\n~~~`],
    ['blocks each written with a fallback', 'See https<!-- -->://example.com today.\n\n'.repeat(5000)],
    ['blocks each written with the last fallback', 'One <strong>two.</strong>three.\n\n'.repeat(3000)],
    ['paragraphs', 'Words.\n\n'.repeat(40_000)],
    ['blanks in a line of code', `~~~\na${' '.repeat(500_000)}b\n~~~`],
    ['formulas of one letter on one line', `${'$x$ '.repeat(60_000)}for $5 or $6.`],
    ['blanks between two words', `a${' '.repeat(500_000)}b`],
  ];
  for (const [what, body] of taken) test(`${what} are taken in a moment`, () => assert.deepEqual(refusedBody(body), []));
});

describe('a table whose cells span more than a table is wide', () => {
  const spans = (columns, attribute = 'colspan') => `<table>\n<thead>\n<tr><th ${attribute}="${columns}">A</th></tr>\n</thead>\n</table>`;
  const wide = (columns) => [{ name: 'refusal.table-columns', values: { columns: { number: columns }, most: { number: 1000 } }, block: { path: '1', name: 'table' }, line: 7 }];
  for (const columns of [1001, 100_000_000, 4_294_967_296]) test(`${columns} columns are refused`, () => assert.deepEqual(refusedBody(spans(columns)), wide(columns)));
  test('1,000 columns are taken', () => assert.deepEqual(refusedBody(spans(1000)), []));
  test('a row that spans more rows than there are is refused', () => {
    assert.deepEqual(refusedBody(spans(4_294_967_296, 'rowspan')).map(({ name }) => name), ['refusal.table-spans']);
  });
});

describe('a file that holds more than a call may be given', () => {
  const beside = (files, declared = site) => {
    const result = run({ [OTHER]: other, ...files }, declared);
    assert.ok(written(result)['pages/another-page.md'], 'the other page goes out');
    assert.deepEqual(result.broken, []);
    return result;
  };
  const prices = { ...site, datasets: { prices: { label: 'Prices', key: ['name'], columns: [{ name: 'name', label: 'Name', type: 'string', required: true }] } } };

  test('is a dataset of 10 MB of columns nobody declared, refused alone', () => {
    assert.equal(beside({ 'datasets/prices.csv': ','.repeat(10_000_000) }, prices).refusals[0].name, 'refusal.dataset-column-undeclared');
  });

  test('is a dataset of 5,000,000 rows, refused alone, saying how many it holds', () => {
    const { refusals } = beside({ 'datasets/prices.csv': `name\n${'a\n'.repeat(5_000_000)}` }, prices);
    assert.deepEqual(refusals.map(({ name, values }) => [name, values.rows]), [['refusal.dataset-rows', { number: 5_000_000 }]]);
  });

  test('is a dataset of 10,000,000 empty lines, taken without them', () => {
    assert.deepEqual(beside({ 'datasets/prices.csv': `name\n${'\n'.repeat(10_000_000)}Lantern\n` }, prices).refusals, []);
  });

  test('is a dataset whose file is three times what one takes, refused alone before it is read', () => {
    const { refusals } = beside({ 'datasets/prices.csv': `name\n"${'a'.repeat(30_000_000)}` }, prices);
    assert.deepEqual(refusals.map(({ name, values }) => [name, values.bytes]), [['refusal.dataset-bytes', { number: 30_000_006 }]]);
  });

  test('is a dataset of 300,000 columns nobody declared, refused alone', () => {
    const { refusals } = beside({ 'datasets/prices.csv': 'a,'.repeat(300_000) }, prices);
    assert.deepEqual([...new Set(refusals.map(({ file, name }) => `${file} ${name}`))], ['datasets/prices.csv refusal.dataset-column-undeclared']);
  });

  test('is a post of 180,000 fields nobody declared, taken without them', () => {
    assert.deepEqual(beside({ [HEAVY]: head(Array.from({ length: 180_000 }, (_, at) => `k${at}: 1`).join('\n')) }).refusals, []);
  });

  test('is a menu of 200,000 keys nobody declared, taken without them', () => {
    const keys = Object.fromEntries(Array.from({ length: 200_000 }, (_, at) => [`k${at}`, 1]));
    assert.deepEqual(beside({ 'menus/main.json': JSON.stringify({ items: [], ...keys }) }, { ...site, menus: { main: { label: 'Main menu' } } }).refusals, []);
  });

  test('is a body of 200,000 footnotes, refused alone', () => {
    assert.equal(beside({ [HEAVY]: pageSource('[^1]: a\n'.repeat(200_000)) }).refusals[0].file, HEAVY);
  });
});

describe('a file with more wrong in it than anyone reads', () => {
  const refusals = (body) => refusedBody(body).map(({ name, block, line }) => [name, block.path, line]);

  test('is told of its first 1,000 reasons, in the order they stand', () => {
    const told = refusals('---\n\n'.repeat(5000));
    assert.equal(told.length, 1000);
    assert.deepEqual(told.at(-1), ['refusal.constructs.thematicBreak', '1000', 7 + 999 * 2]);
  });

  test('is warned of its first 1,000 fields nobody declared', () => {
    const { warnings } = run({ [HEAVY]: head(Array.from({ length: 5000 }, (_, at) => `k${at}: 1`).join('\n')) }, site);
    assert.equal(warnings.filter(({ file }) => file === HEAVY).length, 1000);
  });

  test('leaves every reason of another file told', () => {
    const { refusals: found } = run({ [HEAVY]: pageSource('---\n\n'.repeat(5000)), [OTHER]: sourcePost({ title: 'Another page', slug: 'another-page', status: 'published' }, '---') }, site);
    assert.equal(found.filter(({ file }) => file === OTHER).length, 1);
  });
});

const head = (more) => `---\ntitle: A page\nslug: a-page\nstatus: published\n${more}\n---\n\nWords.\n`;
const list = (depth) => `${'['.repeat(depth)}${']'.repeat(depth)}`;

describe('the fields at the top of a post', () => {
  const unread = (detail, line) => [{ name: 'refusal.source-yaml', values: { detail }, block: undefined, line }];
  const laughs = ['a: &a [x, x, x, x, x, x, x, x, x, x]', ...['b', 'c', 'd', 'e'].map((name, at) => `${name}: &${name} [${Array(10).fill(`*${'abcd'[at]}`).join(', ')}]`)].join('\n');
  const cases = [
    ['a star before a word, which names what the file does not hold', '---\ntitle: *Important\nstatus: published\n---\n', unread('BAD_ALIAS', 2)],
    ['a list made of lists made of lists', head(laughs), unread('BAD_ALIAS', 6)],
    ['1,000 mentions of one long list', head(`a: &a [${'x, '.repeat(50_000)}]\nb: [${'*a, '.repeat(1000)}]`), unread('BAD_ALIAS', 6)],
    ['a list that holds itself', head('a: &a [*a]'), [{ name: 'refusal.source-deep', values: { most: 100 }, block: undefined, line: 1 }]],
    ['lists 200 deep', head(`a: ${list(200)}`), [{ name: 'refusal.source-deep', values: { most: 100 }, block: undefined, line: 5 }]],
    ['a field given twice', head('a: 1\ntitle: Another'), unread('DUPLICATE_KEY', 6)],
    ['a field given twice within another', head('a: { b: 1, b: 2 }'), unread('DUPLICATE_KEY', 5)],
    ['a value whose name breaks how it is told', head('date: { toString: 1 }'), [{ name: 'refusal.source-key', values: { key: 'toString' }, block: undefined, line: 1 }]],
    ['100,000 fields nobody declared', head(Array.from({ length: 100_000 }, (_, at) => `k${at}: 1`).join('\n')), null],
    ['100,000 stray marks', head('"a" '.repeat(100_000)), null],
    ['fields 90 deep', head(`a: ${list(90)}`), null],
    ['more text than any post has', head(`a: ${'Words '.repeat(400_000)}`), [{ name: 'refusal.source-large', values: { most: 2 }, block: undefined, line: 1 }]],
  ];
  for (const [what, source, refusals] of cases) {
    test(what, () => {
      const found = refusedOf(source);
      if (refusals !== null) assert.deepEqual(found, refusals);
    });
  }
  test('broken UTF-8, a mark of the byte order and Windows line ends are read', () => {
    const source = Buffer.concat([Buffer.from('\ufeff---\r\ntitle: A page\r\nstatus: published\r\n---\r\n\r\nWords '), Buffer.from([0xff, 0xc3, 0x28, 0xed, 0xa0, 0x80, 0])]);
    assert.deepEqual(refusedOf(source), []);
  });
});

describe('a file of an Admin\'s, or a term', () => {
  const declared = { ...site, menus: { main: { label: 'Main menu' } }, taxonomies: { topic: { label: 'Topic', plural: 'Topics', collection: 'topics' } } };
  const items = (depth) => `${'{"title":"A","url":"/a/","items":['.repeat(depth)}${']}'.repeat(depth)}`;
  const refusedFile = (path, contents) => {
    const worked = working();
    const result = run({ [path]: contents, [OTHER]: other }, declared);
    assert.ok(worked() < WAITED);
    assert.ok(written(result)['pages/another-page.md'], 'the other page goes out');
    return result.refusals.map(({ file, name, values }) => ({ file, name, values }));
  };
  const deep = { name: 'refusal.source-deep', values: { most: 100 } };
  const cases = [
    ['menus/main.json', `{"items":[${items(5000)}]}`, deep],
    ['settings.json', `{"identity":${list(100_000)}}`, deep],
    ['redirects.json', `{"rules":[{"from":${list(20_000)},"to":"/a/"}]}`, deep],
    ['services.json', `{"services":[{"id":${list(20_000)}}]}`, deep],
    ['menus/main.json', '{"items":[{"title":"A","url":{"toString":1}}]}', { name: 'refusal.source-key', values: { key: 'toString' } }],
    ['redirects.json', '{"rules":[{"from":"/a/","to":"/b/","status":{"valueOf":1}}]}', { name: 'refusal.source-key', values: { key: 'valueOf' } }],
    ['services.json', '{"services":[{"id":{"__proto__":1}}]}', { name: 'refusal.source-key', values: { key: '__proto__' } }],
  ];
  for (const [path, contents, refusal] of cases) test(`${path} is refused alone: ${contents.slice(0, 60)}`, () => assert.deepEqual(refusedFile(path, contents), [{ file: path, ...refusal }]));
  test('a menu of 50 levels is taken', () => assert.deepEqual(refusedFile('menus/main.json', `{"items":[${items(45)}]}`), []));
  const many = (length, make) => Array.from({ length }, (_, at) => make(at)).join(',');
  test('80,000 redirects that each lead to the next are taken', () => {
    assert.deepEqual(refusedFile('redirects.json', `{"rules":[${many(80_000, (at) => `{"from":"/a${at}/","to":"/a${at + 1}/"}`)}]}`), []);
  });
  test('80,000 redirects that lead round to the first are each refused', () => {
    const found = refusedFile('redirects.json', `{"rules":[${many(80_000, (at) => `{"from":"/a${at}/","to":"/a${(at + 1) % 80_000}/"}`)}]}`);
    assert.deepEqual(found[0], { file: 'redirects.json', name: 'refusal.rule-loop', values: { source: '/a0/' } });
    assert.equal(found.length, 1000);
  });
  for (const [path, name] of [['menus/main.json', 'items'], ['redirects.json', 'rules'], ['redirects.json', 'released'], ['services.json', 'services']]) {
    test(`3,000,000 ${name} of ${path} with nothing in them are refused`, () => {
      assert.equal(refusedFile(path, `{"${name}":[${many(3_000_000, () => '{}')}]}`).length, 1000);
    });
  }
  test('a service with 3,000,000 empty rows of what it stores is refused', () => {
    assert.equal(refusedFile('services.json', `{"services":[{"id":"map","storage":[${many(3_000_000, () => '{}')}]}]}`).length, 1000);
  });
  test('a file of more than ten million characters is refused, whatever it holds', () => {
    assert.deepEqual(refusedFile('settings.json', `{"title":"${'A'.repeat(10_000_000)}"}`), [{ file: 'settings.json', name: 'refusal.file-large', values: { most: 10 } }]);
  });
  test('a term nobody uses refuses nothing, however deep', () => assert.deepEqual(refusedFile('topics/3c4d5e6f7a8b.json', `{"name":"A","slug":"a","x":${list(20_000)}}`), []));
});

// A fault of Konzilo's own, which a test makes by a reader, or a reader of originals, that breaks at some files.
describe('a file whose reading breaks', () => {
  const declared = { ...site, menus: { main: { label: 'Main menu' } } };
  const breaking = (sign) => ({
    reader: { ...reader, tree: (text) => { if (text.includes(sign)) throw new TypeError(`broke at ${sign}`); return reader.tree(text); } },
    images: (path) => { if (path.includes('broken')) throw new RangeError(`broke at ${path}`); return namedImages()(path); },
  });
  const broken = (files, options = {}) => {
    const result = run({ [OTHER]: other, ...files }, declared, { ...breaking('breaks'), ...options });
    assert.ok(written(result)['pages/another-page.md'], 'the other page goes out');
    return { refusals: result.refusals.map(({ file, name }) => [file, name]), broken: result.broken.map(({ file, error }) => [file, error.message]), result };
  };

  test('is refused alone, and the run says which it was and why', () => {
    const { refusals, broken: told } = broken({ [HEAVY]: pageSource('This breaks.') });
    assert.deepEqual(refusals, [[HEAVY, 'refusal.source-broke']]);
    assert.deepEqual(told, [[HEAVY, 'broke at breaks']]);
  });

  test('keeps the page the site last published of it', () => {
    const first = run({ [OTHER]: other, [HEAVY]: pageSource('Words.') }, declared);
    const { result } = broken({ [HEAVY]: pageSource('This breaks.') }, { ledger: first.ledger });
    assert.deepEqual(result.keep, ['pages/hello-world.md']);
  });

  test('is refused with every other that breaks, in one run more than none of them takes', () => {
    let reads = 0;
    const files = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`pages/${String(at).padStart(12, 'a')}.md`, sourcePost({ title: `P ${at}`, slug: `p-${at}`, status: 'published' }, 'This breaks.')]));
    const { refusals } = broken(files, { reader: { ...reader, tree: (text) => { reads += 1; return breaking('breaks').reader.tree(text); } } });
    assert.equal(refusals.length, 40);
    assert.ok(reads < 50, `${reads} readings`);
  });

  test('is a coming version, whose post goes out as it was', () => {
    const { refusals, result } = broken({ [HEAVY]: pageSource('Words.'), 'pages-coming/3c4d5e6f7a8b.md': sourcePost({ versionOf: '1a2b3c4d5e6f', title: 'New', slug: 'hello-world', status: 'published' }, 'This breaks.') });
    assert.deepEqual(refusals, [['pages-coming/3c4d5e6f7a8b.md', 'refusal.source-broke']]);
    assert.match(written(result)['pages/hello-world.md'], /Words\./);
  });

  test('is the settings, which stay as they were', () => {
    const { refusals, broken: told } = broken({ 'settings.json': { icon: { src: '/media/broken.png' } } });
    assert.deepEqual(refusals, [['settings.json', 'refusal.source-broke']]);
    assert.deepEqual(told, [['settings.json', 'broke at media/broken.png']]);
  });

  test('stops the run where the fault is about no file', () => {
    assert.throws(() => run({ [OTHER]: other }, declared, { changes: { get [OTHER]() { throw new TypeError('no file'); } } }), /no file/);
  });
});
