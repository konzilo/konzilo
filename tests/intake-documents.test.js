// A document: an entry of the document library and its original in the source's LFS, published
// into the content folder as `documents/<slug>.pdf` beside its facts, `documents/<slug>.json`,
// while a published post names it, through a field of kind `document`. The intake learns a
// document's size and hash from its LFS pointer, through the seam, and asks for its bytes only for
// a document a published post names.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';
import { CATALOGUES } from '../src/catalogues.js';
import { reasonIn } from '../src/refusals.js';
import { NOW, run, sourcePost, written } from './lib/intake.js';

const site = Object.freeze({
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    report: {
      label: 'Report',
      plural: 'Reports',
      collection: 'reports',
      address: '/reports/{slug}/',
      elements: ['paragraph'],
      fields: {
        date: {},
        file: { label: 'File', type: 'document', control: 'document', most: 1 },
        annexes: { label: 'Annexes', type: 'document', control: 'document', most: 2 },
      },
    },
  },
});

// The same site in two languages.
const several = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'] };

const pdf = (text) => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

const ANNUAL = 'd0c000000001';
const ANNEX = 'd0c000000002';
const ORIGINAL = 'documents/annual-report-2026-0123456789.pdf';
const ANNEX_ORIGINAL = 'documents/annex-abcdef0123.pdf';
const COVER = '/media/annual-report-2026-cover-a1b2c3d4e5.webp';

const entry = (more = {}) => ({ title: 'Annual report 2026', slug: 'annual-report-2026', file: `/${ORIGINAL}`, pages: 48, cover: { src: COVER, alt: '' }, ...more });
const annex = (more = {}) => ({ title: 'Annex', slug: 'annex', file: `/${ANNEX_ORIGINAL}`, pages: 3, cover: { src: COVER, alt: 'The annex' }, ...more });

// The seam the command fills from the checkout: what an original is, by its path, as its pointer
// says, with what reads its first bytes and its whole, each counted.
function seam(originals = { [ORIGINAL]: pdf('the annual report'), [ANNEX_ORIGINAL]: pdf('an annex') }, { size = null } = {}) {
  const asked = { head: [], contents: [] };
  const documents = (path) => {
    const bytes = originals[path];
    if (bytes === undefined) return null;
    return {
      hash: sha(bytes),
      size: size ?? bytes.length,
      head: () => {
        asked.head.push(path);
        return bytes.subarray(0, 1024);
      },
      contents: () => {
        asked.contents.push(path);
        return bytes;
      },
    };
  };
  return { documents, asked };
}

const report = (fields = {}) => sourcePost({ title: 'The annual report', slug: 'annual', status: 'published', date: '2026-10-01T08:00:00Z', ...fields });
const THE_POST = 'reports/aaaaaaaaaaaa.md';
const OTHER_POST = 'reports/bbbbbbbbbbbb.md';
const library = (entries = { [ANNUAL]: entry(), [ANNEX]: annex() }) => Object.fromEntries(Object.entries(entries).map(([id, value]) => [`document-library/${id}.json`, value]));

const build = (files, { documents = seam().documents, ...options } = {}) => run({ ...library(), ...files }, site, { documents, ...options });
const contentsOf = (result, path) => {
  const found = result.files.find((file) => file.path === path);
  return typeof found?.contents === 'function' ? found.contents() : found?.contents;
};
const frontmatter = (text) => Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
const words = (key) => new RegExp(`^${CATALOGUES.en[`refusal.${key}`].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '[\\s\\S]*')}$`);

// The same site with a data source that writes reports, and so attaches documents to them.
const withSource = {
  ...site,
  sources: { exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['report'], every: 15, staleAfter: 60 } },
};
const ENTRY = `document-library/${ANNUAL}.json`;
const pushed = (login, ...paths) => Object.fromEntries(paths.map((path) => [path, { by: login, admin: false, reviewer: false, feedReader: false }]));
const sourced = (more = {}) => report({ file: ANNUAL, source: { name: 'exchange', item: 'report-1', version: 'v1' }, ...more });

// A history of builds on `given`, each from the ledger the last left: each step the files beside
// the post, its changes, and the originals in the source's LFS.
function history(given, ...steps) {
  let ledger = null;
  return steps.map(([files, changes, originals, pushes]) => {
    const present = Object.fromEntries(Object.entries({ ...library({ [ANNUAL]: entry() }), ...files }).filter(([, contents]) => contents !== undefined));
    const result = run(present, given, { ledger, changes, documents: seam(originals).documents, ...(pushes ? { pushes } : {}) });
    ledger = result.ledger;
    return result;
  });
}

// What is known of the pushes of `logins`, who pushed each commit, and of the commits `waiting`,
// whose pusher Forgejo has not named yet.
const known = (logins, ...waiting) => ({ by: (commit) => logins[commit], waits: (commit) => waiting.includes(commit) });
const unnamed = (commit, ...paths) => Object.fromEntries(paths.map((path) => [path, { by: null, admin: false, reviewer: false, feedReader: false, commit }]));

describe('a document a data source\'s account changed', () => {
  test('is the site\'s where the account added it, and the ledger remembers it as the source\'s', () => {
    const [result] = history(withSource, [{ [THE_POST]: sourced() }, pushed('source-exchange', THE_POST, ENTRY, ORIGINAL)]);
    assert.deepEqual(result.refusals, []);
    assert.ok(contentsOf(result, 'documents/annual-report-2026.pdf'));
    assert.equal(result.ledger.entries[ANNUAL].fromSource, 'exchange');
  });

  test('is the site\'s where the account changed an entry and an original its source wrote', () => {
    const [, result] = history(
      withSource,
      [{ [THE_POST]: sourced() }, pushed('source-exchange', THE_POST, ENTRY, ORIGINAL)],
      [{ [THE_POST]: sourced(), ...library({ [ANNUAL]: entry({ title: 'Annual report 2026, corrected' }) }) }, pushed('source-exchange', THE_POST, ENTRY, ORIGINAL), { [ORIGINAL]: pdf('the corrected report') }],
    );
    assert.deepEqual(result.refusals, []);
    assert.ok(contentsOf(result, 'documents/annual-report-2026.pdf').equals(pdf('the corrected report')));
  });

  test('is none the site takes where the account changed an entry an Editor wrote, naming the account and the entry', () => {
    const [, result] = history(
      withSource,
      [{ [THE_POST]: report({ file: ANNUAL }) }, pushed('ebba', THE_POST, ENTRY, ORIGINAL)],
      [{ [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ title: 'Taken over' }) }) }, pushed('source-exchange', ENTRY)],
    );
    const found = result.refusals.find((one) => one.name === 'refusal.source-account');
    assert.deepEqual(found?.values, { by: 'source-exchange', file: ENTRY });
    assert.ok(result.keep.includes('reports/annual.md'));
    assert.equal(result.ledger.entries[ANNUAL].fromSource, undefined);
  });

  test('is none the site takes where the account changed an original whose entry an Editor wrote', () => {
    const [, result] = history(
      withSource,
      [{ [THE_POST]: report({ file: ANNUAL }) }, pushed('ebba', THE_POST, ENTRY, ORIGINAL)],
      [{ [THE_POST]: report({ file: ANNUAL }) }, pushed('source-exchange', ORIGINAL), { [ORIGINAL]: pdf('replaced') }],
    );
    const found = result.refusals.find((one) => one.name === 'refusal.source-account');
    assert.deepEqual(found?.values, { by: 'source-exchange', file: ORIGINAL });
    assert.equal(contentsOf(result, 'documents/annual-report-2026.pdf'), undefined);
  });

  test('stays where the account deleted an entry an Editor wrote, naming the account', () => {
    const [, result] = history(
      withSource,
      [{ [THE_POST]: report({ file: ANNUAL }) }, pushed('ebba', THE_POST, ENTRY, ORIGINAL)],
      [{ [THE_POST]: report({ file: ANNUAL }), [ENTRY]: undefined }, pushed('source-exchange', ENTRY)],
    );
    const found = result.refusals.find((one) => one.name === 'refusal.source-account');
    assert.deepEqual(found?.values, { by: 'source-exchange', file: ENTRY });
    assert.ok(result.ledger.entries[ANNUAL], 'the ledger still knows the entry as the Editor\'s');
  });

  // ADR 0008: Forgejo may name who pushed a change after a build has read it.
  test('is still an Editor\'s where a build read the account\'s change to it, or its deletion, before anyone was named for it', () => {
    const editors = [{ [THE_POST]: report({ file: ANNUAL }) }, pushed('ebba', THE_POST, ENTRY, ORIGINAL)];
    for (const change of [library({ [ANNUAL]: entry({ title: 'Taken over' }) }), { [ENTRY]: undefined }]) {
      const files = { [THE_POST]: report({ file: ANNUAL }), ...change };
      const [first, , named] = history(withSource, editors, [files, unnamed('p2', ENTRY)], [files, pushed('source-exchange', ENTRY), undefined, known({ p2: 'source-exchange' })]);
      assert.deepEqual(named.refusals.find((one) => one.name === 'refusal.source-account')?.values, { by: 'source-exchange', file: ENTRY });
      assert.deepEqual(named.ledger.entries[ANNUAL], first.ledger.entries[ANNUAL]);
    }
  });

  test('is not the source\'s to change or to delete where a build took it before anyone was named for it, until the source is named', () => {
    const editors = [{ [THE_POST]: report({ file: ANNUAL }) }, { ...pushed('ebba', THE_POST), ...unnamed('p1', ENTRY, ORIGINAL) }];
    for (const change of [library({ [ANNUAL]: entry({ title: 'Taken over' }) }), { [ENTRY]: undefined }]) {
      const files = { [THE_POST]: report({ file: ANNUAL }), ...change };
      const changes = pushed('source-exchange', ENTRY);
      const [first, meanwhile, named] = history(withSource, editors, [files, changes], [files, changes, undefined, known({ p1: 'ebba' })]);
      assert.deepEqual(first.refusals, [], 'the Editor\'s own document goes live at once');
      assert.deepEqual(meanwhile.refusals.map(({ name, values }) => ({ name, values })), [{ name: 'refusal.source-document-unconfirmed', values: { by: 'source-exchange', file: ENTRY, entry: ENTRY } }]);
      assert.match(meanwhile.refusals[0].message, /an Admin can delete document-library\/[^ ]+\.json and the post’s source file in the site’s Forgejo, and the data source writes both again$/);
      assert.deepEqual(meanwhile.ledger.entries, first.ledger.entries, 'whose it is stays unknown');
      assert.deepEqual(named.refusals.map(({ name, values }) => ({ name, values })), [{ name: 'refusal.source-account', values: { by: 'source-exchange', file: ENTRY } }]);
      assert.equal(named.ledger.entries[ANNUAL].fromSource, undefined);
      for (const result of [meanwhile, named]) assert.ok(result.keep.includes('reports/annual.md'));
    }
  });

  test('is whose the first named push says where more than one push of it was named late', () => {
    const files = (title) => ({ [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ title }) }) });
    const late = (commit) => ({ ...pushed('ebba', THE_POST, ORIGINAL), ...unnamed(commit, ENTRY) });
    const steps = [[files('An Editor\'s'), late('p1')], [files('Taken over'), late('p2')]];
    const result = history(withSource, ...steps, [files('Taken over'), pushed('source-exchange', ENTRY), undefined, known({ p1: 'ebba', p2: 'source-exchange' })]).at(-1);
    assert.equal(result.refusals[0]?.name, 'refusal.source-account');
    assert.equal(result.ledger.entries[ANNUAL].fromSource, undefined);
  });

  test('is no longer the source\'s where someone no one is named for changed what the source wrote, until the source is named', () => {
    const wrote = [{ [THE_POST]: sourced() }, pushed('source-exchange', THE_POST, ENTRY, ORIGINAL)];
    const edited = { [THE_POST]: sourced(), ...library({ [ANNUAL]: entry({ title: 'Edited' }) }) };
    const again = { [THE_POST]: sourced(), ...library({ [ANNUAL]: entry({ title: 'Written again' }) }) };
    const steps = [wrote, [edited, { ...pushed('source-exchange', THE_POST, ORIGINAL), ...unnamed('p2', ENTRY) }]];
    const changes = pushed('source-exchange', THE_POST, ENTRY, ORIGINAL);
    assert.equal(history(withSource, ...steps, [again, changes]).at(-1).refusals[0]?.name, 'refusal.source-document-unconfirmed');
    assert.equal(history(withSource, ...steps, [again, changes, undefined, known({ p2: 'ebba' })]).at(-1).refusals[0]?.name, 'refusal.source-account');
    const own = history(withSource, ...steps, [again, changes, undefined, known({ p2: 'source-exchange' })]).at(-1);
    assert.deepEqual([own.refusals, own.ledger.entries[ANNUAL].fromSource], [[], 'exchange']);
  });

  test('waits with each post that names it where the source corrects what it wrote before Forgejo has named its first push', () => {
    const wrote = [{ [THE_POST]: sourced() }, unnamed('p1', THE_POST, ENTRY, ORIGINAL)];
    const corrected = { [THE_POST]: sourced(), ...library({ [ANNUAL]: entry({ title: 'Corrected' }) }) };
    const changes = pushed('source-exchange', THE_POST, ENTRY, ORIGINAL);
    const [, waiting, named] = history(withSource, wrote, [corrected, changes, undefined, known({}, 'p1')], [corrected, changes, undefined, known({ p1: 'source-exchange' })]);
    assert.deepEqual(waiting.refusals, []);
    assert.deepEqual(waiting.unconfirmed, [{ file: THE_POST, commit: 'p1', post: true, from: { document: true } }]);
    assert.equal(waiting.posts.find(({ file }) => file === THE_POST).state, 'unconfirmed');
    assert.deepEqual(named.refusals, []);
    assert.deepEqual(named.ledger.entries[ANNUAL].fromSource, 'exchange');
    assert.match(String(contentsOf(named, 'documents/annual-report-2026.json')), /Corrected/);
  });

  test('is none the site takes where the account of a source taken out added it', () => {
    const [result] = history(site, [{ [THE_POST]: report({ file: ANNUAL }) }, { ...pushed('ebba', THE_POST), ...pushed('source-exchange', ENTRY, ORIGINAL) }]);
    const found = result.refusals.find((one) => one.name === 'refusal.source-account');
    assert.deepEqual(found?.values, { by: 'source-exchange', file: ENTRY });
  });
});

describe('a document a published post names', () => {
  test('is published as its original\'s bytes at its slug, beside its facts, and the field holds its address', () => {
    const result = build({ [THE_POST]: report({ file: ANNUAL }) });
    assert.deepEqual(result.refusals, []);
    assert.ok(contentsOf(result, 'documents/annual-report-2026.pdf').equals(pdf('the annual report')));
    const original = pdf('the annual report');
    assert.equal(contentsOf(result, 'documents/annual-report-2026.json'), `${JSON.stringify({
      title: 'Annual report 2026',
      type: 'pdf',
      size: original.length,
      pages: 48,
      hash: sha(original),
      cover: { src: '../media/annual-report-2026-cover-a1b2c3d4e5.webp', alt: '' },
    }, null, 2)}\n`);
    assert.equal(frontmatter(written(result)['reports/annual.md']).file, '"/documents/annual-report-2026.pdf"');
    assert.ok(written(result)['media/annual-report-2026-cover-a1b2c3d4e5.webp'], 'its cover\'s master');
  });

  test('of a field of several is one of a list, in the order the post gives them', () => {
    const result = build({ [THE_POST]: report({ annexes: [ANNEX, ANNUAL] }) });
    assert.deepEqual(result.refusals, []);
    assert.equal(frontmatter(written(result)['reports/annual.md']).annexes, '["/documents/annex.pdf","/documents/annual-report-2026.pdf"]');
    assert.ok(written(result)['documents/annex.json']);
    assert.ok(written(result)['documents/annual-report-2026.json']);
  });

  test('named by two posts is one document', () => {
    const result = build({ [THE_POST]: report({ file: ANNUAL }), [OTHER_POST]: report({ slug: 'other', annexes: [ANNUAL] }) });
    assert.deepEqual(result.refusals, []);
    assert.equal(result.files.filter((file) => file.path === 'documents/annual-report-2026.pdf').length, 1);
  });

  test('takes its size and hash from the pointer, and its bytes only when they are written', () => {
    const { documents, asked } = seam(undefined, { size: 4242 });
    const result = build({ [THE_POST]: report({ file: ANNUAL }) }, { documents });
    assert.equal(JSON.parse(contentsOf(result, 'documents/annual-report-2026.json')).size, 4242);
    assert.ok(asked.head.every((path) => path === ORIGINAL));
    const before = asked.contents.length;
    contentsOf(result, 'documents/annual-report-2026.pdf');
    assert.equal(before, 0, 'no bytes read before the file is written');
  });

  test('without a field value of its own leaves the field out, and is no document of the post\'s', () => {
    const result = build({ [THE_POST]: report({}) });
    assert.equal(frontmatter(written(result)['reports/annual.md']).file, undefined);
    assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false);
  });

  test('without a cover has none in its facts', () => {
    const result = build({ [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ cover: undefined }) }) });
    assert.deepEqual(result.refusals, []);
    assert.equal(JSON.parse(contentsOf(result, 'documents/annual-report-2026.json')).cover, null);
  });

  test('on a site in several languages has its title in each, and one file for every language', () => {
    const files = {
      ...library({ [ANNUAL]: entry({ title: { en_GB: 'Annual report 2026', sv_SE: 'Årsredovisning 2026' }, file: { en_GB: `/${ORIGINAL}`, sv_SE: `/${ORIGINAL}` } }) }),
      'reports/en-GB/aaaaaaaaaaaa.md': report({ file: ANNUAL }),
    };
    const result = run(files, several, { documents: seam().documents });
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(JSON.parse(contentsOf(result, 'documents/annual-report-2026.json')).title, { en_GB: 'Annual report 2026', sv_SE: 'Årsredovisning 2026' });
  });
});

describe('a document no published post names', () => {
  test('a draft and a scheduled post publish nothing of it, nor read its bytes', () => {
    const { documents, asked } = seam();
    const result = build({
      [THE_POST]: report({ status: 'draft', file: ANNUAL }),
      [OTHER_POST]: report({ slug: 'later', status: 'scheduled', date: '2026-12-01T08:00:00Z', file: ANNEX }),
    }, { documents });
    assert.deepEqual(result.refusals, []);
    assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false);
    assert.deepEqual(asked, { head: [], contents: [] });
  });

  test('nor does a library with no post naming it', () => {
    const result = build({});
    assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false);
  });

  test('stays while the post that last named it is refused, with its cover', () => {
    const first = build({ [THE_POST]: report({ file: ANNUAL }) });
    const ledger = JSON.parse(written(first)['.post-ids.json']);
    assert.deepEqual(ledger.posts.aaaaaaaaaaaa.names.documents, ['annual-report-2026.pdf']);
    const refused = build({ [THE_POST]: report({ file: ANNUAL, title: '' }) }, { ledger });
    assert.ok(refused.refusals.length > 0);
    assert.ok(refused.keep.includes('documents/annual-report-2026.pdf'));
    assert.ok(refused.keep.includes('documents/annual-report-2026.json'));
    assert.ok(refused.keep.includes('media/annual-report-2026-cover-a1b2c3d4e5.webp'));
    assert.equal(refused.ledger.documents[ANNUAL].address, '/documents/annual-report-2026.pdf');
  });
});

describe('the ledger\'s documents', () => {
  const history = (...steps) => {
    let ledger = null;
    return steps.map((files, index) => {
      const result = build(files, { ledger, now: new Date(NOW.valueOf() + index * 86400000) });
      ledger = JSON.parse(written(result)['.post-ids.json']);
      return ledger;
    });
  };

  test('are left out of a site that has published none', () => {
    const [ledger] = history({ [THE_POST]: report({}) });
    assert.equal(ledger.documents, undefined);
  });

  test('keep, by the entry\'s ID, the address a document is live at and every address it was', () => {
    const [first, second, third] = history(
      { [THE_POST]: report({ file: ANNUAL }) },
      { [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ slug: 'annual-report' }) }) },
      { [THE_POST]: report({}), ...library({ [ANNUAL]: entry({ slug: 'annual-report' }) }) },
    );
    assert.deepEqual(first.documents, { [ANNUAL]: { address: '/documents/annual-report-2026.pdf', addresses: ['/documents/annual-report-2026.pdf'] } });
    assert.deepEqual(second.documents[ANNUAL], { address: '/documents/annual-report.pdf', addresses: ['/documents/annual-report-2026.pdf', '/documents/annual-report.pdf'] });
    assert.deepEqual(third.documents[ANNUAL], { address: null, addresses: ['/documents/annual-report-2026.pdf', '/documents/annual-report.pdf'] }, 'named by nothing, it is live nowhere and remembers where it was');
  });

  test('give an address up to the document that goes live at it', () => {
    const [, , third] = history(
      { [THE_POST]: report({ file: ANNUAL }) },
      { [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ slug: 'annual-report' }), [ANNEX]: annex() }) },
      { [THE_POST]: report({ file: ANNUAL, annexes: [ANNEX] }), ...library({ [ANNUAL]: entry({ slug: 'annual-report' }), [ANNEX]: annex({ slug: 'annual-report-2026' }) }) },
    );
    assert.deepEqual(third.documents[ANNUAL].addresses, ['/documents/annual-report.pdf']);
    assert.equal(third.documents[ANNEX].address, '/documents/annual-report-2026.pdf');
  });
});

// ADR 0036: a document's old addresses come from the ledger's record of where it was live, into the
// content folder's redirects.json with the site's rules: a 301 from where it was to where it is, and
// a 410 at each address where it was while it is live nowhere, unless a rule of the site's answers
// there. An address never live has no rule, and answers 404.
describe('a document\'s old addresses', () => {
  const history = (...steps) => {
    let ledger = null;
    return steps.map((files, index) => {
      const result = build(files, { ledger, now: new Date(NOW.valueOf() + index * 86400000) });
      ledger = JSON.parse(written(result)['.post-ids.json']);
      return JSON.parse(written(result)['redirects.json']).rules;
    });
  };
  const renamed = library({ [ANNUAL]: entry({ slug: 'annual-report' }) });

  test('lead from each address it was live at to its new one', () => {
    const [first, second] = history({ [THE_POST]: report({ file: ANNUAL }) }, { [THE_POST]: report({ file: ANNUAL }), ...renamed });
    assert.deepEqual(first, []);
    assert.deepEqual(second, [{ from: '/documents/annual-report-2026.pdf', to: '/documents/annual-report.pdf', status: 301 }]);
  });

  test('answer 410 for good once nothing published names it, and nothing where it is live again', () => {
    const [, , gone, later, back] = history(
      { [THE_POST]: report({ file: ANNUAL }) },
      { [THE_POST]: report({ file: ANNUAL }), ...renamed },
      { [THE_POST]: report({}), ...renamed },
      { [THE_POST]: report({}), ...renamed },
      { [THE_POST]: report({ file: ANNUAL }) },
    );
    const goneRules = [{ from: '/documents/annual-report-2026.pdf', status: 410 }, { from: '/documents/annual-report.pdf', status: 410 }];
    assert.deepEqual(gone, goneRules);
    assert.deepEqual(later, goneRules);
    assert.deepEqual(back, [{ from: '/documents/annual-report.pdf', to: '/documents/annual-report-2026.pdf', status: 301 }]);
  });

  test('give way to a rule of the site\'s at the address', () => {
    const rules = { 'redirects.json': { rules: [{ from: '/documents/annual-report-2026.pdf', to: 'https://archive.example.com/annual-report-2026.pdf', status: 301 }] } };
    const [, gone] = history({ [THE_POST]: report({ file: ANNUAL }) }, { [THE_POST]: report({}), ...rules });
    assert.deepEqual(gone, [{ from: '/documents/annual-report-2026.pdf', to: 'https://archive.example.com/annual-report-2026.pdf', status: 301 }]);
    const pattern = { pattern: '^/documents/(.+)$', to: 'https://archive.example.com/$1', status: 301 };
    const [, led] = history({ [THE_POST]: report({ file: ANNUAL }) }, { [THE_POST]: report({}), 'redirects.json': { rules: [pattern] } });
    assert.deepEqual(led, [pattern]);
  });

  test('answer 410 once a purge took the document, while the post that names it is refused, naming its field', () => {
    const first = build({ [THE_POST]: report({ file: ANNUAL }) });
    // The ledger as a purge leaves it (ADR 0078): the document live nowhere, at the addresses it had.
    const ledger = JSON.parse(written(first)['.post-ids.json']);
    assert.equal(ledger.documents[ANNUAL].address, '/documents/annual-report-2026.pdf');
    ledger.documents[ANNUAL] = { ...ledger.documents[ANNUAL], address: null };
    const after = run({ ...library({ [ANNEX]: annex() }), [THE_POST]: report({ file: ANNUAL }) }, site, { documents: seam().documents, ledger, now: new Date(NOW.valueOf() + 86400000) });
    const refused = after.refusals.find((one) => one.name === 'refusal.document-gone');
    assert.equal(refused?.field?.name, 'file', JSON.stringify(after.refusals));
    assert.deepEqual(JSON.parse(written(after)['redirects.json']).rules, [{ from: '/documents/annual-report-2026.pdf', status: 410 }]);
    assert.equal(after.files.some((file) => file.path.startsWith('documents/')), false, 'nothing of it is published');
    assert.deepEqual(after.ledger.documents[ANNUAL], { address: null, addresses: ['/documents/annual-report-2026.pdf'] });
  });

  test('are none for a document a draft alone has named', () => {
    const [, after] = history({ [THE_POST]: report({ file: ANNUAL, status: 'draft' }) }, { [THE_POST]: report({ status: 'draft' }) });
    assert.deepEqual(after, []);
  });
});

describe('a refused document', () => {
  // By the words' key, what makes it: each names the post and the field.
  const cases = {
    'document-gone': () => build({ [THE_POST]: report({ file: 'd0c00000000f' }) }),
    'document-original': () => build({ [THE_POST]: report({ file: ANNUAL }) }, { documents: seam({}).documents }),
    'document-kind': () => build({ [THE_POST]: report({ file: ANNUAL }) }, { documents: seam({ [ORIGINAL]: Buffer.from('<html>not a pdf</html>') }).documents }),
    'document-large': () => build({ [THE_POST]: report({ file: ANNUAL }) }, { documents: seam(undefined, { size: 100_000_001 }).documents }),
    'document-files': () => run({ ...library({ [ANNUAL]: entry({ file: { en_GB: `/${ORIGINAL}`, sv_SE: `/${ANNEX_ORIGINAL}` } }) }), 'reports/en-GB/aaaaaaaaaaaa.md': report({ file: ANNUAL }) }, several, { documents: seam().documents }),
    'document-slug': () => build({ [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry(), [ANNEX]: annex({ slug: 'annual-report-2026' }) }) }),
    'document-entry': () => build({ [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ slug: 'Not A Slug' }) }) }),
    'documents-most': () => build({ [THE_POST]: report({ annexes: [ANNUAL, ANNEX, 'd0c000000003'] }) }),
  };

  for (const [key, make] of Object.entries(cases)) {
    test(`${key}: ${CATALOGUES.en[`refusal.${key}`]?.slice(0, 70)}`, () => {
      const result = make();
      const found = result.refusals.find((one) => one.name === `refusal.${key}`);
      assert.ok(found, JSON.stringify(result.refusals.map((one) => one.name)));
      assert.equal(found.post.id, 'aaaaaaaaaaaa');
      assert.ok(['file', 'annexes'].includes(found.field.name), JSON.stringify(found));
      assert.match(found.reason, words(key));
      assert.ok(reasonIn('sv', found));
      assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false, 'and nothing of it is published');
    });
  }

  test('an entry with a file in each language waits for a file per language, and one file for each is one', () => {
    const result = build({ [THE_POST]: report({ file: ANNUAL }), ...library({ [ANNUAL]: entry({ file: { en_GB: `/${ORIGINAL}` } }) }) });
    assert.deepEqual(result.refusals, []);
  });

  test('an entry or an original a Reviewer changed is none the site takes', () => {
    for (const path of ['document-library/d0c000000001.json', ORIGINAL]) {
      const result = build({ [THE_POST]: report({ file: ANNUAL }) }, { changes: { [path]: { by: 'rita', admin: false, reviewer: true } } });
      const found = result.refusals.find((one) => one.name === 'refusal.reviewer');
      assert.equal(found?.field.name, 'file', path);
      assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false);
    }
  });

  test('a required field with none is refused as any required field is', () => {
    const required = { ...site, types: { report: { ...site.types.report, fields: { file: { label: 'File', type: 'document', control: 'document', required: true } } } } };
    const result = run({ ...library(), [THE_POST]: report({}) }, required, { documents: seam().documents });
    const found = result.refusals.find((one) => one.name === 'refusal.field-required');
    assert.equal(found?.field.name, 'file');
  });
});

describe('a body link to a document', () => {
  const linking = (body, fields = {}) => sourcePost({ title: 'The annual report', slug: 'annual', status: 'published', date: '2026-10-01T08:00:00Z', ...fields }, body);

  test('leads to its address in the content file, and publishes it with the post', () => {
    const result = build({ [THE_POST]: linking(`Read [the report](konzilo:${ANNUAL}).`) });
    assert.deepEqual(result.refusals, []);
    assert.match(written(result)['reports/annual.md'], /Read \[the report\]\(\/documents\/annual-report-2026\.pdf\)\./);
    assert.ok(contentsOf(result, 'documents/annual-report-2026.pdf').equals(pdf('the annual report')));
    assert.ok(written(result)['documents/annual-report-2026.json']);
    assert.ok(written(result)['media/annual-report-2026-cover-a1b2c3d4e5.webp'], 'its cover\'s master');
    const ledger = JSON.parse(written(result)['.post-ids.json']);
    assert.deepEqual(ledger.posts.aaaaaaaaaaaa.names.documents, ['annual-report-2026.pdf']);
    assert.equal(ledger.documents[ANNUAL].address, '/documents/annual-report-2026.pdf');
  });

  test('from a draft publishes nothing of it', () => {
    const { documents, asked } = seam();
    const result = build({ [THE_POST]: linking(`Read [the report](konzilo:${ANNUAL}).`, { status: 'draft' }) }, { documents });
    assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false);
    assert.deepEqual(asked, { head: [], contents: [] });
  });

  // Each refused by its reason, naming the block, and nothing of the document published.
  const refusedBy = (result, key) => {
    const found = result.refusals.find((one) => one.name === `refusal.${key}`);
    assert.ok(found, JSON.stringify(result.refusals.map((one) => [one.name, one.reason])));
    assert.equal(found.post.id, 'aaaaaaaaaaaa');
    assert.match(found.reason, words(key));
    assert.ok(reasonIn('sv', found));
    assert.equal(result.files.some((file) => file.path.startsWith('documents/')), false);
    return found;
  };

  test('with a fragment is refused, naming the block', () => {
    const found = refusedBy(build({ [THE_POST]: linking(`Text.\n\nRead [page 2](konzilo:${ANNUAL}#page=2).`) }), 'link-document-fragment');
    assert.match(found.message, /block 2 \(paragraph\)/);
  });

  test('to an entry deleted since a post published it is refused, naming the block', () => {
    const first = build({ [THE_POST]: linking(`Read [the report](konzilo:${ANNUAL}).`) });
    const ledger = JSON.parse(written(first)['.post-ids.json']);
    const gone = run({ ...library({ [ANNEX]: annex() }), [THE_POST]: linking(`Read [the report](konzilo:${ANNUAL}).`) }, site, { documents: seam().documents, ledger });
    const found = refusedBy(gone, 'document-gone');
    assert.match(found.message, /block 1 \(paragraph\)/);
  });

  test('of a document the library refuses is refused by its reason', () => {
    refusedBy(build({ [THE_POST]: linking(`Read [the report](konzilo:${ANNUAL}).`) }, { documents: seam({}).documents }), 'document-original');
  });

  test('in a menu is refused, as a menu entry names no document', () => {
    const menuSite = { ...site, menus: { main: { label: 'Main menu' } } };
    const result = run({ ...library(), 'menus/main.json': { items: [{ post: ANNUAL }] } }, menuSite, { documents: seam().documents });
    const found = result.refusals.find((one) => one.name === 'refusal.reference-document');
    assert.ok(found, JSON.stringify(result.refusals.map((one) => [one.name, one.reason])));
  });
});

// ADR 0081: a document is a PDF, a JPEG, a PNG or a WebP, by its first bytes, and its address and
// its published file end in its type. An image document has no page count and no cover, and is
// presented as a file, never drawn.
describe('an image document', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('a photograph')]);
  const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('a chart')]);
  const webp = Buffer.concat([Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1'), Buffer.from('a scan')]);
  const images = { jpeg, png, webp };
  const ids = { jpeg: 'd0c0000000a1', png: 'd0c0000000a2', webp: 'd0c0000000a3' };
  const originals = Object.fromEntries(Object.keys(images).map((type) => [`documents/${type}-picture-0123456789.${type}`, images[type]]));
  const entries = Object.fromEntries(Object.keys(images).map((type) => [ids[type], { title: `A ${type}`, slug: `a-${type}`, file: `/documents/${type}-picture-0123456789.${type}`, pages: 3, cover: { src: COVER, alt: '' } }]));

  test('is published at its slug and its type, with its type in its facts, and no pages and no cover', () => {
    const result = build({ [THE_POST]: report({ annexes: [ids.jpeg, ids.png] }), [OTHER_POST]: report({ slug: 'other', file: ids.webp }), ...library({ ...entries }) }, { documents: seam(originals).documents });
    assert.deepEqual(result.refusals, []);
    for (const type of Object.keys(images)) {
      assert.ok(contentsOf(result, `documents/a-${type}.${type}`).equals(images[type]), type);
      assert.deepEqual(JSON.parse(contentsOf(result, `documents/a-${type}.json`)), { title: `A ${type}`, type, size: images[type].length, pages: null, hash: sha(images[type]), cover: null });
    }
    assert.equal(frontmatter(written(result)['reports/annual.md']).annexes, '["/documents/a-jpeg.jpeg","/documents/a-png.png"]');
    assert.equal(frontmatter(written(result)['reports/other.md']).file, '"/documents/a-webp.webp"');
    assert.equal(written(result)['media/annual-report-2026-cover-a1b2c3d4e5.webp'], undefined, 'no cover\'s master');
    const ledger = JSON.parse(written(result)['.post-ids.json']);
    assert.deepEqual(ledger.posts.aaaaaaaaaaaa.names.documents, ['a-jpeg.jpeg', 'a-png.png']);
    assert.equal(ledger.documents[ids.webp].address, '/documents/a-webp.webp');
  });

  test('stays with its type while the post that last named it is refused', () => {
    const first = build({ [THE_POST]: report({ file: ids.png }), ...library({ ...entries }) }, { documents: seam(originals).documents });
    const ledger = JSON.parse(written(first)['.post-ids.json']);
    const refused = build({ [THE_POST]: report({ file: ids.png, annexes: ['d0c00000000f'] }), ...library({ ...entries }) }, { documents: seam(originals).documents, ledger });
    assert.ok(refused.refusals.length > 0);
    assert.ok(refused.keep.includes('documents/a-png.png'));
    assert.ok(refused.keep.includes('documents/a-png.json'));
  });

  // A correction's original is named by its bytes' type, as the editor names it.
  const PNG_ORIGINAL = 'documents/annual-report-2026-9876543210.png';
  const correctedLibrary = () => library({ [ANNUAL]: entry({ file: `/${PNG_ORIGINAL}` }), [ANNEX]: annex() });

  test('corrected by a file of another type is refused, naming the post and the field, once it has been live', () => {
    const first = build({ [THE_POST]: report({ file: ANNUAL }) });
    const ledger = JSON.parse(written(first)['.post-ids.json']);
    const corrected = { [PNG_ORIGINAL]: png };
    const result = build({ [THE_POST]: report({ file: ANNUAL }), ...correctedLibrary() }, { documents: seam(corrected).documents, ledger });
    const found = result.refusals.find((one) => one.name === 'refusal.document-type');
    assert.ok(found, JSON.stringify(result.refusals.map((one) => one.name)));
    assert.equal(found.post.id, 'aaaaaaaaaaaa');
    assert.equal(found.field.name, 'file');
    assert.match(found.reason, words('document-type'));
    assert.match(found.reason, /PDF/);
    assert.ok(reasonIn('sv', found));
    assert.ok(result.keep.includes('documents/annual-report-2026.pdf'), 'the document stays as it was');
  });

  test('of a type an entry has never been live at is taken', () => {
    const draft = build({ [THE_POST]: report({ file: ANNUAL, status: 'draft' }) });
    const ledger = JSON.parse(written(draft)['.post-ids.json']);
    const result = build({ [THE_POST]: report({ file: ANNUAL }), ...correctedLibrary() }, { documents: seam({ [PNG_ORIGINAL]: png }).documents, ledger });
    assert.deepEqual(result.refusals, []);
    assert.ok(contentsOf(result, 'documents/annual-report-2026.png').equals(png));
  });

  test('whose original\'s name ends in another type than its bytes are is refused, naming the post and the field', () => {
    const result = build({ [THE_POST]: report({ file: ANNUAL }) }, { documents: seam({ [ORIGINAL]: png }).documents });
    const found = result.refusals.find((one) => one.name === 'refusal.document-name-type');
    assert.ok(found, JSON.stringify(result.refusals.map((one) => one.name)));
    assert.equal(found.post.id, 'aaaaaaaaaaaa');
    assert.equal(found.field.name, 'file');
    assert.match(found.reason, words('document-name-type'));
    assert.match(found.reason, /annual-report-2026-0123456789\.pdf/);
    assert.match(found.reason, /PNG/);
    assert.match(reasonIn('sv', found), /PNG/);
  });
});

// ADR 0098: a coming version is a source file of its own beside its post, and what it names goes
// public when it goes out, since a document and a master are public by what a content file names,
// and the post's content file is written from the version from then on.
describe('a document a coming version names', () => {
  const VERSION = 'reports-coming/cccccccccccc.md';
  const MOMENT = '2026-11-10T08:00:00Z';
  const coming = (fields = {}) => report({ versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: MOMENT, ...fields });
  const at = (text) => new Date(text);
  const history = (...steps) => {
    let ledger = null;
    return steps.map(([files, now]) => {
      const result = build(files, { ledger, now: at(now) });
      ledger = JSON.parse(written(result)['.post-ids.json']);
      return result;
    });
  };
  const paths = (result) => result.files.map(({ path }) => path).filter((path) => path.startsWith('documents/') || path.startsWith('media/'));
  const rules = (result) => JSON.parse(written(result)['redirects.json']).rules;
  const THE_DOCUMENT = ['documents/annual-report-2026.json', 'documents/annual-report-2026.pdf', 'media/annual-report-2026-cover-a1b2c3d4e5.webp'];

  test('that only a scheduled coming version names is written nowhere before the version\'s moment, and is public at its address from it, its cover with it', () => {
    const files = { [THE_POST]: report({}), [VERSION]: coming({ file: ANNUAL }) };
    const [before, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(paths(before), []);
    assert.equal(before.ledger.documents, undefined, 'it has been live at no address, which answers as an address never live does');
    assert.deepEqual(rules(before), []);
    assert.deepEqual(paths(after), THE_DOCUMENT);
    assert.equal(frontmatter(written(after)['reports/annual.md']).file, '"/documents/annual-report-2026.pdf"');
    assert.deepEqual(after.ledger.documents[ANNUAL], { address: '/documents/annual-report-2026.pdf', addresses: ['/documents/annual-report-2026.pdf'] });
    assert.deepEqual(after.refusals, []);
  });

  test('that the published post names and its coming version does not stays public until the version goes out, and answers as a withdrawn document after it', () => {
    const files = { [THE_POST]: report({ file: ANNUAL }), [VERSION]: coming({}) };
    const [before, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(paths(before), THE_DOCUMENT);
    assert.deepEqual(rules(before), []);
    assert.deepEqual(paths(after), []);
    assert.deepEqual(after.ledger.documents[ANNUAL], { address: null, addresses: ['/documents/annual-report-2026.pdf'] });
    assert.deepEqual(rules(after), [{ from: '/documents/annual-report-2026.pdf', status: 410 }]);
    assert.deepEqual(after.keep.filter((path) => path.startsWith('documents/')), [], 'nothing holds on to it');
  });

  test('that a draft coming version names, or one refused at its moment, stays private, and what the post names stays public', () => {
    const drafted = build({ [THE_POST]: report({ file: ANNUAL }), [VERSION]: coming({ status: 'draft', file: ANNEX }) });
    assert.deepEqual(paths(drafted), THE_DOCUMENT);
    const files = { [THE_POST]: report({ file: ANNUAL }), [VERSION]: coming({ file: ANNEX, title: '<b>Refused</b>' }) };
    const [, refused] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual([...new Set(refused.refusals.map(({ file }) => file))], [VERSION]);
    assert.deepEqual(paths(refused), THE_DOCUMENT);
    assert.equal(refused.ledger.documents[ANNEX], undefined);
  });

  test('that a coming version names, and that is no document of the library any more, refuses the version alone, under its own path', () => {
    const files = { [THE_POST]: report({ file: ANNUAL }), [VERSION]: coming({ file: 'd0c0000000ff' }) };
    const [, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(after.refusals.map(({ file, name, field }) => ({ file, name, field: field?.name })), [{ file: VERSION, name: 'refusal.document-gone', field: 'file' }]);
    assert.deepEqual(paths(after), THE_DOCUMENT);
  });
});

