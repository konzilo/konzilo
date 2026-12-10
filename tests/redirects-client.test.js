// What the *Redirects* page lists and how it changes the site's rules (ADR 0034, ADR 0036): every
// rule the site answers with, in the order an address is answered, each with where it comes from
// and a shadowed one marked; and the site's own rules added, changed, reordered and removed, each
// change made to the file as it stands, refused before saving where the intake would refuse it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readSiteRules, saveChange } from '../src/cms/redirects/client.js';
import { AT_ONCE, changedOld, formOf, pageOf, releaseOf, ruleOf, rowsFound, rowsOf, withoutRule, withPatternOrder, withRelease, withRule } from '../src/cms/redirects/rules.js';
import { pause, rulesForgejo, SIGNED_IN, SOURCE } from './lib/rules-forgejo.js';

const HARBOUR = { id: 'aaaaaaaaaaaa', type: 'article', collection: 'articles', title: 'The harbour', status: 'published', published: true, address: '/the-harbour/', others: [{ address: '/campaign/', answer: 302 }, { address: '/harbour-sale/', answer: 'show' }], old: ['/harbour/', '/gone-elsewhere/'] };
const LIGHTHOUSE = { id: 'bbbbbbbbbbbb', type: 'article', collection: 'articles', title: 'The lighthouse', status: 'draft', published: false, address: null, others: [{ address: '/beacon/', answer: 301 }], old: [] };
const FERRY = { id: 'cccccccccccc', type: 'article', collection: 'articles', title: 'The ferry', status: 'published', published: true, address: '/ferry/', others: [], old: ['/boat/'] };
const PORTS = { id: 'tttttttttttt', taxonomy: 'topics', collection: 'topics', title: 'Ports', published: true, address: '/topics/ports/', old: ['/topics/harbours/'] };
const POSTS = [HARBOUR, LIGHTHOUSE, FERRY];
const TERMS = [PORTS];
const HELD = { posts: POSTS, terms: TERMS };

const RULES = [
  { pattern: '^/blog/(.*)$', to: '/$1', status: 301 },
  { from: '/shop/', to: 'https://shop.example.com/', status: 301 },
  { from: '/gone/', status: 410 },
  { from: '/to-ferry/', post: 'cccccccccccc', status: 308 },
  { from: '/to-ports/', term: 'tttttttttttt', status: 301 },
  // An old address of the ferry's, which the site's rule answers first.
  { from: '/boat/', status: 410 },
  // The harbour's other address, which shadows the site's rule.
  { from: '/campaign/', status: 404 },
  { pattern: '^/news/(\\d+)$', to: '/archive/$1/', status: 302 },
];

describe('the list', () => {
  const rows = rowsOf({ rules: RULES, ...HELD });
  const brief = (row) => [row.kind, row.source, row.answer];

  test('holds every rule in the order an address is answered: other addresses, the site\'s exact rules, old addresses, then the patterns in their order', () => {
    assert.deepEqual(rows.map(brief), [
      ['other', '/beacon/', 301],
      ['other', '/campaign/', 302],
      ['other', '/harbour-sale/', 'show'],
      ['site', '/boat/', 410],
      ['site', '/campaign/', 404],
      ['site', '/gone/', 410],
      ['site', '/shop/', 301],
      ['site', '/to-ferry/', 308],
      ['site', '/to-ports/', 301],
      ['old', '/boat/', 301],
      ['old', '/gone-elsewhere/', 301],
      ['old', '/harbour/', 301],
      ['old', '/topics/harbours/', 301],
      ['pattern', '^/blog/(.*)$', 301],
      ['pattern', '^/news/(\\d+)$', 302],
    ]);
  });

  test('names each target: a post or a term by its title, else the address', () => {
    const target = (kind, source) => rows.find((row) => row.kind === kind && row.source === source).target;
    assert.deepEqual(target('other', '/campaign/'), { post: HARBOUR });
    assert.deepEqual(target('site', '/to-ferry/'), { post: FERRY });
    assert.deepEqual(target('site', '/to-ports/'), { term: PORTS });
    assert.deepEqual(target('site', '/shop/'), { to: 'https://shop.example.com/' });
    assert.equal(target('site', '/gone/'), null);
    assert.deepEqual(target('old', '/topics/harbours/'), { term: PORTS });
    assert.deepEqual(target('pattern', '^/blog/(.*)$'), { to: '/$1' });
  });

  test('marks what something higher in the order shadows, by what holds it first', () => {
    const shadowed = rows.filter((row) => row.shadowedBy).map((row) => [row.kind, row.source, row.shadowedBy.kind, row.shadowedBy.source]);
    assert.deepEqual(shadowed, [
      ['site', '/campaign/', 'other', '/campaign/'],
      ['old', '/boat/', 'site', '/boat/'],
    ]);
  });

  test('marks a post\'s other address that waits for the post, and a rule that leads to what is not published', () => {
    const draft = rowsOf({ rules: [{ from: '/to-lighthouse/', post: 'bbbbbbbbbbbb', status: 301 }], ...HELD });
    assert.equal(draft.find((row) => row.source === '/beacon/').waiting, true);
    assert.equal(draft.find((row) => row.source === '/to-lighthouse/').waiting, true);
    assert.equal(draft.find((row) => row.source === '/campaign/').waiting, false);
  });

  // Each translation is a post of its own in the service's list, with its language (ADR 0042).
  test('lists each translation\'s other addresses on a site in several languages, each leading to that translation\'s form', () => {
    const english = { ...HARBOUR, language: 'en-GB', others: [{ address: '/harbour-sale/', answer: 301 }] };
    const swedish = { ...HARBOUR, language: 'sv-SE', title: 'Hamnen', address: '/sv/hamnen/', others: [{ address: '/hamnrea/', answer: 'show' }] };
    const translated = rowsOf({ rules: [], posts: [english, swedish], terms: [] }).filter((row) => row.kind === 'other');
    assert.deepEqual(translated.map((row) => [row.source, row.answer, row.target.post.title, formOf(row.target.post)]), [
      ['/hamnrea/', 'show', 'Hamnen', '#/collections/articles/entries/aaaaaaaaaaaa?_locale=sv-SE'],
      ['/harbour-sale/', 301, 'The harbour', '#/collections/articles/entries/aaaaaaaaaaaa?_locale=en-GB'],
    ]);
    assert.equal(formOf(HARBOUR), '#/collections/articles/entries/aaaaaaaaaaaa', 'and on a site in one language, the post\'s form');
    assert.equal(formOf(PORTS), '#/collections/topics/entries/tttttttttttt');
  });

  test('marks a rule of the file the intake refuses, with the intake\'s reason, and keeps the rest', () => {
    const broken = rowsOf({ rules: [{ from: '/a/', to: '/b/', status: 301 }, { from: '/b/', to: '/a/', status: 301 }, { from: 'no-slash', status: 410 }], posts: [], terms: [] });
    assert.deepEqual(broken.map((row) => [row.source, row.problem?.name ?? null]), [['/a/', null], ['/b/', null], ['no-slash', 'refusal.rule-source']]);
  });

  test('is searched by source and by target, a post\'s title among them, and shown a few hundred at a time', () => {
    assert.deepEqual(rowsFound(rows, 'FERRY').map(brief), [['site', '/to-ferry/', 308], ['old', '/boat/', 301]]);
    assert.deepEqual(rowsFound(rows, 'shop.example').map(brief), [['site', '/shop/', 301]]);
    assert.equal(rowsFound(rows, '  ').length, rows.length);
    const many = rowsOf({ rules: Array.from({ length: 50_000 }, (_, n) => ({ from: `/old-${n}/`, status: 410 })), posts: [], terms: [] });
    assert.equal(many.length, 50_000);
    assert.ok(AT_ONCE >= 100 && AT_ONCE <= 500);
    const last = Math.ceil(50_000 / AT_ONCE) - 1;
    assert.deepEqual(pageOf(many, 0).rows.length, AT_ONCE);
    assert.deepEqual([pageOf(many, last).page, pageOf(many, last + 5).page, pageOf(many, last).pages], [last, last, last + 1]);
  });
});

describe('a rule of the site\'s, as its form makes it', () => {
  test('leads to a post or a term by ID, a path or an https:// address, or answers 404 or 410 without a target', () => {
    assert.deepEqual(ruleOf({ kind: 'exact', source: '/a/', status: 301, target: 'post', post: 'cccccccccccc' }, HELD), { from: '/a/', post: 'cccccccccccc', status: 301 });
    assert.deepEqual(ruleOf({ kind: 'exact', source: '/a/', status: '302', target: 'term', term: 'tttttttttttt' }, HELD), { from: '/a/', term: 'tttttttttttt', status: 302 });
    assert.deepEqual(ruleOf({ kind: 'exact', source: ' /a/ ', status: 307, target: 'address', to: ' https://example.com/x ' }, HELD), { from: '/a/', to: 'https://example.com/x', status: 307 });
    assert.deepEqual(ruleOf({ kind: 'exact', source: '/a/', status: 410, target: 'address', to: '/b/' }, HELD), { from: '/a/', status: 410 });
    assert.deepEqual(ruleOf({ kind: 'pattern', source: '^/a/(.*)$', status: 301, target: 'address', to: '/b/$1' }, HELD), { pattern: '^/a/(.*)$', to: '/b/$1', status: 301 });
  });

  test('keeps a typed path that is a published post\'s current address as that post', () => {
    assert.deepEqual(ruleOf({ kind: 'exact', source: '/a/', status: 301, target: 'address', to: '/ferry' }, HELD), { from: '/a/', post: 'cccccccccccc', status: 301 });
    assert.deepEqual(ruleOf({ kind: 'exact', source: '/a/', status: 301, target: 'address', to: '/ferry/#times' }, HELD), { from: '/a/', to: '/ferry/#times', status: 301 });
  });
});

describe('a change to the site\'s rules', () => {
  const FILE = [{ from: '/b/', status: 410 }, { from: '/d/', status: 410 }, { pattern: '^/p/(.*)$', to: '/$1', status: 301 }, { pattern: '^/q/(.*)$', to: '/$1', status: 301 }];

  test('adds an exact rule after the last exact rule, and a pattern last', () => {
    assert.deepEqual(withRule(FILE, { rule: { from: '/a/', status: 410 } }, HELD).rules.map((rule) => rule.from ?? rule.pattern), ['/b/', '/d/', '/a/', '^/p/(.*)$', '^/q/(.*)$']);
    assert.deepEqual(withRule(FILE, { rule: { pattern: '^/r/$', status: 410 } }, HELD).rules.map((rule) => rule.from ?? rule.pattern), ['/b/', '/d/', '^/p/(.*)$', '^/q/(.*)$', '^/r/$']);
  });

  test('changes a rule where it stands, by its source as the page read it, and is refused where another took it away meanwhile', () => {
    assert.deepEqual(withRule(FILE, { was: '/d/', rule: { from: '/e/', to: '/b/', status: 301 } }, HELD).rules[1], { from: '/e/', to: '/b/', status: 301 });
    assert.deepEqual(withRule(FILE, { was: '^/p/(.*)$', rule: { pattern: '^/p/(\\d+)$', to: '/$1', status: 301 } }, HELD).rules[2], { pattern: '^/p/(\\d+)$', to: '/$1', status: 301 });
    assert.deepEqual(withRule(FILE, { was: '/x/', rule: { from: '/e/', status: 410 } }, HELD), { refusal: { name: 'redirects.gone', values: { source: '/x/' } } });
  });

  test('is refused at an address a published post, its other address or a term\'s page holds, naming it', () => {
    for (const [source, holder] of [['/the-harbour', 'The harbour'], ['/campaign/', 'The harbour'], ['/topics/ports/', 'Ports']]) {
      assert.deepEqual(withRule(FILE, { rule: { from: source, status: 410 } }, HELD), { refusal: { name: 'refusal.other-held', values: { address: source, holder } } }, source);
    }
    assert.ok(withRule(FILE, { rule: { from: '/beacon/', status: 410 } }, HELD).rules, 'a draft\'s other address holds nothing yet');
  });

  test('removes a rule by its source, and leaves the rules as they are where it is gone already', () => {
    assert.deepEqual(withoutRule(FILE, '/d/').rules.map((rule) => rule.from ?? rule.pattern), ['/b/', '^/p/(.*)$', '^/q/(.*)$']);
    assert.deepEqual(withoutRule(FILE, '/x/'), { unchanged: true });
  });

  test('reorders the patterns, in the places they had, keeping one another added meanwhile after them', () => {
    const mixed = [{ pattern: '^/p/$', status: 410 }, { from: '/b/', status: 410 }, { pattern: '^/q/$', status: 410 }, { pattern: '^/r/$', status: 410 }];
    assert.deepEqual(withPatternOrder(mixed, ['^/r/$', '^/p/$', '^/q/$']).rules.map((rule) => rule.from ?? rule.pattern), ['^/r/$', '/b/', '^/p/$', '^/q/$']);
    assert.deepEqual(withPatternOrder(mixed, ['^/q/$', '^/p/$']).rules.map((rule) => rule.from ?? rule.pattern), ['^/q/$', '/b/', '^/p/$', '^/r/$']);
    assert.deepEqual(withPatternOrder(mixed, ['^/p/$', '^/q/$', '^/r/$']), { unchanged: true });
  });
});

describe('an automatic old address', () => {
  // The harbour's removal of /harbour/ counts; its removal of /harbour-once/ lapsed, since it was
  // live there again.
  const harbour = { ...HARBOUR, lapsed: ['/harbour-once/'] };
  const held = { posts: [harbour, LIGHTHOUSE, FERRY], terms: TERMS };

  test('is left out of the list while the file lists it as released, and listed again once that entry lapsed', () => {
    const old = (released, posts = held.posts) => rowsOf({ rules: [], released, posts, terms: TERMS }).filter((row) => row.kind === 'old').map((row) => row.source);
    assert.deepEqual(old([]), ['/boat/', '/gone-elsewhere/', '/harbour/', '/topics/harbours/']);
    assert.deepEqual(old([{ post: 'aaaaaaaaaaaa', address: '/harbour/' }]), ['/boat/', '/gone-elsewhere/', '/topics/harbours/']);
    assert.deepEqual(old([{ post: 'cccccccccccc', address: '/harbour/' }]), ['/boat/', '/gone-elsewhere/', '/harbour/', '/topics/harbours/'], 'another post\'s entry');
    const again = [{ ...harbour, old: [...harbour.old, '/harbour-once/'] }, FERRY];
    assert.deepEqual(old([{ post: 'aaaaaaaaaaaa', address: '/harbour-once/' }], again), ['/boat/', '/gone-elsewhere/', '/harbour-once/', '/harbour/', '/topics/harbours/']);
  });

  test('is changed into a rule of the site\'s at its address, which leads to the post until the Admin says otherwise', () => {
    const row = rowsOf({ rules: [], ...held }).find((one) => one.source === '/harbour/');
    assert.deepEqual(changedOld(row), { from: '/harbour/', post: 'aaaaaaaaaaaa', status: 301 });
    const term = rowsOf({ rules: [], ...held }).find((one) => one.source === '/topics/harbours/');
    assert.deepEqual(changedOld(term), { from: '/topics/harbours/', term: 'tttttttttttt', status: 301 });
    assert.ok(withRule([], { rule: changedOld(row) }, held).rules, 'its address is held by nothing above the site\'s rules');
  });

  test('is removed by an entry in released, which takes out each entry that lapsed', () => {
    const lapsed = { post: 'aaaaaaaaaaaa', address: '/harbour-once/' };
    const other = { post: 'cccccccccccc', address: '/old-ferry/' };
    assert.deepEqual(withRelease([lapsed, other], { post: 'aaaaaaaaaaaa', address: '/harbour/' }, held), { released: [other, { post: 'aaaaaaaaaaaa', address: '/harbour/' }] });
    assert.deepEqual(withRelease([other, { post: 'aaaaaaaaaaaa', address: '/harbour/' }], { post: 'aaaaaaaaaaaa', address: '/harbour/' }, held), { unchanged: true }, 'one removed already');
  });

  test('is removed with the moment it was removed, to the second in UTC, which tells it from an earlier removal of the same address', () => {
    const row = rowsOf({ rules: [], ...held }).find((one) => one.source === '/harbour/');
    assert.deepEqual(releaseOf(row, new Date('2026-12-09T10:15:42.731Z')), { post: 'aaaaaaaaaaaa', address: '/harbour/', removed: '2026-12-09T10:15:42Z' });
  });

  test('whose earlier removal lapsed is removed by one save: the lapsed entry is taken out and the new one added in its place', () => {
    const lapsed = { post: 'aaaaaaaaaaaa', address: '/harbour-once/' };
    const anew = { post: 'aaaaaaaaaaaa', address: '/harbour-once/', removed: '2026-12-09T10:15:42Z' };
    assert.deepEqual(withRelease([lapsed], anew, held), { released: [anew] });
    const old = (released, posts) => rowsOf({ rules: [], released, posts, terms: TERMS }).filter((row) => row.kind === 'old').map((row) => row.source);
    const listedAgain = [{ ...harbour, old: [...harbour.old, '/harbour-once/'] }, FERRY];
    assert.deepEqual(old([anew], listedAgain), ['/boat/', '/gone-elsewhere/', '/harbour/', '/topics/harbours/'], 'the page lists it no more, though the last build still names the earlier removal as lapsed');
    const other = { post: 'cccccccccccc', address: '/old-ferry/' };
    assert.deepEqual(withRelease([anew, other], { post: 'cccccccccccc', address: '/gone/', removed: '2026-12-09T10:16:00Z' }, held).released, [anew, other, { post: 'cccccccccccc', address: '/gone/', removed: '2026-12-09T10:16:00Z' }], 'a later save before the build keeps it');
  });

  test('whose second removal lapsed in turn is told by its moment, and removed again in one save', () => {
    const second = { post: 'aaaaaaaaaaaa', address: '/harbour-once/', removed: '2026-12-09T10:15:42Z' };
    const third = { ...second, removed: '2026-12-10T08:00:00Z' };
    const posts = [{ ...HARBOUR, lapsed: [{ address: '/harbour-once/', removed: '2026-12-09T10:15:42Z' }] }, FERRY];
    assert.deepEqual(withRelease([second], third, { posts }), { released: [third] });
    assert.deepEqual(withRelease([second, { post: 'cccccccccccc', address: '/old-ferry/' }], { post: 'cccccccccccc', address: '/x/', removed: '2026-12-10T08:00:00Z' }, { posts }).released.map((one) => one.address), ['/old-ferry/', '/x/']);
  });
});

describe('what the page reads and saves', () => {
  test('reads the site\'s rules from the source as the Admin, and tells a file the site cannot read', async () => {
    const source = rulesForgejo({ text: '{ "rules": [{ "from": "/gone/", "status": 410 }] }' });
    assert.deepEqual(await readSiteRules({ ...SOURCE, get: source.ask }), { rules: [{ from: '/gone/', status: 410 }], released: [] });
    assert.ok(source.asked.every(({ authorization }) => authorization === SIGNED_IN));
    assert.deepEqual(await readSiteRules({ ...SOURCE, get: rulesForgejo().ask }), { rules: [], released: [] });
    assert.deepEqual(await readSiteRules({ ...SOURCE, get: rulesForgejo({ text: '[{ "from": "/gone/", "status": 410 }]' }).ask }), { rules: [{ from: '/gone/', status: 410 }], released: [] });
    assert.deepEqual(await readSiteRules({ ...SOURCE, get: rulesForgejo({ text: '{ "rules": [], "released": [{ "post": "aaaaaaaaaaaa", "address": "/harbour/" }] }' }).ask }), { rules: [], released: [{ post: 'aaaaaaaaaaaa', address: '/harbour/' }] });
    assert.deepEqual(await readSiteRules({ ...SOURCE, get: rulesForgejo({ text: 'not json' }).ask }), { unreadable: true });
  });

  test('saves each change as one commit, made again from the file as it then is, and refuses one whose rule another took away meanwhile', async () => {
    const theirs = { from: '/theirs/', status: 410 };
    const raced = rulesForgejo({ text: '{ "rules": [{ "from": "/b/", "status": 410 }] }', answers: [409], between: (file) => ({ text: file.text.replace('"rules": [', `"rules": [${JSON.stringify(theirs)}, `) }) });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: raced.ask, pause, held: HELD, change: { was: '/b/', rule: { from: '/c/', status: 410 } } }), { saved: true });
    assert.deepEqual(JSON.parse(raced.file().text).rules, [theirs, { from: '/c/', status: 410 }]);
    assert.match(raced.commits[0].message, /\/b\//);

    const removed = rulesForgejo({ text: '{ "rules": [{ "from": "/b/", "status": 410 }] }', answers: [409], between: () => ({ text: '{ "rules": [] }' }) });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: removed.ask, pause, held: HELD, change: { was: '/b/', rule: { from: '/c/', status: 410 } } }), { refusal: { name: 'redirects.gone', values: { source: '/b/' } } });
    assert.equal(removed.commits.length, 0);

    const source = rulesForgejo({ text: '{ "rules": [{ "from": "/b/", "status": 410 }, { "pattern": "^/p/$", "status": 410 }, { "pattern": "^/q/$", "status": 410 }] }' });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held: HELD, change: { order: ['^/q/$', '^/p/$'] } }), { saved: true });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held: HELD, change: { remove: '/b/' } }), { saved: true });
    assert.deepEqual(JSON.parse(source.file().text).rules.map((rule) => rule.from ?? rule.pattern), ['^/q/$', '^/p/$']);
    assert.equal(source.commits.length, 2);
  });

  test('removes an automatic old address by one commit, and every save takes out the entries that lapsed, keeping the rules as they are', async () => {
    const lapsed = { post: 'aaaaaaaaaaaa', address: '/harbour-once/' };
    const held = { posts: [{ ...HARBOUR, lapsed: ['/harbour-once/'] }, FERRY], terms: TERMS };
    const source = rulesForgejo({ text: `${JSON.stringify({ rules: [{ from: '/gone/', status: 410 }], released: [lapsed] })}\n` });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held, change: { release: { post: 'aaaaaaaaaaaa', address: '/harbour/' } } }), { saved: true });
    assert.deepEqual(JSON.parse(source.file().text), { rules: [{ from: '/gone/', status: 410 }], released: [{ post: 'aaaaaaaaaaaa', address: '/harbour/' }] });
    assert.match(source.commits[0].message, /\/harbour\//);

    const again = rulesForgejo({ text: `${JSON.stringify({ rules: [], released: [lapsed] })}\n` });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: again.ask, pause, held, change: { rule: { from: '/new/', status: 410 } } }), { saved: true });
    assert.deepEqual(JSON.parse(again.file().text), { rules: [{ from: '/new/', status: 410 }] }, 'an empty list is left out');
    const once = rulesForgejo({ text: `${JSON.stringify({ rules: [], released: [lapsed] })}\n` });
    const anew = { ...lapsed, removed: '2026-12-09T10:15:42Z' };
    assert.deepEqual(await saveChange({ ...SOURCE, ask: once.ask, pause, held, change: { release: anew } }), { saved: true });
    assert.deepEqual(JSON.parse(once.file().text), { rules: [], released: [anew] }, 'an address whose removal lapsed is removed again by one save');
  });

  test('refuses before saving a rule the intake refuses, with the intake\'s reason', async () => {
    const source = rulesForgejo({ text: '{ "rules": [{ "from": "/new/", "to": "/old/", "status": 301 }] }' });
    for (const [rule, name] of [[{ from: '/old/', to: '/new/', status: 301 }, 'refusal.rule-loop'], [{ from: 'old', status: 410 }, 'refusal.rule-source'], [{ from: '/_astro/x.js', status: 410 }, 'refusal.rule-reserved'], [{ pattern: '^/a/(.*)$', to: '/a/$1', status: 301 }, 'refusal.rule-target'], [{ from: '/new', status: 410 }, 'refusal.rule-twice']]) {
      const { refusal } = await saveChange({ ...SOURCE, ask: source.ask, pause, held: HELD, change: { rule } });
      assert.equal(refusal?.name, name, JSON.stringify(rule));
    }
    assert.equal(source.commits.length, 0);
  });
});

// ADR 0093: the site's admin path, which the editor's configuration names, holds its addresses
// before every rule, so the page refuses a rule there before saving, as the intake would.
describe('the admin path', () => {
  const ADMIN = { ...HELD, adminPaths: ['/admin', '/sv/admin'] };

  test('marks a rule of the file at it with the intake\'s reason, and none below it', () => {
    const rows = rowsOf({ rules: [{ from: '/sv/admin/', to: '/x/', status: 302 }, { from: '/admin/old/', to: '/x/', status: 302 }], ...ADMIN });
    assert.deepEqual(rows.filter((row) => row.kind === 'site').map((row) => [row.source, row.problem?.name ?? null]), [['/admin/old/', null], ['/sv/admin/', 'refusal.rule-admin']]);
  });

  test('refuses a rule added at it, naming the address, and saves nothing', async () => {
    const source = rulesForgejo({ text: '{ "rules": [] }' });
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held: ADMIN, change: { rule: { from: '/admin', to: '/x/', status: 301 } } }), { refusal: { name: 'refusal.rule-admin', values: { source: '/admin' } } });
    assert.equal(source.commits.length, 0);
    assert.deepEqual(await saveChange({ ...SOURCE, ask: source.ask, pause, held: HELD, change: { rule: { from: '/admin', to: '/x/', status: 301 } } }), { saved: true });
  });
});
