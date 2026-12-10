// The site's redirect rules as CSV on the *Redirects* page (ADR 0036): a file read in the
// browser, by its columns `from`, `to` and `status` in any order, UTF-8 with or without a BOM, by
// commas or semicolons, at most 50,000 rows; a preview of what each row would do before anything
// changes, *Replace* for a row whose source has another rule, and one commit; and an export of the
// site's rules that imports back unchanged.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { saveChange } from '../src/cms/redirects/client.js';
import { csvOf, importOf, MOST_ROWS, readCsv } from '../src/cms/redirects/csv.js';
import { pause, rulesForgejo, SOURCE } from './lib/rules-forgejo.js';

const bytes = (text) => new TextEncoder().encode(text);

const HARBOUR = { id: 'aaaaaaaaaaaa', type: 'article', collection: 'articles', title: 'The harbour', status: 'published', published: true, address: '/the-harbour/', others: [{ address: '/campaign/', answer: 302 }], old: ['/harbour/'] };
const LIGHTHOUSE = { id: 'bbbbbbbbbbbb', type: 'article', collection: 'articles', title: 'The lighthouse', status: 'draft', published: false, address: null, others: [], old: [] };
const FERRY = { id: 'cccccccccccc', type: 'article', collection: 'articles', title: 'The ferry', status: 'published', published: true, address: '/ferry/', others: [], old: [] };
const PORTS = { id: 'tttttttttttt', taxonomy: 'topics', collection: 'topics', title: 'Ports', published: true, address: '/topics/ports/', old: [] };
const HELD = { posts: [HARBOUR, LIGHTHOUSE, FERRY], terms: [PORTS] };
const RULES = [
  { from: '/same/', to: '/x/', status: 301 },
  { from: '/other/', status: 410 },
  { from: '/to-ferry/', post: 'cccccccccccc', status: 308 },
  { pattern: '^/p/(.*)$', to: '/$1', status: 301 },
];
const row = (n, from, to = '', status = '') => ({ row: n, from, to, status });

describe('a CSV file read', () => {
  test('gives each row by its columns, named on the first line in any order, a status left out as empty', () => {
    assert.deepEqual(readCsv(bytes('to,from,status\r\n/new/,/old/,302\r\n,/gone/,410\r\n')), {
      rows: [{ row: 2, from: '/old/', to: '/new/', status: '302' }, { row: 3, from: '/gone/', to: '', status: '410' }],
    });
    assert.deepEqual(readCsv(bytes('from,to\n/old/,/new/\n')), { rows: [{ row: 2, from: '/old/', to: '/new/', status: '' }] });
  });

  test('takes semicolons where the first line uses them, and commas then stay in their cells', () => {
    assert.deepEqual(readCsv(bytes('From; To; Status\n/a,b/;/c,d/;301\n')).rows, [{ row: 2, from: '/a,b/', to: '/c,d/', status: '301' }]);
  });

  test('reads UTF-8 with a byte-order mark as without one', () => {
    const text = 'from,to,status\n/öl/,/ale/,301\n';
    const marked = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(text)]);
    assert.deepEqual(readCsv(marked), readCsv(bytes(text)));
    assert.equal(readCsv(marked).rows[0].from, '/öl/');
  });

  test('reads a cell in quotes, its quotes doubled and its line breaks kept, numbering rows as a spreadsheet does, blank lines left out', () => {
    assert.deepEqual(readCsv(bytes('from,to,status\r\n"/a/","https://example.com/?q=""x"",y",301\r\n\r\n/b/,/c/,301,,\r\n/d/,/e/,301,note')).rows, [
      { row: 2, from: '/a/', to: 'https://example.com/?q="x",y', status: '301' },
      { row: 4, from: '/b/', to: '/c/', status: '301' },
      { row: 5, from: '/d/', to: '/e/', status: '301', extra: true },
    ]);
  });

  test('refuses a file it cannot read, saying why', () => {
    const refusal = (given) => readCsv(typeof given === 'string' ? bytes(given) : given).refusal;
    assert.deepEqual(refusal(new Uint8Array([0x66, 0x72, 0x6f, 0x6d, 0x0a, 0xe5, 0x0a])), { name: 'redirects.csvEncoding', values: {} });
    assert.deepEqual(refusal(''), { name: 'redirects.csvEmpty', values: {} });
    assert.deepEqual(refusal('\n \n'), { name: 'redirects.csvEmpty', values: {} });
    assert.deepEqual(refusal('from,to,stauts\n'), { name: 'redirects.csvColumn', values: { column: 'stauts' } });
    assert.deepEqual(refusal('from,to,From\n'), { name: 'redirects.csvColumnTwice', values: { column: 'from' } });
    assert.deepEqual(refusal('to,status\n/a/,301\n'), { name: 'redirects.csvNoFrom', values: {} });
    assert.deepEqual(refusal('from,to\n"/a/,/b/\n'), { name: 'redirects.csvQuote', values: {} });
  });

  test('takes 50,000 rows, and refuses 50,001', () => {
    const file = (count) => bytes(`from,status\n${Array.from({ length: count }, (_, n) => `/old-${n}/,410\n`).join('')}`);
    assert.equal(MOST_ROWS, 50_000);
    assert.equal(readCsv(file(50_000)).rows.length, 50_000);
    assert.deepEqual(readCsv(file(50_001)), { refusal: { name: 'redirects.csvTooMany', values: { most: 50_000 } } });
  });
});

describe('an import\'s preview', () => {
  const ROWS = [
    row(2, '/new/', 'https://example.com/', '301'),
    row(3, '/same/', '/x/'),
    row(4, '/other/', '/y/', '302'),
    row(5, '/to-ferry/', '/ferry/', '308'),
    row(6, '^/p/(.*)$', '/$1', '301'),
    row(7, 'no-slash', '', '410'),
    row(8, '/the-harbour', '', '410'),
    row(9, '/new', '', '410'),
    row(10, '/loop/', '/loop-back/'),
    row(11, '/loop-back/', '/loop/'),
    { ...row(12, '/noted/', '', '410'), extra: true },
  ];
  const verdicts = (plan) => plan.rows.map(({ row: n, verdict, reason }) => [n, verdict, reason?.name ?? null]);

  test('tells each row added, unchanged, replacing a rule or refused, with the reason, a row whose source has another rule refused unless Replace is ticked', () => {
    const expected = (other) => [
      [2, 'added', null],
      [3, 'unchanged', null],
      [4, ...other],
      [5, 'unchanged', null],
      [6, 'unchanged', null],
      [7, 'refused', 'refusal.rule-source'],
      [8, 'refused', 'refusal.other-held'],
      [9, 'refused', 'redirects.csvTwice'],
      [10, 'refused', 'refusal.rule-loop'],
      [11, 'refused', 'refusal.rule-loop'],
      [12, 'refused', 'redirects.csvExtra'],
    ];
    assert.deepEqual(verdicts(importOf(ROWS, { rules: RULES, ...HELD }, { replace: false })), expected(['refused', 'redirects.csvTaken']));
    assert.deepEqual(verdicts(importOf(ROWS, { rules: RULES, ...HELD }, { replace: true })), expected(['replaces', null]));
    assert.deepEqual(importOf(ROWS, { rules: RULES, ...HELD }, { replace: false }).rows[7].reason, { name: 'redirects.csvTwice', values: { source: '/new', row: 2 } });
  });

  test('gives the rules as the import leaves them: a rule replaced where it stands, an exact rule added after the last exact rule, a pattern last', () => {
    const { rules } = importOf([row(2, '^/q/$', '', '410'), row(3, '/new/', '', '410'), row(4, '/other/', '/y/', '302')], { rules: RULES, ...HELD }, { replace: true });
    assert.deepEqual(rules, [RULES[0], { from: '/other/', to: '/y/', status: 302 }, RULES[2], { from: '/new/', status: 410 }, RULES[3], { pattern: '^/q/$', status: 410 }]);
  });

  test('keeps a target that is a published post\'s current address as that post, a term\'s page\'s as that term, and an ID of either as it', () => {
    const { rules } = importOf([row(2, '/a/', '/ferry'), row(3, '/b/', '/topics/ports/'), row(4, '/c/', 'bbbbbbbbbbbb'), row(5, '/d/', 'tttttttttttt', '307'), row(6, '/e/', '/ferry/#times')], { rules: [], ...HELD }, { replace: false });
    assert.deepEqual(rules, [
      { from: '/a/', post: 'cccccccccccc', status: 301 },
      { from: '/b/', term: 'tttttttttttt', status: 301 },
      { from: '/c/', post: 'bbbbbbbbbbbb', status: 301 },
      { from: '/d/', term: 'tttttttttttt', status: 307 },
      { from: '/e/', to: '/ferry/#times', status: 301 },
    ]);
  });

  test('leaves the rules as they are where nothing is added or replaced', () => {
    const plan = importOf([row(2, '/same/', '/x/', '301'), row(3, 'bad', '', '410')], { rules: RULES, ...HELD }, { replace: true });
    assert.equal(plan.rules, null);
  });
});

describe('an export', () => {
  const FILE = [
    ...RULES,
    { from: '/to-lighthouse/', post: 'bbbbbbbbbbbb', status: 302 },
    { from: '/to-ports/', term: 'tttttttttttt', status: 301 },
    { from: '/a;b,c/', to: 'https://example.com/?x=y;z', status: 307 },
    { pattern: '^/news/(\\d{1,4})$', to: '/archive/$1/', status: 308 },
  ];

  test('writes every rule of the site\'s in the columns from, to and status, a post or a term by its current address, else by its ID, in UTF-8 with a byte-order mark', () => {
    assert.equal(csvOf(FILE, HELD, 'comma'), [
      '﻿from,to,status',
      '/same/,/x/,301',
      '/other/,,410',
      '/to-ferry/,/ferry/,308',
      '^/p/(.*)$,/$1,301',
      '/to-lighthouse/,bbbbbbbbbbbb,302',
      '/to-ports/,/topics/ports/,301',
      '"/a;b,c/","https://example.com/?x=y;z",307',
      '"^/news/(\\d{1,4})$",/archive/$1/,308',
      '',
    ].join('\r\n'));
    assert.match(csvOf(FILE, HELD, 'semicolon'), /^﻿from;to;status\r\n\/same\/;\/x\/;301\r\n/);
  });

  test('imports back unchanged, by either separator, and into a site without rules as the same rules', () => {
    for (const separator of ['comma', 'semicolon']) {
      const { rows } = readCsv(bytes(csvOf(FILE, HELD, separator)));
      const plan = importOf(rows, { rules: FILE, ...HELD }, { replace: false });
      assert.deepEqual(plan.rows.map(({ verdict }) => verdict), FILE.map(() => 'unchanged'), separator);
      assert.equal(plan.rules, null);
      assert.deepEqual(importOf(rows, { rules: [], ...HELD }, { replace: false }).rules, [...FILE.slice(0, 3), ...FILE.slice(4, 7), FILE[3], FILE[7]], separator);
    }
  });

  test('writes a cell that would start a formula after an apostrophe, which no rule the site can answer with begins with', () => {
    assert.match(csvOf([{ from: '=HYPERLINK("x")', status: 410 }], HELD, 'comma'), /\r\n"'=HYPERLINK\(""x""\)",,410\r\n$/);
  });

  test('imports a cell written after an apostrophe back as it was, so that a draft whose ID begins with a hyphen keeps its rule', () => {
    const draft = { ...LIGHTHOUSE, id: '-dddddddddd' };
    const held = { posts: [...HELD.posts, draft], terms: HELD.terms };
    const file = [{ from: '/to-draft/', post: '-dddddddddd', status: 302 }];
    const written = csvOf(file, held, 'comma');
    assert.match(written, /\r\n\/to-draft\/,'-dddddddddd,302\r\n$/);
    const { rows } = readCsv(bytes(written));
    assert.deepEqual(rows, [row(2, '/to-draft/', '-dddddddddd', '302')]);
    assert.deepEqual(importOf(rows, { rules: [], ...held }, { replace: false }).rules, file);
    assert.equal(readCsv(bytes('from,to,status\r\n/a/,\'/b/,301\r\n')).rows[0].to, '\'/b/');
  });
});

describe('an import saved', () => {
  const ROWS = [row(2, '/new/', '/ferry/'), row(3, '/other/', '', '404'), row(4, '/same/', '/x/')];
  const fileOf = (rules) => JSON.stringify({ rules });
  const imported = (rules, replace) => ({ rows: ROWS, replace, verdicts: importOf(ROWS, { rules, ...HELD }, { replace }).rows.map(({ verdict }) => verdict) });

  test('is one commit of the rules as the preview showed them, made again from the file as it then is', async () => {
    const theirs = { from: '/theirs/', status: 410 };
    const source = rulesForgejo({ text: fileOf(RULES), answers: [409], between: (file) => ({ text: fileOf([theirs, ...JSON.parse(file.text).rules]) }) });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held: HELD, change: { imported: imported(RULES, true) } }), { saved: true });
    assert.equal(source.commits.length, 1);
    assert.match(source.commits[0].message, /1 added, 1 replaced/);
    assert.deepEqual(JSON.parse(source.file().text).rules, [theirs, RULES[0], { from: '/other/', status: 404 }, RULES[2], { from: '/new/', post: 'cccccccccccc', status: 301 }, RULES[3]]);
  });

  test('is refused where another commit meanwhile changed what a row would do, so that the Admin looks again', async () => {
    const source = rulesForgejo({ text: fileOf(RULES), answers: [409], between: (file) => ({ text: fileOf([{ from: '/new/', status: 410 }, ...JSON.parse(file.text).rules]) }) });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held: HELD, change: { imported: imported(RULES, true) } }), { refusal: { name: 'redirects.importChanged', values: {} } });
    assert.equal(source.commits.length, 0);
  });
});

describe('an import at the admin path', () => {
  test('refuses the row, with the intake\'s reason', () => {
    const plan = importOf([row(2, '/admin/', '/x/', '302'), row(3, '/admin/old/', '/x/', '302')], { rules: [], ...HELD, adminPaths: ['/admin'] }, { replace: false });
    assert.deepEqual(plan.rows.map(({ verdict, reason }) => [verdict, reason?.name ?? null]), [['refused', 'refusal.rule-admin'], ['added', null]]);
  });
});
