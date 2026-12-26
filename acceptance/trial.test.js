// An update's trial beside the live site (ADR 0013), its steps run as `konzilo update` runs them on a
// server, on a site in Compose of this checkout's own: the room is looked at, the data's steps are
// taken on a copy, the site is built a second time beside itself while a save goes on being published,
// and the builder started again on what was tried takes the trial's pages over; a developer's change
// that refuses a published post, or whose design does not build, and rules the web server refuses,
// fail the trial by their own reason, and a backup that fails ends it; while an update that moves
// data holds the saves, the editor says so, a save waits, what a visitor sends is not taken and says
// so, the hold ends by itself where its command is killed, and the command is told where the hold is;
// and what a migration step saves at the first build is what the trial proved, and an address that
// goes is held against a version, but not one the version in use no longer makes either. The live
// site's release, record and containers are as they were after each trial. Chromium alone, since the
// editor is proved in every engine elsewhere (ADR 0014). The whole of `konzilo update` is the server
// test's (server/site.test.js).

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dockerOf } from '../src/archive/compose-project.js';
import { TrialFailure } from '../src/update/refusals.js';
import { gitOf } from '../src/update/site-git.js';
import { stepTimes, trialOn } from '../src/update/trial.js';
import { reported } from './lib/editor.js';
import { makeSite, openEditor, signIn } from './lib/site.js';
import { until } from './lib/waits.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const TITLE = 'Golden harbours and the harbour';
const NOTICE = 'Konzilo is being updated.';
// How long the site is given for a build or a page, asked through its containers.
const BUILD = { within: 120_000, every: 300 };

describe('an update\'s trial beside a site in Compose', () => {
  let site;
  let work;
  let token;
  let docker;
  let trial;
  let proven = null;
  // The source file of the article a save changes, by its ID.
  let article;

  const api = async (path, options = {}) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { ...options, headers: { authorization: `token ${token}`, 'content-type': 'application/json' } });
    const said = await answer.text();
    assert.ok(answer.ok, `${path}: ${answer.status} ${said}`);
    return said ? JSON.parse(said) : null;
  };
  const source = () => `/repos/${site.name}/source`;
  const fileOf = async (path) => {
    const { content, sha } = await api(`${source()}/contents/${path}`);
    return { text: Buffer.from(content, 'base64').toString(), sha };
  };
  const addLine = async (line) => {
    const { text, sha } = await fileOf(article);
    return api(`${source()}/contents`, { method: 'POST', body: JSON.stringify({ branch: 'main', message: line, files: [{ operation: 'update', path: article, sha, content: Buffer.from(`${text.trimEnd()}\n\n${line}\n`).toString('base64') }] }) });
  };
  const shows = async (line) => (await (await fetch(`${site.origin.site}/golden-harbours-and-the-harbour/`)).text()).includes(line);
  const record = () => JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
  const idle = () => site.compose('exec', '-T', 'builder', 'sh', '-c', 'test ! -e /control/building && echo idle || true').trim() === 'idle';
  const current = () => site.compose('exec', '-T', 'web', 'readlink', '/srv/site/current').trim();
  // Each container of the site that runs, by its service, and when it was started.
  const running = () => execFileSync('docker', ['ps', '--filter', `label=com.docker.compose.project=${site.project}`, '--format', '{{.Label "com.docker.compose.service"}} {{.ID}}'], { encoding: 'utf8' }).trim().split('\n').sort();
  // Each second an update's hold of the saves stands through, as its files say them (ADR 0013).
  const heldThrough = () => site.compose('exec', '-T', 'web', 'ls', '/srv/backup-control').split('\n').map((name) => /^update-held-(\d+)$/.exec(name)?.[1]).filter(Boolean).map(Number);
  // What of a trial Docker still has: its services' containers, and the one that holds the saves, which
  // is of no service; its volumes, and one by the name JavaScript gives a volume nobody named; and its
  // network.
  const left = () => [
    ...execFileSync('docker', ['ps', '--all', '--filter', `label=com.docker.compose.project=${site.project}`, '--format', '{{.Label "com.docker.compose.service"}} {{.Names}}'], { encoding: 'utf8' }).split('\n').filter((line) => line.startsWith('trial')),
    ...execFileSync('docker', ['ps', '--all', '--filter', `name=^${site.project}-update-hold$`, '--format', '{{.Names}}'], { encoding: 'utf8' }).split('\n').filter(Boolean),
    ...execFileSync('docker', ['volume', 'ls', '--quiet', '--filter', 'name=^undefined$'], { encoding: 'utf8' }).split('\n').filter(Boolean),
    ...['volume', 'network'].flatMap((kind) => execFileSync('docker', [kind, 'ls', '--filter', `label=com.docker.compose.project=${site.project}`, '--format', '{{.Name}}'], { encoding: 'utf8' }).split('\n').filter((name) => /_trial/.test(name))),
  ];
  // The container of the trial's build that runs.
  const trialContainer = () => execFileSync('docker', ['ps', '--quiet', '--filter', `label=com.docker.compose.project=${site.project}`, '--filter', 'label=com.docker.compose.service=trial'], { encoding: 'utf8' }).trim();
  // The site's own Git, and a commit on it with each of `files`, its text by its path, null for one
  // that goes, the folder's files as they were after; and one of `change()` to the file at `path`.
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', ...args], { cwd: site.directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const committedAll = (files) => {
    for (const [path, text] of Object.entries(files)) {
      const file = join(site.directory, path);
      mkdirSync(dirname(file), { recursive: true });
      if (text === null) rmSync(file);
      else writeFileSync(file, text);
    }
    git('add', '--all', '--', ...Object.keys(files));
    git('commit', '--quiet', '--message', `Change ${Object.keys(files).join(', ')}`);
    const commit = git('rev-parse', 'HEAD');
    git('reset', '--quiet', '--hard', 'HEAD~1');
    assert.equal(git('status', '--short'), '');
    return commit;
  };
  const committed = (path, change) => committedAll({ [path]: change(readFileSync(join(site.directory, path), 'utf8')) });
  // A process of its own that does `script` with the site's trial, as `konzilo update` is one.
  const commandOf = (script) => {
    const file = join(work, `command-${process.hrtime.bigint()}.mjs`);
    writeFileSync(file, `import { dockerOf } from ${JSON.stringify(join(core, 'src/archive/compose-project.js'))};
import { trialOn } from ${JSON.stringify(join(core, 'src/update/trial.js'))};
import { gitOf } from ${JSON.stringify(join(core, 'src/update/site-git.js'))};
const folder = ${JSON.stringify(site.directory)};
const docker = dockerOf({ folder });
const trial = trialOn({ folder, current: docker, projectAt: () => docker, git: gitOf(folder) });
${script}`);
    return spawn(process.execPath, [file], { env: site.env, stdio: ['ignore', 'pipe', 'inherit'] });
  };
  const says = (child, words) => new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => String(chunk).includes(words) && resolve());
    child.on('close', () => reject(new Error(`the command ended before it said ${words}`)));
  });

  before(async () => {
    work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-trial-acceptance-')));
    site = await makeSite({ name: `trial-${process.pid}` });
    site.up();
    token = site.state('instance-token');
    docker = dockerOf({ folder: site.directory, env: site.env });
    trial = trialOn({ folder: site.directory, current: docker, projectAt: () => docker, git: gitOf(site.directory) });
    await until('the first build', () => idle() && record().outcome === 'live', { ...BUILD, within: 300_000 });
    [article] = Object.entries(record().posts).find(([, { title }]) => title === TITLE);
  }, { timeout: 1_200_000 });

  after(() => {
    const kept = site?.remove() ?? [];
    rmSync(work, { recursive: true, force: true });
    assert.deepEqual(kept, []);
  });

  test('looks at the room, takes the data\'s steps on a copy, and leaves nothing of either', async () => {
    assert.equal(await trial.room(), null);
    assert.equal(await trial.room({ held: true, laid: true }), null);
    assert.deepEqual(await trial.moves(core), [], 'the same version moves nothing');
    // Another image of Forgejo, though it is the same version, whose migration is therefore run.
    const other = { ...docker, project: () => ({ ...docker.project(), images: { ...docker.project().images, forgejo: 'another' } }) };
    const withForgejo = trialOn({ folder: site.directory, current: docker, projectAt: () => other, git: gitOf(site.directory) });
    assert.deepEqual(await withForgejo.moves(core), []);
    trial.clear();
    assert.deepEqual(left(), []);
  });

  test('says which step failed where one does not hold on a copy of the service\'s data, which stays as it is', async () => {
    const versionTo = (change) => site.compose('exec', '-T', 'editors', 'node', '-e', `const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('/service-data/service.sqlite'); const { user_version } = db.prepare('PRAGMA user_version').get(); ${change} console.log(user_version);`).trim();
    // A data step the live data has been through is taken once more on the copy, where it fails.
    const at = Number(versionTo('db.exec(`PRAGMA user_version = ${user_version - 1}`);'));
    try {
      await assert.rejects(trial.moves(core), (error) => error instanceof TrialFailure && error.worse[0].data === 'service');
      assert.equal(Number(versionTo('')), at - 1, 'the live data as it was');
    } finally {
      versionTo(`db.exec('PRAGMA user_version = ${at}');`);
    }
    assert.deepEqual(left(), []);
  });

  test('builds the site beside itself while a save goes on being published, and hands its pages to the builder, which does not build them again', async (t) => {
    const before = { current: current(), running: running() };
    const times = stepTimes();
    const most = { disk: 0, memory: 0 };
    let copied = 0;
    let watching = true;
    // What the trial takes most of, looked at as it runs.
    const watched = until('the trial\'s end', () => {
      const id = trialContainer();
      if (id) {
        try {
          const [disk, memory] = execFileSync('docker', ['exec', id, 'sh', '-c', 'du -sk /work | cut -f1; awk \'$1 == "anon" { print $2 }\' /sys/fs/cgroup/memory.stat'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').map(Number);
          most.disk = Math.max(most.disk, disk * 1024);
          most.memory = Math.max(most.memory, memory);
        } catch {
          // It ended meanwhile.
        }
      }
      return !watching;
    }, { within: 1_200_000, every: 1000 });
    const line = 'A line saved while the trial runs.';
    let saved = null;
    try {
      await trial.whole(async () => {
        const result = await times.of('trial', () => trial.build(core, { to: null, onCopied: () => {
          copied += 1;
          saved = addLine(line);
        } }));
        proven = result.proven;
        for (const [name, ms] of Object.entries(result.times)) times.add(`trial: ${name}`, ms);
        await saved;
        await until('the page with the save, published by the version in use', () => shows(line), BUILD);
        assert.deepEqual(running(), before.running, 'nothing of the live site was started again');
        await times.of('hand-over', () => trial.handOver(core));
      }, (words) => assert.fail(words));
    } finally {
      watching = false;
      await watched;
    }
    t.diagnostic(`seconds: ${times.said()}; the most disk ${(most.disk / 1e9).toFixed(2)} GB, the most memory ${(most.memory / 1e9).toFixed(2)} GB`);
    assert.equal(copied, 1);
    assert.ok(Object.keys(proven.posts).includes(article), JSON.stringify(proven).slice(0, 300));
    assert.deepEqual(left(), []);

    // Saved since the copy was taken, so that the builder makes its own pages, and loses none.
    site.compose('restart', 'builder');
    await until('the build after the restart', () => idle() && record().outcome === 'live', BUILD);
    assert.deepEqual(await trial.lost(core, proven), []);
    assert.equal(await shows(line), true);

    // With nothing saved since, the builder takes over the pages of a developer's change, which it
    // would else build. The trial has the time and the memory the site gives its builder.
    const given = { limit: '7m', memory: String(2 * 1024 ** 3) };
    const arranged = trialOn({ folder: site.directory, current: { ...docker, project: () => ({ ...docker.project(), builder: given }) }, projectAt: () => docker, git: gitOf(site.directory) });
    const change = committed('src/layouts/Site.astro', (text) => `${text}\n<!-- Changed by its developer. -->\n`);
    let inspected;
    await arranged.whole(async () => {
      assert.equal(await arranged.room(), null);
      ({ proven } = await arranged.build(core, { to: change, onCopied: () => {
        [inspected] = JSON.parse(execFileSync('docker', ['inspect', trialContainer()], { encoding: 'utf8' }));
      } }));
      await arranged.handOver(core);
    }, (words) => assert.fail(words));
    assert.equal(String(inspected.HostConfig.Memory), given.memory);
    assert.ok(inspected.Config.Env.includes('KONZILO_COMMAND_TIME_LIMIT=7m'), inspected.Config.Env.join(' '));
    git('reset', '--quiet', '--hard', change);
    site.compose('restart', 'builder');
    const taken = await until('the build of the trial\'s pages', () => site.compose('exec', '-T', 'builder', 'cat', '/control/build-log.jsonl').trim().split('\n').map((one) => JSON.parse(one)).find((one) => one.trial === 'taken'), BUILD);
    assert.equal(taken.outcome, 'live');
    assert.deepEqual(await trial.lost(core, proven), []);
    assert.equal(await shows(line), true);
    assert.deepEqual(await trial.lost(core, { ...proven, posts: { ...proven.posts, 'articles/gone.md': 'a' } }), ['articles/gone.md is no longer there'], 'and a post the trial proved that is not there is told of');
  });

  test('fails by its own reason with a developer\'s change that refuses a published post, or whose design does not build, or rules the web server refuses, and ends where the backup beside it fails, the live site as it was', async () => {
    const before = { current: current(), running: running(), record: record() };
    const refusing = committed('site-description.json', (text) => {
      const description = JSON.parse(text);
      description.types.article.fields = { ...description.types.article.fields, edition: { label: 'Edition', type: 'string', control: 'text', required: true } };
      return `${JSON.stringify(description, null, 2)}\n`;
    });
    await assert.rejects(trial.whole(() => trial.build(core, { to: refusing }), assert.fail), (error) => {
      assert.ok(error instanceof TrialFailure, error.stack);
      assert.match(error.message, new RegExp(`${article.replace('.', '\\.')}, which the live site shows, is refused: `));
      assert.match(error.message, /Edition|edition/);
      assert.ok(error.worse.some(({ post }) => post?.file === article));
      return true;
    });
    const broken = committed('src/layouts/Site.astro', (text) => `${text}\n{nothingOfThisName.at(0)}\n`);
    await assert.rejects(trial.whole(() => trial.build(core, { to: broken }), assert.fail), (error) => error instanceof TrialFailure && /nothingOfThisName is not defined/.test(error.message));
    // A line that is no rule, put in what the trial's build wrote before the web server reads it.
    const spoiling = { ...docker, startService: (service, ...rest) => {
      if (service === 'web') execFileSync('docker', ['run', '--rm', '--user', '0', '--volume', `${site.project}_trial-work:/trial`, docker.project().images.core, 'sh', '-c', 'echo no_rule_of_this_name >> /trial/public/current/web-rules.caddy']);
      return docker.startService(service, ...rest);
    } };
    const spoilt = trialOn({ folder: site.directory, current: docker, projectAt: () => spoiling, git: gitOf(site.directory) });
    await assert.rejects(spoilt.whole(() => spoilt.build(core, { to: null }), assert.fail), (error) => {
      assert.ok(error instanceof TrialFailure, error.stack);
      assert.deepEqual(error.worse.map((one) => Object.keys(one)), [['rules']]);
      assert.match(error.message, /no_rule_of_this_name/);
      return true;
    });
    const unbacked = new Error('no backup destination took the backup');
    await assert.rejects(trial.whole(() => trial.build(core, { to: null, onCopied: () => Promise.reject(unbacked) }), assert.fail), unbacked);
    assert.deepEqual({ current: current(), running: running(), record: record() }, before);
    assert.deepEqual(left(), []);
    assert.equal(git('status', '--short'), '');
  });

  test('ends by itself, and lets the live site\'s builds go on, where its command is killed, and the next command removes what is left', async () => {
    const command = commandOf('await trial.whole(() => trial.build(\'\', { to: null, onCopied: () => console.log(\'copied\') }), console.error);');
    await says(command, 'copied');
    assert.ok(left().some((one) => one.startsWith('trial ')), left().join(', '));
    command.kill('SIGKILL');
    await until('the end of the trial\'s container', () => !left().some((one) => one.startsWith('trial ')), { ...BUILD, within: 30_000 });
    trial.clear();
    assert.deepEqual(left(), []);
    const line = 'A line saved after the command was killed.';
    await addLine(line);
    await until('the page with the save', () => shows(line), BUILD);
  });

  test('holds what people save and visitors send while an update moves the site\'s data, says so in the editor and to the visitor, and lets go once the command ends, killed or not', async (t) => {
    // What each step took, and how long each push a build read had waited for Forgejo's feed to name it
    // (ADR 0008), so that a run that took longer than the others says where.
    const took = [];
    let since = performance.now();
    const done = (step) => {
      took.push(`${step} ${((performance.now() - since) / 1000).toFixed(1)}`);
      since = performance.now();
    };
    const session = await openEditor('chromium', site);
    try {
      const { page } = session;
      await signIn(session, site);
      await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      const notice = page.locator('.konzilo-updating[role="status"]');
      assert.equal(await notice.textContent(), '');
      const fromThePage = { 'Sec-Fetch-Site': 'same-origin', Origin: site.origin.site };
      const contact = (path, options = {}) => fetch(`${site.origin.site}/_konzilo/forms/contact${path}`, { ...options, headers: { ...fromThePage, ...options.headers } });
      const { token: formToken } = await (await contact('/token', { headers: { Accept: 'application/json' } })).json();
      const send = (accept, message) => contact('', { method: 'POST', headers: { Accept: accept, 'Content-Type': 'application/json' }, body: JSON.stringify({ _page: '/pages/contact/', _website: '', _token: formToken, name: 'Ada Lovelace', email: 'ada@example.com', message, privacy: true }) });
      const service = (path, method = 'GET') => fetch(`${site.origin.admin}${path}`, { method, headers: { authorization: `token ${token}` } });
      const messages = async () => (await (await service('/_konzilo/submissions/contact')).json()).submissions.map(({ fields }) => fields.find(({ name }) => name === 'message').value);

      done('sign-in');
      const hold = await trial.holdSaves();
      // The last second the hold stands through as it was first written.
      const first = Math.max(...heldThrough());
      assert.ok(Number.isFinite(first), 'the web server sees the hold');
      done('hold');
      await notice.getByText(NOTICE).waitFor({ timeout: 15_000 });
      let went = false;
      const line = 'A line saved while the saves are held.';
      const saving = addLine(line).then(() => {
        went = true;
      });
      await until('the hold to go on past the seconds it was first written for', () => Math.min(...heldThrough()) > first, { within: 15_000, every: 250 });
      const refused = await send('application/json', 'Sent while it is held');
      assert.equal(refused.status, 503);
      assert.equal(refused.headers.get('retry-after'), '60');
      const plain = await send('text/html', 'Sent while it is held');
      assert.equal(plain.status, 503);
      assert.match(await plain.text(), /Your message was not sent/);
      const consent = await fetch(`${site.origin.site}/_konzilo/consent`, { method: 'POST', headers: { ...fromThePage, 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal(consent.status, 503);
      assert.equal((await service('/_konzilo/shares', 'POST')).status, 503, 'nor anything the service would write for an editor');
      assert.equal((await service('/_konzilo/submissions/contact')).status, 200, 'what only reads goes on');
      assert.equal(went, false, 'the save waits');
      assert.equal(await hold.broken(), false);
      done('held');
      await hold.end();
      await saving;
      done('save let go');
      await until('the page with the save', () => shows(line), BUILD);
      done('its page');
      await page.waitForFunction(() => document.querySelector('.konzilo-updating').textContent === '', null, { timeout: 15_000 });
      assert.equal((await send('application/json', 'Sent once it is let go')).status, 200);
      assert.deepEqual(await messages(), ['Sent once it is let go']);

      done('notice gone, message sent');
      // The command killed, the hold ends by itself.
      const command = commandOf('await trial.holdSaves(); console.log(\'holds\'); setInterval(() => {}, 1000);');
      await says(command, 'holds');
      await notice.getByText(NOTICE).waitFor({ timeout: 15_000 });
      command.kill('SIGKILL');
      await page.waitForFunction(() => document.querySelector('.konzilo-updating').textContent === '', null, { timeout: 20_000 });
      done('killed hold over');
      const later = 'A line saved after the hold\'s command was killed.';
      await addLine(later);
      done('save');
      await until('the page with the save', () => shows(later), BUILD);
      done('its page');

      // The hold's own container killed, the command is told that a save may have gone through.
      const killed = await trial.holdSaves();
      assert.equal(await killed.broken(), false);
      execFileSync('docker', ['kill', `${site.project}-update-hold`]);
      assert.equal(await killed.broken(), true);
      await killed.end();
      assert.deepEqual(left(), []);
      done('hold whose container is killed');
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] }, 'and the editor, with no save of its own, meets nothing of all this but the notice');
    } finally {
      const named = site.compose('exec', '-T', 'builder', 'cat', '/control/build-log.jsonl').trim().split('\n').flatMap((one) => JSON.parse(one).pushes ?? []).map(({ seen, named: at }) => (at ? ((Date.parse(at) - Date.parse(seen)) / 1000).toFixed(1) : 'none'));
      t.diagnostic(`seconds: ${took.join(', ')}; each push named after ${named.join(', ')}`);
      await session.browser.close();
    }
  });

  test('proves what a migration step saves at the first build, and holds an address that goes against a new version, but not one the version in use no longer makes either', async () => {
    const page = (title, script = '') => `---\nimport Site from '../layouts/Site.astro';\n${script}---\n<Site title="${title}"><h1>${title}</h1></Site>\n`;
    const change = committedAll({
      'migrations/0001-mark.js': 'export const posts = { article: ({ data, body }) => ({ data: { ...data, eyebrow: data.eyebrow ?? \'Marked\' }, body }) };\n',
      'src/pages/timetable.astro': page('Timetable'),
      // A page each build makes at another address, by the clock.
      'src/pages/made-[moment].astro': page('Made', 'export const getStaticPaths = () => [{ params: { moment: String(Date.now()) } }];\n'),
    });
    let marked;
    await trial.whole(async () => {
      ({ proven: marked } = await trial.build(core, { to: change }));
      await trial.handOver(core);
    }, (words) => assert.fail(words));
    const stepped = Object.entries(marked.steps ?? {}).find(([path]) => path.startsWith('articles/'));
    assert.ok(stepped, `the step changes an article: ${JSON.stringify(marked.steps)}`);
    git('reset', '--quiet', '--hard', change);
    site.compose('restart', 'builder');
    await until('the build of what the step saved', () => idle() && record().outcome === 'live' && record().source !== marked.source, { ...BUILD, within: 300_000 });
    const saved = await fileOf(stepped[0]);
    assert.match(saved.text, /^eyebrow: "?Marked/m);
    assert.equal(saved.sha, stepped[1], 'as the trial had it');
    // That a post is gone is told of only where the source is the trial's with the step's save on top.
    assert.deepEqual(await trial.lost(core, marked), []);
    assert.deepEqual(await trial.lost(core, { ...marked, posts: { ...marked.posts, 'articles/gone.md': 'a' } }), ['articles/gone.md is no longer there']);
    assert.equal((await fetch(`${site.origin.site}/timetable/`)).status, 200);

    const before = { current: current(), running: running(), record: record() };
    const said = [];
    const redirecting = committedAll({ 'src/pages/timetable.astro': '---\nreturn Astro.redirect(\'/\');\n---\n' });
    const passed = await trial.whole(() => trial.build(core, { to: redirecting, log: (words) => said.push(words) }), assert.fail);
    assert.deepEqual([passed.worse, passed.made], [[], null]);
    assert.match(said.join('\n'), /^an address the live site answers has no page in the trial, so the version in use builds a copy of the site too/m);
    const without = committedAll({ 'src/pages/timetable.astro': null });
    await assert.rejects(trial.whole(() => trial.build(core, { to: without }), assert.fail), (error) => {
      assert.ok(error instanceof TrialFailure, error.stack);
      assert.deepEqual(error.worse, [{ addresses: ['/timetable/'] }]);
      return true;
    });
    assert.deepEqual({ current: current(), running: running(), record: record() }, before);
    assert.deepEqual(left(), []);
  });
});
