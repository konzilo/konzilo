// What a raise reads of a site's backup (raise/lib/backed-up.js), against a stand-in of the backup's
// container, and what it then says is lost (raise/lib/kept.js): a destination that is gone or backed
// up at other times, and a snapshot the backup's key opens no more.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { backedUp, backupOf } from '../raise/lib/backed-up.js';
import { backupLost } from '../raise/lib/kept.js';

const fresh = () => ({
  state: { at: '2026-01-02T03:04:05.000Z', refused: [], destinations: [{ number: 1, destination: '/destination/site', level: 'custom', times: ['02:30'], next: '2026-01-03T02:30:00.000Z', last: { snapshot: 'aa' }, failing: null }] },
  snapshots: { 1: [{ id: 'aa', short: 'aa', time: '2026-01-02T03:00:00.000Z' }] },
});
// The backup's container, which says `site` of its state and gives the snapshots its key opens.
const containerOf = (site) => async (command) => {
  const asked = /^exec -T backup node \/konzilo\/bin\/konzilo-backup\.js (now|snapshots (\d+))$/.exec(command);
  if (command === 'exec -T backup ls /purges-made') return `${(site.purges?.shift() ?? []).join('\n')}\n`;
  if (command === 'exec -T backup cat /backup-control/state.json' || asked?.[1] === 'now') return JSON.stringify(site.state);
  if (!asked) throw new Error(`the stand-in was asked for ${command}`);
  if (!site.snapshots[asked[2]]) throw new Error('wrong password or no key found');
  return JSON.stringify({ destination: '/destination/site', snapshots: site.snapshots[asked[2]] });
};
const after = async (change) => {
  const site = fresh();
  change(site);
  return backupLost(await backupOf(containerOf(fresh())), await backupOf(containerOf(site)));
};

describe('what a raise reads of a backup', () => {
  test('loses nothing where a backup was taken since', async () => {
    assert.deepEqual(await after((site) => {
      site.snapshots[1].push({ id: 'bb', short: 'bb', time: '2026-01-02T04:00:00.000Z' });
      site.state.destinations[0].last = { snapshot: 'bb' };
      site.state.destinations[0].next = '2026-01-04T02:30:00.000Z';
    }), []);
  });

  test('reads the schedule alike of a release that names its times and of one that says only when the next backup is', async () => {
    assert.deepEqual(await after((site) => { delete site.state.destinations[0].times; }), []);
  });

  test('tells of a destination that is gone, of another schedule, and of a snapshot that is gone', async () => {
    assert.deepEqual(await after((site) => { site.state.destinations = []; }), ['the backup destination /destination/site is gone']);
    assert.deepEqual(await after((site) => { Object.assign(site.state.destinations[0], { times: ['03:00'], next: '2026-01-03T03:00:00.000Z' }); }), ['the backup destination /destination/site has another due: "03:00", not "02:30"']);
    assert.deepEqual(await after((site) => { site.snapshots[1] = [{ id: 'bb', short: 'bb', time: '2026-01-02T04:00:00.000Z' }]; }), ['the backup destination /destination/site no longer holds the snapshot aa of 2026-01-02T03:00:00.000Z']);
  });

  test('is an error where the backup\'s key opens nothing, or the site has no destination', async () => {
    await assert.rejects(after((site) => { site.snapshots = {}; }), /wrong password or no key found/);
    assert.throws(() => backupLost([], []), /held no backup destination before the raise/);
  });

  test('takes a backup only once each purge made is noted', async () => {
    const site = { ...fresh(), purges: [['purge-1.json'], ['purge-1.json']] };
    let waits = 0;
    const wait = async () => { waits += 1; };
    await backedUp(containerOf(site), { wait });
    assert.deepEqual([waits, site.purges], [2, []]);
  });

  test('takes a backup now, and is an error where it failed', async () => {
    const site = fresh();
    await backedUp(containerOf(site));
    site.state.destinations[0].failing = { reason: 'unreachable', message: 'no such folder' };
    await assert.rejects(backedUp(containerOf(site)), /\/destination\/site: no such folder/);
  });
});
