// The certificates a run of the server test obtains (server/lib/certificates.js), counted from its
// sites' hosts and the scenarios marked as making a web server's data anew (server/lib/scenarios.js),
// as a whole run's record shows them host by host, and the count docs/agents/release.md and the
// site test's header give, held to it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { certificatesOf, countedLine, HOSTS, OBTAINED, obtainedBy, siteNames } from '../server/lib/certificates.js';
import { SCENARIOS } from '../server/lib/scenarios.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('names a site\'s five hosts below its zone, as the line serves them', () => {
  assert.deepEqual(siteNames('r1-ab12cd.example.org'), {
    site: 'r1-ab12cd.example.org',
    www: 'www.r1-ab12cd.example.org',
    admin: 'cms.r1-ab12cd.example.org',
    git: 'git.cms.r1-ab12cd.example.org',
    preview: 'preview.cms.r1-ab12cd.example.org',
  });
  assert.deepEqual(HOSTS, ['site', 'www', 'admin', 'git', 'preview']);
});

// What a whole run's record shows, server by server: 10 on the site's first server, each of its
// five names twice, 5 on the second, the same five, and 5 on the budgets' server, five names of
// their own.
test('counts what a whole run obtained: 20, for 10 names, each of the site\'s three times', () => {
  const whole = certificatesOf(null);
  assert.deepEqual({ obtained: whole.obtained, names: whole.names, mostOfOne: whole.mostOfOne }, { obtained: 20, names: 10, mostOfOne: 3 });
  assert.deepEqual(whole.byServer, { first: 10, second: 5, budgets: 5 });
});

test('counts what each focused check obtains, the stages up to its own, or the budgets alone', () => {
  const of = (focus) => {
    const { obtained, names, mostOfOne } = certificatesOf(focus);
    return { obtained, names, mostOfOne };
  };
  assert.deepEqual(of('install'), { obtained: 5, names: 5, mostOfOne: 1 });
  assert.deepEqual(of('update'), { obtained: 5, names: 5, mostOfOne: 1 }, 'an update keeps the web server\'s data');
  assert.deepEqual(of('rollback'), { obtained: 10, names: 5, mostOfOne: 2 });
  assert.deepEqual(of('restore'), { obtained: 15, names: 5, mostOfOne: 3 });
  assert.deepEqual(of('majors'), { obtained: 15, names: 5, mostOfOne: 3 }, 'an update on the second server keeps its web server\'s data');
  assert.deepEqual(of('site'), { obtained: 15, names: 5, mostOfOne: 3 });
  assert.deepEqual(of('budgets'), { obtained: 5, names: 5, mostOfOne: 1 });
  assert.deepEqual(of('live'), { obtained: 5, names: 5, mostOfOne: 1 }, 'the live run is on the budgets\' site, and takes no certificate of its own');
  for (const focus of ['exit', 'live-exit']) assert.deepEqual(of(focus), { obtained: 5, names: 5, mostOfOne: 1 }, `${focus} is on the budgets' site too`);
  assert.deepEqual(of('raise'), { obtained: 0, names: 0, mostOfOne: 0 }, 'a raise takes its own from the staging CA, whatever the run\'s is');
  assert.deepEqual(of('timer'), { obtained: 5, names: 5, mostOfOne: 1 }, 'an update keeps the web server\'s data');
});

test('derives each making of a web server\'s data from the scenarios, each marking the web servers its own stage starts with no data of Caddy\'s', () => {
  assert.deepEqual(OBTAINED.map(({ file, stage, site, server }) => [file, stage, site, server]), [
    ['site', 'install', 'site', 'first'],
    ['site', 'rollback', 'site', 'first'],
    ['site', 'restore', 'site', 'second'],
    ['budgets', null, 'budgets', 'budgets'],
    ['timer', null, 'timer', 'timer'],
  ]);
  for (const [name, { freshWebServers }] of Object.entries(SCENARIOS)) assert.ok(Array.isArray(freshWebServers), `${name} says which web servers it starts with no data of Caddy's`);
  // A new scenario that starts one counts, and the counts above and release.md's follow it.
  const more = obtainedBy({ ...SCENARIOS, again: { files: ['site'], through: 'rest', freshWebServers: [{ site: 'site', server: 'third', what: 'a restore onto a third server' }] } });
  assert.equal(more.length, OBTAINED.length + 1);
  assert.throws(() => obtainedBy({ ...SCENARIOS, unmarked: { files: ['site'], through: 'rest' } }), /the scenario unmarked says not which web servers/);
});

// The certificates a run's record found, each of `names` `times` times.
const found = (names, times = 1) => names.flatMap((name) => Array.from({ length: times }, () => ({ name, issuer: 'acme-v02.api.letsencrypt.org-directory' })));

test('says that a run obtained what is counted for it, or what it obtained besides, so that the count follows the run', () => {
  const site = Object.values(siteNames('r1-a.example.org'));
  const budgets = Object.values(siteNames('r1-b.example.org'));
  const whole = certificatesOf(null);
  assert.equal(countedLine([...found(site, 3), ...found(budgets)], whole), 'as counted for it: 20 for 10 names, none more than 3 times (server/lib/certificates.js)');
  assert.equal(countedLine(found(budgets), certificatesOf('budgets')), 'as counted for it: 5 for 5 names, none more than once (server/lib/certificates.js)');
  assert.equal(countedLine(found(site, 2), certificatesOf('site')), 'not as counted for it, 15 for 5 names, none more than 3 times: 10 for 5 names, one of them twice; server/lib/certificates.js and docs/agents/release.md, step 5, are to follow a run that passed');
  assert.equal(
    countedLine([...found(site, 4), ...found(budgets)], whole),
    'not as counted for it, 20 for 10 names, none more than 3 times: 25 for 10 names, one of them 4 times; server/lib/certificates.js and docs/agents/release.md, step 5, are to follow a run that passed',
  );
});

// The numbers a text gives where it counts a whole run, each found by the words around it.
const counted = (text) => ({
  obtained: Number(/obtains (\d+) certificates/.exec(text)?.[1]),
  names: Number(/counts (\d+) of them, one for each name,/.exec(text)?.[1]),
  left: Number(/leaving (\d+) of the 50/.exec(text)?.[1]),
  mostOfOne: Number(/(\d+) of the 5 a week/.exec(text)?.[1]),
});
const whole = certificatesOf(null);
const expected = { obtained: whole.obtained, names: whole.names, left: 50 - whole.names, mostOfOne: whole.mostOfOne };

test('holds docs/agents/release.md, step 5, to what a whole run obtains', () => {
  const step = /^5\. \*\*The server test\.\*\*.*$/m.exec(read('docs/agents/release.md'))?.[0];
  assert.ok(step, 'release.md has its step 5');
  assert.deepEqual(counted(step), expected);
});

test('holds the site test\'s header to what a whole run obtains', () => {
  const header = read('server/site.test.js').split('\nimport ')[0].replace(/\n\/\/ ?/g, ' ');
  assert.deepEqual(counted(header), expected);
});
