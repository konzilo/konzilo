// A purge's one push by force to a source whose `main` Forgejo lets nobody push by force (ADR 0078):
// it holds what people save, lifts the rule for that push alone, puts it back whatever happens, and
// then sees to it that `main` stands where the purge put it or goes on from there, whatever was
// pushed meanwhile; and a purge stopped in the middle puts both right as its program starts again.
// Git's own hook stands in for Forgejo's rule, in repositories that stand in for its own.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { savesHeldIn } from '../src/backup/marks.js';
import { progressOf, purgeControl } from '../src/purge/control.js';
import { forgejoPurge, mendAfterStop } from '../src/purge/forgejo.js';
import { PURGES_BRANCH } from '../src/purge/record.js';
import { cloned, everyPath, fileAt, remote } from './lib/repositories.js';

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});
const newFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-purge-forced-${process.pid}-`));
  folders.push(folder);
  return folder;
};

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
function site() {
  const forgejo = newFolder();
  mkdirSync(join(forgejo, 'org'));
  const source = remote();
  const content = remote();
  symlinkSync(source.bare, join(forgejo, 'org', 'source.git'));
  symlinkSync(content.bare, join(forgejo, 'org', 'content.git'));
  const old = source.save({ files: { [SETTINGS]: 'old\n', [PATH]: 'The secret.\n' } });
  source.save({ files: { [SETTINGS]: 'new\n' } });
  const deleted = source.save({ files: { [PATH]: null } });
  content.save({ files: { 'a.txt': 'a\n' }, message: `Publish ${deleted.slice(0, 12)}` });
  const kept = join(source.bare, 'kept');
  writeFileSync(join(source.bare, 'hooks', 'pre-receive'), HOOK);
  chmodSync(join(source.bare, 'hooks', 'pre-receive'), 0o755);
  writeFileSync(kept, '');
  const did = [];
  const on = {};
  const get = async (url, { method = 'GET' } = {}) => {
    const { pathname } = new URL(url.slice(url.indexOf('/api/v1/')), 'http://forgejo');
    const answer = (status, body = {}) => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0), text: async () => JSON.stringify(body) });
    if (pathname.endsWith('/activities/feeds')) return answer(200, []);
    if (pathname.includes('/git/commits/')) return answer(404);
    if (pathname.startsWith('/api/v1/admin/cron/')) return answer(204);
    if (pathname.endsWith('/branch_protections') && method === 'GET') return answer(200, existsSync(kept) ? [{ rule_name: 'main', enable_push: true, enable_push_whitelist: false }] : []);
    if (pathname.endsWith('/branch_protections/main') && method === 'DELETE') {
      did.push('lift');
      rmSync(kept, { force: true });
      await on.lift?.();
      return answer(204);
    }
    if (pathname.endsWith('/branch_protections') && method === 'POST') {
      // What came before Forgejo has the rule again.
      const refused = await on.putBack?.();
      if (refused) return answer(refused);
      did.push('put back');
      writeFileSync(kept, '');
      return answer(201, {});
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
  return { forgejo, source, content, get, did, on, old, deleted, force, isKept: () => existsSync(kept) };
}

const parts = () => {
  const folder = newFolder();
  return { work: join(folder, 'work'), holds: join(folder, 'holds'), shared: purgeControl(join(folder, 'purge-control')) };
};
const givenOf = ({ forgejo, get }, { work, holds }, more = {}) => ({ forgejo, repository: 'org/source', token: 't', work, holds, get, sleep: async () => {}, warn: () => {}, ...more });
const anew = (shared) => progressOf(shared, { id: REQUEST.id, request: REQUEST, steps: [] });
const purged = (one) => {
  const fresh = cloned(one.source.bare);
  return { settings: fileAt(fresh, 'main', SETTINGS), entry: everyPath(fresh).has(PATH), head: fresh('rev-parse', 'main'), recorded: fresh('for-each-ref', `refs/heads/${PURGES_BRANCH}`) !== '' };
};

describe('a purge\'s push to a main nobody may push to by force', () => {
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

describe('a purge stopped while the rule was lifted', () => {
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
    const sleep = async () => {
      if (is) await new Promise(() => {});
    };
    const running = forgejoPurge({ ...givenOf(one, rest), get, sleep })(REQUEST, anew(shared));
    running.catch(() => {});
    while (!is) await new Promise((go) => setTimeout(go, 5));
    await new Promise((go) => setTimeout(go, 300));
    one.on = {};
    assert.equal(one.isKept(), false, 'the rule is left lifted');
  };
  const mend = (one, { shared, ...rest }) => mendAfterStop({ ...givenOf(one, rest), get: (url, options) => one.get(url, options) })(shared.progress());

  for (const [moment, what] of [['lift', 'before its push'], ['put back', 'after its push']]) {
    test(`${what}, has the rule put back as its program starts, and main brought back from an older commit pushed over it`, async () => {
      const one = site();
      const both = parts();
      await stoppedAt({ ...one, get on() { return one.on; }, set on(value) { for (const key of Object.keys(one.on)) delete one.on[key]; Object.assign(one.on, value); } }, both, moment);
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

  test('has the rule put back as the program starts, where no purge is at hand', async () => {
    const one = site();
    const both = parts();
    rmSync(join(one.source.bare, 'kept'));
    await mend(one, both);
    assert.equal(one.isKept(), true);
    assert.equal(purged(one).head, one.deleted, 'and main left as it stands');
  });

  test('waits for a Forgejo that does not answer yet, as after the machine started', async () => {
    const one = site();
    const { work, holds } = parts();
    rmSync(join(one.source.bare, 'kept'));
    let asked = 0;
    await mendAfterStop({ ...givenOf(one, { work, holds }), get: async (url, options) => {
      asked += 1;
      if (asked < 5) throw new TypeError('fetch failed');
      return one.get(url, options);
    } })(null);
    assert.equal(one.isKept(), true);
  });
});
