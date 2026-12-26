// What waits for what at a site's builds, on a site in Compose of this checkout's own (ADR 0013, ADR
// 0078, ADR 0099): an export begins at once where the builder was killed as it built, and one stopped
// leaves no mark; an update claims the builds, waits for that export, saying so, and goes on once it
// has ended, while another export than its own is refused; one that was stopped is finished without
// waiting for longer than it is told; and a purge an Admin asks for lets the new version's builder make
// its first build before it begins by itself. No browser: the editor's words are the unit suite's, and
// the whole of `konzilo update` is the server test's (server/site.test.js).

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, describe, test } from 'node:test';

import { dockerOf } from '../src/archive/compose-project.js';
import { gitOf } from '../src/update/site-git.js';
import { trialOn } from '../src/update/trial.js';
import { makeSite } from './lib/site.js';
import { until } from './lib/waits.js';

const TITLE = 'Golden harbours and the harbour';
const PURGED = 'articles/eeeeeeeeeeee.md';
// How long the site is given for a build.
const BUILD = { within: 300_000, every: 300 };

describe('the site\'s builds, as an update, an export and a purge ask for them', () => {
  let site;
  let docker;
  let trial;
  let headers;

  const answered = async (address, options = {}) => {
    const answer = await fetch(address, { ...options, headers });
    const said = await answer.text();
    assert.ok(answer.ok, `${address}: ${answer.status} ${said}`);
    return said ? JSON.parse(said) : null;
  };
  const api = (path, options) => answered(`${site.origin.git}/api/v1/repos/${site.name}/source${path}`, options);
  const commit = (message, files) => api('/contents', { method: 'POST', body: JSON.stringify({ branch: 'main', message, files }) });
  const fileOf = async (path) => {
    const { content, sha } = await api(`/contents/${path}`);
    return { text: Buffer.from(content, 'base64').toString(), sha };
  };
  const base64 = (text) => Buffer.from(text).toString('base64');
  // Read beside the builder, which may be down, in an image that has Node.js and nothing else.
  const inControl = (read) => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '-p', read));
  const marks = () => inControl('JSON.stringify(fs.readdirSync("/control"))');
  const record = () => inControl('fs.readFileSync("/control/published.json", "utf8")');
  const atRest = () => !marks().includes('building') && record().outcome === 'live';
  const purge = async () => (await answered(`${site.origin.admin}/_konzilo/purge`)).purge;
  // An export's collection of the site's parts, which says on its standard error what it waits for,
  // and `held` once it holds the builds, and ends once `go()` has let it copy: its status. `more`: what
  // else it is told.
  const collecting = (...more) => {
    const child = docker.collect(['parts', '--site', '--whole', ...more, '--go']);
    const said = [];
    child.stderr.on('data', (chunk) => said.push(String(chunk)));
    child.stdout.resume();
    const ended = new Promise((go) => child.on('close', go));
    return { said: () => said.join(''), go: () => child.stdin.end('\n'), ended };
  };

  before(async () => {
    site = await makeSite({ name: `update-claim-${process.pid}` });
    site.up();
    headers = { authorization: `token ${site.state('instance-token')}`, 'content-type': 'application/json' };
    docker = dockerOf({ folder: site.directory, env: site.env });
    trial = trialOn({ folder: site.directory, current: docker, projectAt: () => docker, git: gitOf(site.directory) });
    await until('the first build', atRest, BUILD);
  }, { timeout: 1_200_000 });

  after(() => assert.deepEqual(site?.remove() ?? [], []));

  test('lets an export begin at once where the builder was killed as it built, has an update wait for that export, and a purge until the new version has built the site', { timeout: 1_200_000 }, async (t) => {
    const [article] = Object.entries(record().posts).find(([, { title }]) => title === TITLE);
    const { text } = await fileOf(article);
    await commit('An article to purge', [{ operation: 'create', path: PURGED, content: base64(text.replace(/^title: .*$/m, 'title: "To be purged"')) }]);
    const { sha } = await fileOf(PURGED);

    // Docker does not start the builder again by itself.
    await until('a build', () => marks().includes('building'), BUILD);
    execFileSync('docker', ['kill', '--signal', 'KILL', `${site.project}-builder-1`], { stdio: 'ignore' });
    assert.ok(marks().includes('building'), 'killed, it left its mark');
    const first = collecting();
    const asked = performance.now();
    await until('the export to hold the builds', () => first.said().includes('konzilo-backup: held'), { within: 60_000 });
    t.diagnostic(`the export began ${((performance.now() - asked) / 1000).toFixed(1)} s after it was asked for`);
    assert.doesNotMatch(first.said(), /waiting/);

    // As a stopped update is finished, which waits for an export also where the purge's program does not
    // run, and for no longer than it is told.
    const despite = [];
    const finishing = await trial.claim((words) => despite.push(words), { atMost: 1000, purges: false });
    await finishing.end();
    assert.deepEqual(despite, ['waiting for the export that runs to end, for 1 minute at the most', 'the export that runs still holds the site\'s builds back, which the site\'s first build waits for']);

    const said = [];
    let claim = null;
    const taking = trial.claim((words) => said.push(words)).then((taken) => {
      claim = taken;
    });
    await until('the update to say what it waits for', () => said.length > 0);
    assert.deepEqual([said, claim], [['waiting for the export that runs to end, for 30 minutes at the most'], null]);
    first.go();
    await taking;
    assert.equal(await first.ended, 0);
    const second = collecting();
    assert.equal(await second.ended, 3);
    assert.match(second.said(), /refused: an update of the site is starting its new version/);
    // The one the update takes for itself.
    const own = collecting('--of-update');
    own.go();
    assert.equal(await own.ended, 0, own.said());

    // As the update starts its new version, whose builder makes its first build.
    await commit('Delete the article', [{ operation: 'delete', path: PURGED, sha }]);
    await answered(`${site.origin.admin}/_konzilo/purge`, { method: 'POST', body: JSON.stringify({ path: PURGED, course: 'anyway' }) });
    await until('the purge to wait for the update', async () => (await purge()).waitsFor === 'update');
    const { at } = record();
    docker.compose('up', '--detach', '--wait', '--force-recreate', '--no-deps', 'builder');
    await until('the new version\'s first build', () => record().at !== at, BUILD);
    const { state, waitsFor } = await purge();
    assert.deepEqual([state, waitsFor], ['running', 'update']);
    await claim.end();
    await until('the purge to be done', async () => (await purge()).state === 'done', BUILD);
    await until('the build after the purge', atRest, BUILD);
  });

  test('leaves no mark where the builder is stopped as it builds', { timeout: 600_000 }, async () => {
    const [article] = Object.entries(record().posts).find(([, { title }]) => title === TITLE);
    const { text, sha } = await fileOf(article);
    await commit('A line', [{ operation: 'update', path: article, sha, content: base64(`${text.trimEnd()}\n\nA line whose build is stopped.\n`) }]);
    await until('a build', () => marks().includes('building'), BUILD);
    site.compose('stop', 'builder');
    assert.ok(!marks().includes('building'), marks().join(' '));
  });
});
