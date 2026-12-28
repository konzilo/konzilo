// The purge's program (ADR 0078): it takes the purge the service asks for, holds the builds back
// while it runs, once a build that runs has ended, says how it stands, and asks for a build once it
// is done, so that the release in use holds nothing of what it purged.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { collectionFor, collectionMark } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';
import { PurgeRefusal } from '../src/purge/histories.js';
import { purgeOnRequest } from '../src/purge/program.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-purge-program-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
let count = 0;
// The folder the program shares with the builder and the one it shares with the service alone, as
// one, since the tests stand in for both; `built`: whether the site has been built.
const controlOf = ({ built = true } = {}) => {
  count += 1;
  const builds = buildControl(join(folder, String(count), 'control'));
  if (built) builds.writeRecord({ at: '2026-11-26T09:00:00Z', outcome: 'published' });
  return { ...builds, ...purgeControl(join(folder, String(count), 'purge-control')) };
};

// Runs the program until it has looked `looks` times with nothing to do.
const running = async (control, purge, { looks = 1, during = () => {}, search = async () => ({}), seeTo, clear, made = () => {}, now = () => new Date('2026-11-26T10:00:00Z'), warn = () => {} } = {}) => {
  let left = looks;
  await purgeOnRequest({
    control,
    purgeControl: control,
    purge,
    search,
    seeTo,
    clear,
    made,
    now,
    warn,
    sleep: async () => {
      during();
      left -= 1;
    },
    going: () => left > 0,
  });
};

describe('the purge\'s program', () => {
  test('purges what is asked, with the builds held back, and asks for a build after', async () => {
    const control = controlOf();
    const seen = [];
    control.askPurge({ id: 'p1', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async (request) => {
      seen.push({ request, held: control.buildsHeld(), state: control.purgeState() });
      return { purges: [{ at: '2026-11-26T10:00:00Z', by: { login: 'anna', name: 'Anna' } }] };
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].request.path, 'articles/aaaaaaaaaaaa.md');
    assert.equal(seen[0].held, true, 'no build runs meanwhile');
    assert.deepEqual(seen[0].state, { id: 'p1', state: 'running', at: '2026-11-26T10:00:00.000Z' });
    assert.deepEqual(control.purgeState(), { id: 'p1', state: 'done', at: '2026-11-26T10:00:00.000Z', entry: { path: 'articles/aaaaaaaaaaaa.md' } });
    assert.equal(control.buildsHeld(), false);
    assert.equal(control.purgeRequest(), null);
    assert.equal(control.requested(), true, 'a build follows');
  });

  test('asks for its build before it lets the builds go, so that the builder builds nothing else first, a share link\'s build from what was purged among them', async () => {
    const control = controlOf();
    const asked = [];
    const releaseBuilds = control.releaseBuilds;
    control.releaseBuilds = () => {
      asked.push(control.requested());
      releaseBuilds();
    };
    control.askPurge({ id: 'p9', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => ({}));
    assert.deepEqual(asked.at(-1), true);
  });

  test('notes when it was done, while it still holds the builds, so that a collection tells a release in use built before it', async () => {
    const control = controlOf();
    const seen = [];
    const releaseBuilds = control.releaseBuilds;
    control.releaseBuilds = () => {
      seen.push(control.purgedAt());
      releaseBuilds();
    };
    assert.equal(control.purgedAt(), null, 'none before a first');
    control.askPurge({ id: 'p10', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => ({}));
    assert.deepEqual(seen, ['2026-11-26T10:00:00.000Z']);
    control.askPurge({ id: 'p11', path: 'articles/bbbbbbbbbbbb.md' });
    await running(control, async () => {
      throw new PurgeRefusal('changed');
    });
    assert.equal(control.purgedAt(), '2026-11-26T10:00:00.000Z', 'a purge not made notes nothing');
  });

  test('names the entry and the addresses it had once it is done, which the service takes out of its counts of addresses not found', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p5', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => ({ addresses: ['/the-meadow', '/old-meadow'] }));
    assert.deepEqual(control.purgeState(), { id: 'p5', state: 'done', at: '2026-11-26T10:00:00.000Z', entry: { path: 'articles/aaaaaaaaaaaa.md' }, addresses: ['/the-meadow', '/old-meadow'] });
  });

  test('names the new identity of each save it rewrote once it is done, which the service carries who pushed it over to', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p9', path: 'articles/aaaaaaaaaaaa.md' });
    const renamed = { ['a'.repeat(40)]: 'b'.repeat(40), ['c'.repeat(40)]: null };
    await running(control, async () => ({ renamed }));
    assert.deepEqual(control.purgeState(), { id: 'p9', state: 'done', at: '2026-11-26T10:00:00.000Z', entry: { path: 'articles/aaaaaaaaaaaa.md' }, renamed });
  });

  // So that a restore of a backup made before it makes it again (ADR 0099).
  test('hands the backup each purge once it is done, with what it took, and none that failed', async () => {
    const control = controlOf();
    const handed = [];
    const by = { login: 'anna', name: 'Anna' };
    control.askPurge({ id: 'p1', passage: 'Ebba Svensson', by, at: '2026-11-26T09:58:00Z' });
    await running(control, async () => ({ changed: { files: 1, revisions: 2, messages: 0 } }), { made: (one) => handed.push(one) });
    assert.deepEqual(handed, [{ id: 'p1', at: '2026-11-26T09:58:00Z', done: '2026-11-26T10:00:00.000Z', by, request: { id: 'p1', passage: 'Ebba Svensson', by, at: '2026-11-26T09:58:00Z' } }]);
    control.askPurge({ id: 'p2', path: 'articles/aaaaaaaaaaaa.md', by, at: '2026-11-26T09:59:00Z' });
    await running(control, async () => {
      throw new PurgeRefusal('not-deleted');
    }, { made: (one) => handed.push(one) });
    assert.equal(handed.length, 1, 'a purge not made is handed nothing');
  });

  test('waits for a build that runs to end before it starts', async () => {
    const control = controlOf();
    control.building(true);
    control.askPurge({ id: 'p2', path: 'articles/aaaaaaaaaaaa.md' });
    let looked = 0;
    let started = null;
    await running(control, async () => {
      started = looked;
      return {};
    }, {
      looks: 4,
      during: () => {
        looked += 1;
        if (looked === 2) control.building(false);
      },
    });
    assert.equal(started, 2, 'once the build had ended');
  });

  // The stop and the program are two processes, so that one may come between any two steps of the
  // other's.
  // A version is up once it has built the site, which a purge that held the builds would keep it from, as
  // one kept through a restore would (ADR 0078).
  test('begins no purge before the site\'s first build', async () => {
    const control = controlOf({ built: false });
    control.askPurge({ id: 'p1', path: 'articles/aaaaaaaaaaaa.md' });
    const held = [];
    await running(control, async () => assert.fail('a purge before the first build'), { looks: 3, during: () => held.push(control.buildsHeld()) });
    assert.deepEqual([held, control.purgeTakenUp('p1')], [[false, false, false], false]);
    control.writeRecord({ at: '2026-11-26T10:00:00Z', outcome: 'published' });
    const made = [];
    await running(control, async ({ id }) => made.push(id) && {});
    assert.deepEqual(made, ['p1']);
  });

  test('makes no purge that was stopped before it took it up, though it held the builds by then, and lets them go; and one it has taken up is not stopped', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p1', path: 'articles/aaaaaaaaaaaa.md' });
    const stopped = [];
    await running({ ...control, takeBuilds: () => {
      const took = control.takeBuilds();
      stopped.push(control.takePurgeBack('p1'));
      return took;
    } }, async () => assert.fail('it was stopped'));
    assert.deepEqual([stopped, control.buildsHeld(), control.purgeRequest(), control.purgeState()], [[true], false, null, null]);

    control.askPurge({ id: 'p2', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => {
      stopped.push(control.takePurgeBack('p2'));
      return {};
    });
    assert.deepEqual([stopped, control.purgeState().state], [[true, false], 'done']);
  });

  test('purges what it had taken up as it was stopped, once it starts again', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p1', path: 'articles/aaaaaaaaaaaa.md' });
    control.takeUpPurge();
    control.holdBuilds();
    const seen = [];
    await running(control, async ({ path }) => {
      seen.push(path);
      return {};
    });
    assert.deepEqual([seen, control.purgeRequest(), control.buildsHeld()], [['articles/aaaaaaaaaaaa.md'], null, false]);
  });

  test('says as it starts that one it was at as it was stopped, and that the service has given up on, was not made', async () => {
    const control = controlOf();
    const request = { id: 'p1', path: 'articles/aaaaaaaaaaaa.md' };
    control.writePurgeState({ id: 'p1', state: 'running', at: '2026-11-26T09:00:00Z' });
    control.writeProgress({ id: 'p1', request, steps: ['planned'], planned: {} });
    control.holdBuilds();
    await running(control, async () => assert.fail('nothing is asked for'));
    assert.deepEqual([control.purgeState(), control.progress(), control.buildsHeld()], [{ id: 'p1', state: 'failed', reason: 'broke', at: '2026-11-26T10:00:00.000Z' }, null, false]);

    control.writePurgeState({ id: 'p1', state: 'running', at: '2026-11-26T09:00:00Z' });
    control.writeProgress({ id: 'p1', request, steps: ['planned', 'source'], planned: {} });
    await running(control, async () => assert.fail('nothing is asked for'));
    assert.deepEqual([control.purgeState().state, control.progress().id], ['unfinished', 'p1'], 'one whose source it had pushed');
  });

  test('has every clone taken away but those of a purge that goes on, as it starts and where one turns out not to have been made', async () => {
    const left = [];
    const clear = (id) => void left.push(id);
    const control = controlOf();
    const request = { id: 'p1', path: 'articles/aaaaaaaaaaaa.md' };
    control.writePurgeState({ id: 'p1', state: 'running', at: '2026-11-26T09:00:00Z' });
    control.writeProgress({ id: 'p1', request, steps: ['planned'], planned: {} });
    await running(control, async () => assert.fail('nothing is asked for'), { clear });
    assert.deepEqual(left.splice(0), [null], 'one given up on');

    control.writePurgeState({ id: 'p1', state: 'unfinished', at: '2026-11-26T09:00:00Z' });
    control.writeProgress({ id: 'p1', request, steps: ['planned'], planned: {}, lifting: { rule: null } });
    let asked = 0;
    await running(control, async () => assert.fail('nothing is asked for'), { clear, seeTo: async (progress) => {
      asked += 1;
      if (asked === 1) throw new Error('Forgejo does not answer yet');
      if (progress?.lifting) await progress.keep({ lifting: null });
    } });
    assert.deepEqual(left, ['p1'], 'one that may be finished yet');
    await running(control, async () => assert.fail('nothing is asked for'), { clear, seeTo: (progress) => progress?.keep({ lifting: null }) });
    assert.equal(left.at(-1), null, 'which turned out to have changed nothing');
    await running(control, async () => assert.fail('nothing is asked for'), { clear: () => {
      throw new Error('the disk does not answer');
    } });
  });

  test('says why a purge was refused or broke, and lets the builds go on', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p3', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => {
      throw new PurgeRefusal('not-deleted');
    });
    assert.deepEqual(control.purgeState(), { id: 'p3', state: 'failed', reason: 'not-deleted', at: '2026-11-26T10:00:00.000Z' });
    control.askPurge({ id: 'p4', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => {
      throw new Error('Forgejo answered 500');
    });
    assert.deepEqual(control.purgeState(), { id: 'p4', state: 'failed', reason: 'broke', at: '2026-11-26T10:00:00.000Z' });
    assert.equal(control.buildsHeld(), false);
  });

  test('says which current files hold a passage it was refused for, and how much a passage purge changed', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p5', passage: 'Ebba Svensson' });
    await running(control, async () => {
      throw new PurgeRefusal('current', { paths: ['articles/aaaaaaaaaaaa.md'] });
    });
    assert.deepEqual(control.purgeState(), { id: 'p5', state: 'failed', reason: 'current', paths: ['articles/aaaaaaaaaaaa.md'], at: '2026-11-26T10:00:00.000Z' });
    control.askPurge({ id: 'p6', passage: 'Ebba Svensson' });
    await running(control, async () => ({ changed: { files: 2, revisions: 5, messages: 1 } }));
    assert.deepEqual(control.purgeState(), { id: 'p6', state: 'done', changed: { files: 2, revisions: 5, messages: 1 }, at: '2026-11-26T10:00:00.000Z' });
    assert.equal(control.purgeRequest(), null, 'nothing of the passage is left behind');
  });

  test('leaves a purge broken after its source was pushed unfinished, with the builds held back, and finishes it where it was when asked', async () => {
    const control = controlOf();
    const asked = { id: 'p7', path: 'articles/aaaaaaaaaaaa.md', collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna' }, at: '2026-11-26T09:59:00Z' };
    control.askPurge(asked);
    await running(control, async (request, progress) => {
      await progress.did('planned', { planned: { outcome: { addresses: ['/the-meadow'] } } });
      await progress.did('source');
      throw new Error('the content push failed');
    });
    assert.deepEqual(control.purgeState(), { id: 'p7', state: 'unfinished', at: '2026-11-26T10:00:00.000Z' });
    assert.equal(control.buildsHeld(), true, 'no build runs on a history half rewritten');
    assert.equal(control.requested(), false);
    assert.equal(control.purgeRequest(), null);
    assert.deepEqual(control.progress().steps, ['planned', 'source']);

    await running(control, async () => assert.fail('nothing is purged until an Admin asks for it to be finished'));
    assert.equal(control.buildsHeld(), true, 'nor as the program starts again');

    control.askPurge({ id: 'p7', finish: true });
    const seen = [];
    await running(control, async (request, progress) => {
      seen.push({ request, source: progress.has('source'), content: progress.has('content') });
      return { addresses: ['/the-meadow'] };
    });
    assert.deepEqual(seen, [{ request: asked, source: true, content: false }], 'from the step it had not taken, as it was asked for');
    assert.deepEqual(control.purgeState(), { id: 'p7', state: 'done', at: '2026-11-26T10:00:00.000Z', entry: { path: 'articles/aaaaaaaaaaaa.md', collection: 'articles', kind: 'post' }, addresses: ['/the-meadow'] });
    assert.equal(control.progress(), null);
    assert.equal(control.buildsHeld(), false);
    assert.equal(control.requested(), true, 'a build follows');
  });

  test('takes no other purge while one is unfinished', async () => {
    const control = controlOf();
    control.writeProgress({ id: 'p8', request: { id: 'p8', path: 'articles/aaaaaaaaaaaa.md' }, steps: ['planned', 'source'] });
    control.askPurge({ id: 'p9', path: 'articles/bbbbbbbbbbbb.md' });
    await running(control, async () => assert.fail('not this one'));
    assert.deepEqual(control.purgeState(), { id: 'p9', state: 'failed', reason: 'unfinished', at: '2026-11-26T10:00:00.000Z' });
    assert.equal(control.progress().id, 'p8');
    assert.equal(control.buildsHeld(), true);
  });

  test('takes away only its own request, so that one asked for since stays to be made next', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p10', path: 'articles/aaaaaaaaaaaa.md' });
    const made = [];
    await running(control, async (request) => {
      made.push(request.id);
      // The service gave up on it meanwhile, and another purge was asked for.
      if (request.id === 'p10') control.askPurge({ id: 'p11', path: 'articles/bbbbbbbbbbbb.md' });
      return {};
    });
    assert.deepEqual(made, ['p10', 'p11']);
    assert.equal(control.purgeRequest(), null);
  });

  test('answers a search for a passage the service asks for, taking the request, and says one that broke', async () => {
    const control = controlOf();
    control.askSearch({ id: 's1', passage: 'Ebba Svensson' });
    const asked = [];
    await running(control, async () => assert.fail('no purge'), {
      search: async (request) => {
        asked.push({ request, held: control.buildsHeld() });
        return { files: [], messages: [], counted: { files: 0, revisions: 0, messages: 0 } };
      },
    });
    assert.deepEqual(asked, [{ request: { id: 's1', passage: 'Ebba Svensson' }, held: false }], 'a search holds no build back');
    assert.equal(control.searchRequest(), null);
    assert.deepEqual(control.searchAnswer(), { id: 's1', found: { files: [], messages: [], counted: { files: 0, revisions: 0, messages: 0 } } });
    control.askSearch({ id: 's2', passage: 'Ebba Svensson' });
    await running(control, async () => assert.fail('no purge'), {
      search: async () => {
        throw new Error('Forgejo answered 500');
      },
    });
    assert.deepEqual(control.searchAnswer(), { id: 's2', failed: true });
  });

  test('waits while a backup or an export collects the site, by the mark both hold the builds by, and purges once it lets them go', async () => {
    const control = controlOf();
    const collecting = collectionMark(collectionFor('backup'), Date.parse('2026-11-26T09:59:50Z'));
    control.holdBuilds(collecting);
    control.askPurge({ id: 'p20', path: 'articles/aaaaaaaaaaaa.md' });
    const seen = [];
    let looks = 0;
    await running(control, async () => {
      seen.push({ mark: control.buildsHeldBy(), after: looks });
      return {};
    }, {
      looks: 4,
      during() {
        looks += 1;
        if (looks === 2) control.releaseBuilds();
      },
    });
    assert.deepEqual(seen, [{ mark: '', after: 2 }], 'once the collection let go, under its own mark');
    assert.deepEqual(control.purgeState(), { id: 'p20', state: 'done', at: '2026-11-26T10:00:00.000Z', entry: { path: 'articles/aaaaaaaaaaaa.md' } });
  });

  test('has what a program stopped before it left put right as it starts, before it takes any purge, and starts where that cannot be done', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p22', path: 'articles/aaaaaaaaaaaa.md' });
    control.takeUpPurge();
    control.writeProgress({ id: 'p22', request: { id: 'p22', path: 'articles/aaaaaaaaaaaa.md' }, steps: ['planned'], planned: { before: {}, after: {} }, lifting: { rule: null } });
    const did = [];
    await running(control, async (request, progress) => void did.push(['purge', progress.lifting]), { seeTo: async (progress) => {
      did.push(['see to', progress?.lifting]);
      await progress?.keep({ lifting: null });
    } });
    assert.deepEqual(did, [['see to', { rule: null }], ['purge', null]]);

    const other = controlOf();
    other.askPurge({ id: 'p23', path: 'articles/aaaaaaaaaaaa.md' });
    await running(other, async () => ({}), { seeTo: async () => {
      throw new Error('no');
    } });
    assert.equal(other.purgeState().state, 'done');
  });

  test('sees to it again every ten seconds between purges, and says once in a while that it could not', async () => {
    const control = controlOf();
    let time = Date.parse('2026-11-26T10:00:00Z');
    let seen = 0;
    const said = [];
    await running(control, async () => assert.fail('nothing is asked for'), { looks: 1200, now: () => new Date(time), during: () => (time += 1000), warn: (line) => said.push(line), seeTo: async () => {
      seen += 1;
      throw new Error('Forgejo is away');
    } });
    assert.ok(Math.abs(seen - 120) <= 1, `${seen} times in twenty minutes`);
    assert.equal(said.length, 2);
  });

  test('leaves a purge that broke while it is not known whether its source was pushed unfinished, and says that it was not made, and lets the builds go, where it turns out that it was not', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p24', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async (request, progress) => {
      await progress.did('planned', { planned: {} });
      await progress.keep({ lifting: { rule: null } });
      throw new Error('Forgejo does not answer');
    });
    assert.equal(control.purgeState().state, 'unfinished');
    assert.equal(control.buildsHeld(), true);
    assert.notEqual(control.progress(), null);

    await running(control, async () => assert.fail('nothing is asked for'), { seeTo: async () => {
      throw new Error('it does not answer yet');
    } });
    assert.equal(control.purgeState().state, 'unfinished');
    await running(control, async () => assert.fail('nothing is asked for'), { seeTo: (progress) => progress.keep({ lifting: null }) });
    assert.deepEqual(control.purgeState(), { id: 'p24', state: 'failed', reason: 'broke', at: '2026-11-26T10:00:00.000Z' });
    assert.equal(control.progress(), null);
    assert.equal(control.buildsHeld(), false);
  });

  test('leaves one whose source turns out to be pushed unfinished, to be finished', async () => {
    const control = controlOf();
    control.askPurge({ id: 'p25', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async (request, progress) => {
      await progress.keep({ lifting: { rule: null } });
      throw new Error('Forgejo does not answer');
    });
    await running(control, async () => assert.fail('nothing is asked for'), { seeTo: async (progress) => {
      await progress.did('source');
      await progress.keep({ lifting: null });
    } });
    assert.equal(control.purgeState().state, 'unfinished');
    assert.equal(control.buildsHeld(), true);
    control.askPurge({ id: 'p25', finish: true });
    await running(control, async () => ({}));
    assert.equal(control.purgeState().state, 'done');
  });

  test('takes over the mark of a collection that was stopped, and leaves a running one\'s as it starts', async () => {
    const control = controlOf();
    const collecting = collectionMark(collectionFor('export'), Date.parse('2026-11-26T09:59:50Z'));
    control.holdBuilds(collecting);
    await running(control, async () => assert.fail('nothing asked'));
    assert.equal(control.buildsHeldBy(), collecting, 'a collection\'s mark stays as the program starts');
    control.holdBuilds(collectionMark(collectionFor('export'), Date.parse('2026-11-26T09:50:00Z')));
    control.askPurge({ id: 'p21', path: 'articles/aaaaaaaaaaaa.md' });
    await running(control, async () => ({}));
    assert.deepEqual(control.purgeState(), { id: 'p21', state: 'done', at: '2026-11-26T10:00:00.000Z', entry: { path: 'articles/aaaaaaaaaaaa.md' } });
  });
});
