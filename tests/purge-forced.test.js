// A purge's one push by force to a source whose `main` Forgejo lets nobody push by force (ADR 0078):
// it holds what people save, lifts the rule for that push alone, puts it back whatever happens, and
// then sees to it that `main` stands where the purge put it or goes on from there, whatever was
// pushed meanwhile; and a purge stopped in the middle puts both right as its program starts again.
// Git's own hook stands in for Forgejo's rule, in repositories that stand in for its own.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';

import { savesHeldIn } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { isUnfinished, progressOf, purgeControl } from '../src/purge/control.js';
import { forgejoPurge, mainKept } from '../src/purge/forgejo.js';
import { heldWhile } from '../src/purge/hold.js';
import { pushSource, ruleOfMain } from '../src/purge/lifted.js';
import { PURGES_BRANCH } from '../src/purge/record.js';
import { cloned, cloneOf, everyPath, fileAt, remote } from './lib/repositories.js';

const folders = [];
// The purges stopped midway, each ended before its folder goes, since one that waits still holds the
// saves there, and would make the folder again.
const stopped = [];
after(async () => {
  for (const end of stopped) await end();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});
const newFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-purge-forced-${process.pid}-`));
  folders.push(folder);
  return folder;
};

// Each test has a site of its own, and spends its time on Git's processes.
const SIDE_BY_SIDE = { concurrency: 4 };

const PATH = 'articles/aaaaaaaaaaaa.md';
const REQUEST = { id: 'p-1', path: PATH, collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna Admin' }, at: '2026-11-26T10:00:00Z' };
const SETTINGS = 'settings.json';

// A push by force to `main`, or its deletion, is refused while the file beside the hook is there, as
// by Forgejo's rule, which holds for every account.
const HOOK = `#!/bin/sh
[ -e "$GIT_DIR/kept" ] || exit 0
while read -r old new ref; do
  [ "$ref" = refs/heads/main ] || continue
  case "$old" in *[!0]*) git merge-base --is-ancestor "$old" "$new" || { echo "branch main is protected from force push" >&2; exit 1; } ;; esac
done
`;

// The site's Forgejo, whose source holds an Admin's settings, changed once, and a post that was made
// and deleted. `on`: what happens just before Forgejo answers a call, by what is asked of it, as
// `lift`, `put back` and `look`, once the call has done what it does.
let saved = null;
function savedOnce() {
  const source = remote();
  const content = remote();
  const old = source.save({ files: { [SETTINGS]: 'old\n', [PATH]: 'The secret.\n' } });
  source.save({ files: { [SETTINGS]: 'new\n' } });
  const deleted = source.save({ files: { [PATH]: null } });
  content.save({ files: { 'a.txt': 'a\n' }, message: `Publish ${deleted.slice(0, 12)}` });
  return { source, content, old, deleted };
}
function site() {
  const forgejo = newFolder();
  mkdirSync(join(forgejo, 'org'));
  saved ??= savedOnce();
  const { old, deleted } = saved;
  const source = saved.source.copy();
  const content = saved.content.copy();
  symlinkSync(source.bare, join(forgejo, 'org', 'source.git'));
  symlinkSync(content.bare, join(forgejo, 'org', 'content.git'));
  const kept = join(source.bare, 'kept');
  writeFileSync(join(source.bare, 'hooks', 'pre-receive'), HOOK);
  chmodSync(join(source.bare, 'hooks', 'pre-receive'), 0o755);
  const ours = { rule_name: 'main', enable_push: true, enable_push_whitelist: false };
  writeFileSync(kept, JSON.stringify(ours));
  const ruleNow = () => (existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) : null);
  const did = [];
  const on = {};
  const get = async (url, { method = 'GET', body: sent } = {}) => {
    const { pathname } = new URL(url.slice(url.indexOf('/api/v1/')), 'http://forgejo');
    const answer = (status, body = {}) => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0), text: async () => JSON.stringify(body) });
    if (pathname.endsWith('/activities/feeds')) return answer(200, []);
    if (pathname.includes('/git/commits/')) return answer(404);
    if (pathname.startsWith('/api/v1/admin/cron/')) return answer(204);
    if (pathname.endsWith('/branches/main')) return answer(200, { name: 'main', protected: existsSync(kept) || Boolean(on.otherRule), effective_branch_protection_name: existsSync(kept) ? 'main' : on.otherRule ?? '' });
    if (pathname.endsWith('/branch_protections') && method === 'GET') return answer(200, [ruleNow(), on.otherRule && { rule_name: on.otherRule }].filter(Boolean));
    if (on.otherRule && pathname.endsWith(`/branch_protections/${encodeURIComponent(on.otherRule)}`) && method === 'DELETE') {
      did.push(`lift ${on.otherRule}`);
      delete on.otherRule;
      return answer(204);
    }
    if (pathname.endsWith('/branch_protections') && method === 'POST' && JSON.parse(sent).rule_name !== 'main') {
      on.otherRule = JSON.parse(sent).rule_name;
      did.push(`put back ${on.otherRule}`);
      return answer(201, JSON.parse(sent));
    }
    if (pathname.endsWith('/branch_protections/main') && method === 'DELETE') {
      did.push('lift');
      rmSync(kept, { force: true });
      await on.lift?.();
      return answer(204);
    }
    if (pathname.endsWith('/branch_protections') && method === 'POST') {
      // What came before Forgejo has the rule again.
      const refused = await on.putBack?.(JSON.parse(sent));
      if (refused) return answer(refused);
      did.push('put back');
      writeFileSync(kept, sent);
      return answer(201, JSON.parse(sent));
    }
    throw new Error(`nothing to say of ${method} ${pathname}`);
  };
  // An Editor's push of an older commit over `main`, by force: whether Forgejo took it.
  const force = (commit = old) => {
    try {
      source.git('push', '--quiet', '--force', 'origin', `${commit}:refs/heads/main`);
      return true;
    } catch {
      return false;
    }
  };
  // Forgejo's repositories out of Git's reach, and back.
  const away = (name) => {
    const at = join(forgejo, 'org', `${name}.git`);
    renameSync(at, `${at}.away`);
    return () => renameSync(`${at}.away`, at);
  };
  return { forgejo, source, content, get, did, on, old, deleted, force, away, ruleNow, setRule: (rule) => (rule === null ? rmSync(kept) : writeFileSync(kept, JSON.stringify(rule))), isKept: () => existsSync(kept) };
}

const parts = () => {
  const folder = newFolder();
  return { work: join(folder, 'work'), holds: join(folder, 'holds'), shared: purgeControl(join(folder, 'purge-control')) };
};
const givenOf = ({ forgejo, get }, { work, holds }, more = {}) => ({ forgejo, repository: 'org/source', token: 't', work, holds, get, sleep: async () => {}, warn: () => {}, ...more });
// The builds of a site, built last by the version `version` as that started, and not since where `since` is false.
const builtBy = ({ work }, { version = '9.9.9', since = true } = {}) => {
  const control = buildControl(join(work, '..', 'control'));
  control.noteStart(60_000, version);
  control.writeRecord({ at: new Date(Date.now() + (since ? 1000 : -60_000)).toISOString(), outcome: 'live' });
  return control;
};
const anew = (shared) => progressOf(shared, { id: REQUEST.id, request: REQUEST, steps: [] });
const purged = (one) => {
  const fresh = cloned(one.source.bare);
  return { settings: fileAt(fresh, 'main', SETTINGS), entry: everyPath(fresh).has(PATH), head: fresh('rev-parse', 'main'), recorded: fresh('for-each-ref', `refs/heads/${PURGES_BRANCH}`) !== '' };
};

describe('a purge\'s push to a main nobody may push to by force', SIDE_BY_SIDE, () => {
  test('is made with the rule lifted for it alone, which is back once it is made', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    assert.equal(one.force(), false, 'nobody forces it before');
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    assert.deepEqual(one.did, ['lift', 'put back']);
    const { settings, entry, recorded } = purged(one);
    assert.deepEqual({ settings, entry, recorded }, { settings: 'new', entry: false, recorded: true });
    assert.equal(one.force(), false, 'nor after');
  });

  test('is made while what people save is held, from before the rule is lifted until it is back, once what was on its way has ended', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    const seen = [];
    const slept = [];
    one.on.lift = () => void seen.push(['lift', savesHeldIn(rest.holds), slept.length > 0]);
    one.on.putBack = () => void seen.push(['put back', savesHeldIn(rest.holds), slept.length > 0]);
    await forgejoPurge(givenOf(one, rest, { sleep: async (ms) => void slept.push(ms) }))(REQUEST, anew(shared));
    assert.deepEqual(seen, [['lift', true, true], ['put back', true, true]]);
    assert.ok(slept[0] >= 3000, 'a save let through before the hold is given time to end');
    assert.deepEqual(readdirSync(rest.holds), [], 'and lets them go after');
  });

  test('goes over a push by force that came first while the rule was lifted, and keeps the newest version', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.on.lift = () => {
      delete one.on.lift;
      assert.equal(one.force(), true, 'the rule is lifted');
    };
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    const { settings, entry, recorded } = purged(one);
    assert.deepEqual({ settings, entry, recorded }, { settings: 'new', entry: false, recorded: true });
    assert.equal(one.isKept(), true);
  });

  test('goes over one that came after the purge\'s own push, before the rule was back', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.on.putBack = () => {
      delete one.on.putBack;
      assert.equal(one.force(), true, 'the rule is not back yet');
    };
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    const { settings, entry } = purged(one);
    assert.deepEqual({ settings, entry }, { settings: 'new', entry: false });
    assert.equal(one.isKept(), true);
  });

  test('keeps an ordinary save that came while the rule was lifted, before its push and after', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.on.lift = () => {
      delete one.on.lift;
      one.source.save({ files: { 'articles/first.md': 'First.\n' } });
    };
    one.on.putBack = () => {
      if (one.did.filter((step) => step === 'lift').length < 2) return;
      delete one.on.putBack;
      one.source.git('fetch', '--quiet', 'origin');
      one.source.git('reset', '--quiet', '--hard', 'origin/main');
      one.source.save({ files: { 'articles/second.md': 'Second.\n' } });
    };
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    const fresh = cloned(one.source.bare);
    assert.equal(fileAt(fresh, 'main', 'articles/first.md'), 'First.');
    assert.equal(fileAt(fresh, 'main', 'articles/second.md'), 'Second.');
    assert.equal(purged(one).entry, false);
  });

  test('lifts no rule where a save came while it rewrote the history, and starts again from that save', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    let late = false;
    const get = async (url, options) => {
      if (!late && url.includes('/activities/feeds')) {
        late = true;
        one.source.save({ files: { 'articles/late.md': 'Late.\n' } });
      }
      return one.get(url, options);
    };
    await forgejoPurge({ ...givenOf(one, rest), get })(REQUEST, anew(shared));
    assert.deepEqual(one.did, ['lift', 'put back'], 'once, for the push that could be made');
    assert.equal(fileAt(cloned(one.source.bare), 'main', 'articles/late.md'), 'Late.');
  });

  test('puts the rule back however often Forgejo does not answer', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    let left = 30;
    one.on.putBack = () => {
      left -= 1;
      if (left === 20) throw new TypeError('fetch failed');
      return left > 0 ? 500 : null;
    };
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    assert.equal(one.isKept(), true);
    assert.equal(purged(one).entry, false);
  });

  test('puts the rule back where its push is refused, and changes nothing', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    writeFileSync(join(one.source.bare, 'hooks', 'update'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    await assert.rejects(forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared)));
    assert.equal(one.isKept(), true);
    assert.equal(purged(one).head, one.deleted);
  });
});

describe('a purge stopped while the rule was lifted', SIDE_BY_SIDE, () => {
  // The program is gone at `moment`, `lift` or `put back`: nothing it was to do after is done.
  const stoppedAt = async (one, { shared, ...rest }, moment) => {
    const gone = new Error('the program is gone');
    let is = false;
    one.on[moment === 'lift' ? 'lift' : 'putBack'] = () => {
      is = true;
      throw gone;
    };
    const get = async (url, options) => {
      if (is) throw gone;
      return one.get(url, options);
    };
    // Whoever is gone tries nothing again.
    let end;
    const ends = new Promise((_, failed) => { end = () => failed(gone); });
    const sleep = async () => {
      if (is) await ends;
    };
    const running = forgejoPurge({ ...givenOf(one, rest), get, sleep })(REQUEST, anew(shared));
    running.catch(() => {});
    ends.catch(() => {});
    stopped.push(async () => {
      end();
      await running.catch(() => {});
    });
    while (!is) await new Promise((go) => setTimeout(go, 5));
    await new Promise((go) => setTimeout(go, 300));
    for (const when of Object.keys(one.on)) delete one.on[when];
    assert.equal(one.isKept(), false, 'the rule is left lifted');
  };
  const mend = (one, { shared, ...rest }) => mainKept({ ...givenOf(one, rest), control: builtBy(rest), get: (url, options) => one.get(url, options) })(shared.progress() && progressOf(shared, shared.progress()));

  for (const [moment, what] of [['lift', 'before its push'], ['put back', 'after its push']]) {
    test(`${what}, has the rule put back as its program starts, and main brought back from an older commit pushed over it`, async () => {
      const one = site();
      const both = parts();
      await stoppedAt(one, both, moment);
      assert.equal(one.force(), true);
      await mend(one, both);
      assert.equal(one.isKept(), true);
      const { settings, recorded } = purged(one);
      assert.deepEqual({ settings, recorded }, { settings: 'new', recorded: moment !== 'lift' });
      assert.equal(one.force(), false);

      // And the purge goes on from there.
      const { shared, ...rest } = both;
      await forgejoPurge(givenOf(one, rest))(REQUEST, progressOf(shared, shared.progress()));
      assert.equal(purged(one).entry, false);
      assert.equal(purged(one).settings, 'new');
    });
  }

  // Git makes a lock beside each file it is to write, by the file's name with `.lock`, and one that is
  // killed leaves it: every later one then refuses.
  const lockIn = (clone) => {
    const files = readdirSync(clone, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).filter((file) => !/\/objects\/[0-9a-f]{2}\//.test(file));
    const momentary = ['packed-refs.lock', 'packed-refs.new', 'shallow.lock', 'gc.pid.lock', 'refs/remotes/origin/main.lock', 'objects/maintenance.lock'].map((name) => join(clone, name));
    for (const lock of [...files.map((file) => `${file}.lock`), ...momentary]) {
      mkdirSync(dirname(lock), { recursive: true });
      writeFileSync(lock, '');
    }
  };
  const locksOf = (clone) => (existsSync(clone) ? readdirSync(clone, { recursive: true }).filter((name) => /\.lock$|packed-refs\.new$/.test(name)) : []);
  for (const [moment, seen] of [['lift', true], ['lift', false], ['put back', true], ['put back', false]]) {
    test(`with Git killed too, ${moment === 'lift' ? 'before' : 'after'} its push, is finished though every lock Git takes lies in its clones, ${seen ? 'once its program has seen to it' : 'also where an Admin finishes it first'}`, async () => {
      const one = site();
      const both = parts();
      await stoppedAt(one, both, moment);
      const clones = ['source', 'content'].map((name) => join(both.work, REQUEST.id, `${name}.git`));
      clones.forEach(lockIn);
      assert.ok(locksOf(clones[0]).length > 8);
      if (seen) {
        await mend(one, both);
        assert.deepEqual([one.isKept(), locksOf(clones[0])], [true, []]);
      }
      const { shared, ...rest } = both;
      await forgejoPurge(givenOf(one, rest))(REQUEST, progressOf(shared, shared.progress()));
      assert.deepEqual([purged(one).entry, purged(one).settings, one.isKept()], [false, 'new', true]);
      assert.equal(cloned(one.content.bare)('rev-parse', 'main'), shared.progress().planned.after.content);
    });
  }
});

describe('a purge\'s push, where Forgejo answers late, with an error or not at all', SIDE_BY_SIDE, () => {
  // Forgejo's source is out of reach from when the rule is put back, until it has been waited for
  // `waits` times, or for good.
  const outOfReach = (one, waits = Infinity) => {
    let back = null;
    let waited = 0;
    one.on.putBack = () => {
      delete one.on.putBack;
      back = one.away('source');
    };
    const returns = () => {
      back?.();
      back = null;
    };
    return { returns, sleep: async () => {
      if (back !== null && (waited += 1) >= waits) returns();
    } };
  };

  test('is told as made once it is, though Forgejo does not say for a while where main stands', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    const { sleep } = outOfReach(one, 3);
    await forgejoPurge(givenOf(one, rest, { sleep }))(REQUEST, anew(shared));
    assert.equal(purged(one).entry, false);
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected', 'archives', 'log']);
    assert.equal(isUnfinished({ ...shared.progress(), steps: [] }), false, 'and nothing is left of the lifting');
  });

  test('is noted as soon as it has ended, before anything else is asked, so that nothing Forgejo answers after can have it told as not made', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    const { sleep, returns } = outOfReach(one);
    await assert.rejects(forgejoPurge(givenOf(one, rest, { sleep }))(REQUEST, anew(shared)));
    assert.ok(shared.progress().steps.includes('source'));
    returns();
    await forgejoPurge(givenOf(one, rest))(REQUEST, progressOf(shared, shared.progress()));
    assert.equal(purged(one).entry, false);
    assert.equal(shared.progress().steps.at(-1), 'log', 'finished from there');
  });

  test('keeps the purge to be finished where its push failed and Forgejo never says whether it was made, and finishes it either way', async () => {
    for (const made of [false, true]) {
      const one = site();
      const { shared, ...rest } = parts();
      const folder = join(rest.work, REQUEST.id);
      const { sleep, returns } = outOfReach(one);
      // A push whose answer is lost, once Forgejo has taken it, as what takes it is ended there, or before.
      const hook = join(one.source.bare, 'hooks', made ? 'post-receive' : 'update');
      writeFileSync(hook, made ? '#!/bin/sh\nkill -9 $PPID\n' : '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      await assert.rejects(forgejoPurge(givenOf(one, rest, { sleep }))(REQUEST, anew(shared)));
      assert.deepEqual(shared.progress().steps, ['planned']);
      assert.equal(isUnfinished(shared.progress()), true, 'told as unfinished, not as failed');
      assert.ok(existsSync(join(folder, 'content.git')), 'with its clones');
      rmSync(hook);
      returns();
      assert.equal(purged(one).entry, !made);
      await forgejoPurge(givenOf(one, rest))(REQUEST, progressOf(shared, shared.progress()));
      assert.equal(purged(one).entry, false);
      assert.equal(purged(one).settings, 'new');
      assert.equal(shared.progress().steps.at(-1), 'log');
    }
  });

  test('lets the saves go after some minutes, whatever it still waits for', async () => {
    const { holds } = parts();
    let go;
    const said = [];
    const held = heldWhile(holds, () => new Promise((end) => { go = end; }), { atMost: 60, warn: (line) => said.push(line) });
    assert.equal(savesHeldIn(holds), true);
    await new Promise((end) => setTimeout(end, 700));
    assert.equal(savesHeldIn(holds), false);
    assert.equal(said.length, 1);
    go('done');
    assert.equal(await held, 'done');
  });

  for (const [how, answer] of [['refuses the rule', () => 403], ['takes the question and never answers', () => new Promise(() => {})]]) {
    test(`gives up on the rule after some minutes where Forgejo ${how}, the purge unfinished, and it is put back and the purge finished once Forgejo takes it`, async () => {
      const one = site();
      const { shared, ...rest } = parts();
      one.on.putBack = answer;
      let time = Date.now();
      const said = [];
      // Each wait passes at once, and so does the time an ask is given.
      const given = givenOf(one, rest, { now: () => time, sleep: async (ms) => void (time += ms), askWithin: 5, warn: (line) => said.push(line) });
      await assert.rejects(forgejoPurge(given)(REQUEST, anew(shared)), /rule/);
      assert.ok(time - Date.now() < 30 * 60_000);
      assert.ok(said.length > 0 && said.length < 20);
      assert.equal(isUnfinished(shared.progress()), true);
      assert.deepEqual(readdirSync(rest.holds), []);

      const keeps = mainKept({ ...given, control: builtBy(rest) });
      await assert.rejects(keeps(progressOf(shared, shared.progress())), /rule/);
      delete one.on.putBack;
      assert.equal(one.force(), true, 'by whoever may write, as long as Forgejo does not take the rule');
      await keeps(progressOf(shared, shared.progress()));
      assert.equal(one.isKept(), true);
      assert.deepEqual({ settings: purged(one).settings, entry: purged(one).entry }, { settings: 'new', entry: false });
      await forgejoPurge(givenOf(one, rest))(REQUEST, progressOf(shared, shared.progress()));
      assert.equal(shared.progress().steps.at(-1), 'log');
    });
  }

  test('ends a push Forgejo never answers, and says so', async () => {
    const one = site();
    const { git } = cloneOf(one.source.bare);
    writeFileSync(join(one.source.bare, 'hooks', 'update'), '#!/bin/sh\nsleep 5\n', { mode: 0o755 });
    await git(['fetch', '--quiet', 'origin', 'main']);
    const from = Date.now();
    await assert.rejects(git(['push', '--quiet', 'origin', 'FETCH_HEAD:refs/heads/other'], { within: 200 }), /push.*0\.2 s/);
    assert.ok(Date.now() - from < 3000);
  });
});

// A push Forgejo had in hand as the purge gave up on it, and makes later still.
test('a purge\'s push that is made after the purge has given up on it is found by the next attempt, which goes on from it', async () => {
  const one = site();
  const { shared, ...rest } = parts();
  const hook = join(one.source.bare, 'hooks', 'pre-receive');
  const before = readFileSync(hook, 'utf8');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n');
  let late = false;
  const control = { ...shared, writeProgress: (progress) => {
    shared.writeProgress(progress);
    if (late || progress.lifting !== null || progress.planned === undefined || !one.did.includes('put back')) return;
    late = true;
    rmSync(hook);
    const { after: to } = progress.planned;
    execFileSync('git', ['push', '--quiet', '--force', 'origin', `${to.source}:refs/heads/main`, `${to.record}:refs/heads/${PURGES_BRANCH}`], { cwd: join(rest.work, 'p-1', 'source.git'), env: { PATH: process.env.PATH, HOME: rest.work } });
    writeFileSync(hook, before);
    chmodSync(hook, 0o755);
  } };
  one.content.save({ files: { 'late.md': 'The secret.\n' } });
  await forgejoPurge(givenOf(one, rest))(REQUEST, progressOf(control, { id: 'p-1', request: REQUEST, steps: [] }));
  assert.equal(late, true);
  assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected', 'archives', 'log']);
  assert.deepEqual([purged(one).entry, cloned(one.content.bare)('rev-parse', 'main')], [false, shared.progress().planned.after.content]);
});

describe('the rule of main that stands as a purge comes', SIDE_BY_SIDE, () => {
  const THEIRS = { rule_name: 'main', enable_push: true, enable_push_whitelist: true, push_whitelist_usernames: ['ebba', 'konzilo'], protected_file_patterns: 'settings.json', required_approvals: 1 };

  test('is put back as it was, where whoever runs the server made it', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.setRule({ branch_name: 'main', ...THEIRS, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' });
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    assert.deepEqual(one.ruleNow(), THEIRS);
  });

  test('gives way to the seed\'s where Forgejo no longer takes it as it was, as where it names somebody who has gone', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.setRule(THEIRS);
    one.on.putBack = (sent) => (sent.enable_push_whitelist ? 422 : null);
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    assert.deepEqual(one.ruleNow(), { rule_name: 'main', enable_push: true, enable_push_whitelist: false });
  });

  test('is made by no purge where none stood, as before an update has passed', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.setRule(null);
    await forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared));
    assert.equal(purged(one).entry, false);
    assert.equal(one.isKept(), false);
    assert.deepEqual(one.did, []);
  });

  test('has another that holds for main too lifted with it, and put back, where the purge is made again at a restore, as no one can take it away before the site opens', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.on.otherRule = 'ma*';
    await forgejoPurge(givenOf(one, rest, { again: true }))(REQUEST, anew(shared));
    assert.deepEqual(one.did, ['lift', 'lift ma*', 'put back ma*', 'put back']);
    assert.deepEqual([one.on.otherRule, one.isKept(), purged(one).entry], ['ma*', true, false]);
  });

  test('refuses the purge at once, by its name, where it is another that holds for main too, by a pattern', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.on.otherRule = 'ma*';
    await assert.rejects(forgejoPurge(givenOf(one, rest))(REQUEST, anew(shared)), (error) => error.reason === 'protected' && /ma\*/.test(error.message));
    assert.deepEqual(one.did, ['lift', 'put back'], 'once');
    assert.equal(purged(one).head, one.deleted);
    assert.equal(isUnfinished(shared.progress()), false);
  });
});

describe('the rule of main, which the purge\'s program makes once an update has passed', SIDE_BY_SIDE, () => {
  const VERSION = '9.9.9';
  const AFTER = 10 * 60_000;
  // A site that an earlier version ran, whose main has no rule, and what the program sees to between
  // purges, looked at after `ms`.
  const looked = (control, one, both) => {
    let time = Date.now();
    const keeps = mainKept({ ...givenOf(one, both), control, version: VERSION, now: () => time });
    return async (ms = 0) => {
      time += ms;
      await keeps(null);
      return one.isKept();
    };
  };
  const unruled = () => {
    const one = site();
    one.setRule(null);
    return { one, both: parts() };
  };

  test('is made ten minutes after no update claims the builds and this version has built the site, and not before', async () => {
    const { one, both } = unruled();
    const control = builtBy(both, { version: VERSION });
    const claim = control.beginUpdate();
    const look = looked(control, one, both);
    assert.equal(await look(), false);
    assert.equal(await look(60 * 60_000), false, 'however long the update takes');
    claim.release();
    assert.equal(await look(), false);
    assert.equal(await look(AFTER - 1000), false);
    assert.equal(await look(1000), true);
  });

  test('waits anew where an update claims the builds again meanwhile', async () => {
    const { one, both } = unruled();
    const control = builtBy(both, { version: VERSION });
    const look = looked(control, one, both);
    assert.equal(await look(), false);
    const claim = control.beginUpdate();
    assert.equal(await look(AFTER), false);
    claim.release();
    assert.equal(await look(), false);
    assert.equal(await look(AFTER), true);
  });

  for (const [how, given] of [['another version was the last to start building', { version: '9.9.8' }], ['this version has not built it yet, as where its update was stopped', { version: VERSION, since: false }]]) {
    test(`is not made where ${how}`, async () => {
      const { one, both } = unruled();
      const look = looked(builtBy(both, given), one, both);
      await look();
      assert.equal(await look(24 * AFTER), false);
      builtBy(both, { version: VERSION });
      await look();
      assert.equal(await look(AFTER), true, 'and is once it has');
    });
  }

  test('is asked for again where Forgejo does not take it', async () => {
    const { one, both } = unruled();
    const look = looked(builtBy(both, { version: VERSION }), one, both);
    await look();
    one.on.putBack = () => 500;
    await assert.rejects(look(AFTER));
    delete one.on.putBack;
    assert.equal(await look(), true);
  });

  test('leaves one that stands as it is, and does not look again once it has seen one', async () => {
    const one = site();
    const both = parts();
    const look = looked(builtBy(both, { version: VERSION }), one, both);
    await look();
    assert.equal(await look(AFTER), true);
    one.setRule(null);
    assert.equal(await look(AFTER), false, 'whoever runs the server took it away since');
    assert.deepEqual(one.did, []);
  });
});
