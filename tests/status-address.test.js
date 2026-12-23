// The site's status address (ADR 0003, ADR 0031): what it answers a monitor, from what is recorded
// of the site's builds, its schedule, its backups and its programs, and nothing of the content; and
// how the service in its role for editors answers there, to anyone.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { failingChecks, programWatch, STATUS_ADDRESS, statusText } from '../src/service/status-address.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ago = (ms) => NOW - ms;
const iso = (ms) => new Date(ms).toISOString();

// A site where all is well, as its programs record it: a release in use, a last build that
// published, nothing scheduled, nothing asked for, and no backup destination; and each part of it
// given in its place.
const builds = (given = {}) => ({ released: true, last: { at: iso(ago(HOUR)), outcome: 'live', next: null }, asked: null, building: null, held: null, started: ago(2 * HOUR), limit: 10 * MINUTE, ...given });
const NO_DESTINATION = { at: iso(ago(HOUR)), destinations: [], refused: [] };
const programs = (given = {}) => ({ forgejo: null, typesense: null, visitors: null, preview: null, ...given });
const failing = (given = {}) => failingChecks({ now: NOW, builds: builds(), programs: programs(), backup: NO_DESTINATION, ...given });
const destination = (given = {}) => ({ number: 1, destination: 's3:s3.example.com/a', level: 'basic', next: '2026-12-24T03:00:00.000Z', due: '2026-12-24T03:00:00.000Z', trying: null, last: { at: '2026-12-23T03:00:00.000Z', snapshot: 's1', added: 9 }, failing: null, waiting: null, ...given });
const backup = (...destinations) => ({ at: iso(ago(HOUR)), destinations, refused: [] });

describe('what fails, from what is recorded of the site', () => {
  test('is nothing where every check holds, with no backup destination too', () => {
    assert.deepEqual(failing(), []);
    assert.deepEqual(failing({ backup: null }), [], 'nor before the backup has said anything');
  });

  test('is a refused build while a refusal, or why no release was made, stands in the last build\'s line', () => {
    assert.deepEqual(failing({ builds: builds({ last: { at: iso(ago(MINUTE)), outcome: 'failed', next: null } }) }), ['build-refused']);
  });

  test('is a program down once it has not answered for a minute, so that one that starts again is no fault', () => {
    assert.deepEqual(failing({ programs: programs({ visitors: ago(59_000) }) }), []);
    for (const name of ['forgejo', 'typesense', 'visitors', 'preview']) assert.deepEqual(failing({ programs: programs({ [name]: ago(MINUTE) }) }), ['program-down'], name);
    assert.deepEqual(failing({ programs: programs({ visitors: ago(HOUR), preview: ago(HOUR) }) }), ['program-down'], 'named once');
  });

  test('is a build late once one runs, or waits to begin, for longer than twice the time a command of it may take', () => {
    const limit = 3 * MINUTE;
    for (const mark of ['building', 'asked']) {
      assert.deepEqual(failing({ builds: builds({ limit, [mark]: ago(2 * limit) }) }), [], mark);
      assert.deepEqual(failing({ builds: builds({ limit, [mark]: ago(2 * limit + 1000) }) }), ['build-late'], mark);
    }
    assert.deepEqual(failing({ builds: builds({ limit, asked: ago(HOUR), held: ago(HOUR) }) }), ['build-late'], 'whatever holds the builds back');
    // What a site that was stopped left behind counts from when it started again.
    const left = { limit, asked: ago(HOUR), building: ago(HOUR) };
    assert.deepEqual(failing({ builds: builds({ ...left, started: ago(MINUTE) }) }), []);
    assert.deepEqual(failing({ builds: builds({ ...left, started: ago(2 * limit + 1000) }) }), ['build-late']);
  });

  test('is a build late while no build has made the site yet, and not while the release in use stands as the site is built anew', () => {
    const starting = { started: ago(5 * MINUTE), building: ago(MINUTE) };
    assert.deepEqual(failing({ builds: builds({ ...starting, released: false, last: null }) }), ['build-late']);
    assert.deepEqual(failing({ builds: builds({ ...starting, last: null }) }), [], 'as after a restore, which brings the release back and no record');
    assert.deepEqual(failing({ builds: builds(starting) }), [], 'as after an update');
    assert.deepEqual(failing({ builds: builds({ started: ago(21 * MINUTE) }) }), ['build-late'], 'a builder that never came to its first build');
  });

  test('is the schedule late once a moment has passed by more than five minutes with no build that runs, is held back or is about to', () => {
    const last = (ms) => ({ at: iso(ago(HOUR)), outcome: 'live', next: iso(ago(ms)) });
    assert.deepEqual(failing({ builds: builds({ last: last(-HOUR) }) }), [], 'one to come');
    assert.deepEqual(failing({ builds: builds({ last: last(5 * MINUTE), asked: ago(5 * MINUTE) }) }), []);
    const late = { last: last(5 * MINUTE + 1000), asked: ago(5 * MINUTE) };
    assert.deepEqual(failing({ builds: builds(late) }), ['schedule-late']);
    assert.deepEqual(failing({ builds: builds({ ...late, building: ago(MINUTE) }) }), []);
    assert.deepEqual(failing({ builds: builds({ ...late, held: ago(MINUTE) }) }), []);
    assert.deepEqual(failing({ builds: builds({ ...late, started: ago(MINUTE) }) }), [], 'a site started again after its moment');
  });

  test('is a backup late once one is overdue by an hour, but while one begun in time runs, for a day at most', () => {
    const due = (ms) => iso(ago(ms));
    assert.deepEqual(failing({ backup: backup(destination()) }), []);
    assert.deepEqual(failing({ backup: backup(destination({ due: due(HOUR) })) }), []);
    assert.deepEqual(failing({ backup: backup(destination(), destination({ number: 2, due: due(HOUR + 1000) })) }), ['backup-late']);
    assert.deepEqual(failing({ backup: backup(destination({ due: due(5 * HOUR), trying: due(5 * HOUR) })) }), []);
    assert.deepEqual(failing({ backup: backup(destination({ due: due(25 * HOUR), trying: due(25 * HOUR) })) }), ['backup-late']);
    assert.deepEqual(failing({ backup: backup(destination({ due: due(5 * HOUR), trying: due(3 * HOUR) })) }), ['backup-late'], 'one begun when it was late already');
    assert.deepEqual(failing({ backup: backup(destination({ due: undefined, trying: undefined })) }), [], 'a state an earlier release wrote says nothing of it');
  });

  test('is a backup failed while the last attempt at a destination did, or a setting of one is not accepted, but not where it only waits for a build, a purge or an export to end', () => {
    const failed = (reason) => destination({ failing: { at: iso(ago(HOUR)), reason, message: 'dial tcp: i/o timeout' } });
    for (const reason of ['unreachable', 'key', 'cut', 'restic', 'held', 'lapsed', 'broke']) assert.deepEqual(failing({ backup: backup(destination(), failed(reason)) }), ['backup-failed'], reason);
    assert.deepEqual(failing({ backup: backup(destination({ waiting: { at: iso(ago(HOUR)), reason: 'building', message: 'a build runs' } })) }), []);
    assert.deepEqual(failing({ backup: { ...NO_DESTINATION, refused: [{ setting: 'KONZILO_BACKUP_1_ACCESS_FILE', says: 'the access file cannot be read' }] } }), ['backup-failed']);
  });
});

describe('what the address says', () => {
  test('is ok, or each check that fails, a line each, always in one order, and nothing of the content', () => {
    assert.equal(statusText(failing()), 'ok\n');
    // Everything fails at once, on a site whose records hold a title, a path, an address and the
    // words of a refusal wherever they may.
    const secret = 'The merger nobody knows of';
    const refusal = { file: 'articles/aaaaaaaaaaaa.md', name: 'title', message: secret, reason: secret };
    const said = statusText(failing({
      builds: builds({ building: ago(2 * HOUR), last: { at: iso(ago(HOUR)), outcome: 'failed', next: null, reason: refusal, posts: { [refusal.file]: { title: secret, address: '/the-merger/', refusals: [refusal] } }, refusals: [refusal] } }),
      programs: programs({ forgejo: ago(HOUR) }),
      backup: backup(destination({ due: iso(ago(2 * HOUR)), failing: { at: iso(ago(HOUR)), reason: secret, message: secret } })),
    }));
    assert.equal(said, 'build-refused\nprogram-down\nbuild-late\nbackup-late\nbackup-failed\n');
    assert.equal(statusText(failing({ builds: builds({ last: { at: iso(ago(HOUR)), outcome: 'live', next: iso(ago(HOUR)), title: secret } }) })), 'schedule-late\n');
  });
});

describe('the address, as the service for editors answers it', () => {
  // The service over its shared folders, a release in use, its time `site.now`, with what it reads
  // of the backup counted, and nothing of Forgejo's to ask.
  const withService = (work) => async () => {
    const folder = mkdtempSync(join(tmpdir(), 'konzilo-status-address-'));
    mkdirSync(join(folder, 'public/current'), { recursive: true });
    const site = { folder, now: Date.now(), read: 0, programs: programs(), backup: NO_DESTINATION, control: buildControl(join(folder, 'control')) };
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      control: site.control,
      releases: join(folder, 'public'),
      programs: () => site.programs,
      backup: () => {
        site.read += 1;
        return site.backup;
      },
      now: () => new Date(site.now),
      get: async (url) => assert.fail(`nothing is asked of ${url}`),
      warn: () => {},
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const ask = (init) => fetch(`http://127.0.0.1:${server.address().port}${STATUS_ADDRESS}`, init);
    // The answer a second on, once what was answered last is held no more.
    const later = async () => {
      site.now += 1000;
      const answer = await ask();
      return [answer.status, await answer.text()];
    };
    try {
      await work({ site, ask, later });
    } finally {
      server.closeAllConnections();
      await new Promise((go) => server.close(go));
      rmSync(folder, { recursive: true, force: true });
    }
  };
  const record = (given) => ({ source: 'commit-1', at: new Date().toISOString(), outcome: 'live', reason: null, next: null, posts: {}, refusals: [], warnings: [], unconfirmed: [], ...given });

  test('is at the reserved path a monitor polls', () => {
    assert.equal(STATUS_ADDRESS, '/_konzilo/health');
  });

  test('says ok to anyone, by GET and by HEAD, as plain text no one keeps, with no cookie', withService(async ({ site, ask }) => {
    site.control.writeRecord(record());
    for (const method of ['GET', 'HEAD']) {
      const answer = await ask({ method });
      assert.equal(answer.status, 200, method);
      assert.deepEqual(['content-type', 'cache-control', 'set-cookie', 'etag'].map((name) => answer.headers.get(name)), ['text/plain; charset=utf-8', 'no-store', null, null], method);
      assert.equal(await answer.text(), method === 'GET' ? 'ok\n' : '');
    }
  }));

  test('takes no other method', withService(async ({ ask }) => {
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) {
      const answer = await ask({ method, ...(method === 'POST' ? { body: 'a body' } : {}) });
      assert.deepEqual([answer.status, answer.headers.get('allow'), answer.headers.get('cache-control'), await answer.text()], [405, 'GET, HEAD', 'no-store', ''], method);
    }
  }));

  test('says what fails of the builds, the programs and the backup, and ok again once it is put right', withService(async ({ site, later }) => {
    site.control.writeRecord(record());
    assert.deepEqual(await later(), [200, 'ok\n']);
    const refusal = { file: 'articles/aaaaaaaaaaaa.md', name: 'title', message: 'give it a title' };
    site.control.writeRecord(record({ outcome: 'failed', posts: { [refusal.file]: { title: 'A secret title', state: 'refused', refusals: [refusal] } } }));
    assert.deepEqual(await later(), [503, 'build-refused\n']);
    site.programs = programs({ visitors: 0 });
    site.backup = backup(destination({ failing: { at: iso(NOW), reason: 'unreachable', message: 'dial tcp: i/o timeout' } }));
    assert.deepEqual(await later(), [503, 'build-refused\nprogram-down\nbackup-failed\n']);
    site.control.writeRecord(record());
    site.programs = programs();
    site.backup = NO_DESTINATION;
    assert.deepEqual(await later(), [200, 'ok\n']);
  }));

  // An Admin's change Forgejo has yet to name the pusher of is on its way, and refused once its time
  // has passed, when it is among the refusals.
  test('says ok while a change waits for Forgejo to name who pushed it', withService(async ({ site, later }) => {
    site.control.writeRecord(record({ unconfirmed: [{ file: 'settings.json', commit: 'commit-1' }] }));
    assert.deepEqual(await later(), [200, 'ok\n']);
  }));

  test('says that the build is late while the site has no release', withService(async ({ site, later }) => {
    rmSync(join(site.folder, 'public/current'), { recursive: true });
    assert.deepEqual(await later(), [503, 'build-late\n']);
    mkdirSync(join(site.folder, 'public/current'));
    assert.deepEqual(await later(), [200, 'ok\n'], 'as after a restore, before the first build has ended');
  }));

  test('looks once a second at most, however often it is asked', withService(async ({ site, ask, later }) => {
    for (let time = 0; time < 50; time += 1) assert.equal((await ask()).status, 200);
    assert.equal(site.read, 1);
    await later();
    assert.equal(site.read, 2);
  }));
});

describe('the programs the service asks', () => {
  // A stand-in for a program, which answers with `state.status`, or never while that is null.
  const standIn = async (state) => {
    const server = createServer((incoming, outgoing) => {
      state.asked = [...(state.asked ?? []), incoming.url];
      if (state.status !== null) outgoing.writeHead(state.status).end('{"ok":true}');
    });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    return { address: `http://127.0.0.1:${server.address().port}/health`, close: () => new Promise((go) => {
      server.closeAllConnections();
      server.close(go);
    }) };
  };

  test('are each told down since the first time in a row they did not answer, however they did not', async () => {
    const visitors = { status: 200 };
    const typesense = { status: 200 };
    const programsOf = [await standIn(visitors), await standIn(typesense)];
    const clock = { now: NOW };
    const watch = programWatch({ addresses: { visitors: programsOf[0].address, typesense: programsOf[1].address }, now: () => clock.now, within: 100 });
    try {
      assert.deepEqual(watch.since(), { visitors: null, typesense: null }, 'not before any was asked');
      const looks = async () => {
        clock.now += MINUTE;
        await watch.look();
        return watch.since();
      };
      assert.deepEqual(await looks(), { visitors: null, typesense: null });
      visitors.status = 502;
      typesense.status = null;
      const down = { visitors: NOW + 2 * MINUTE, typesense: NOW + 2 * MINUTE };
      assert.deepEqual(await looks(), down);
      await programsOf[0].close();
      assert.deepEqual(await looks(), down, 'still since the first');
      typesense.status = 200;
      assert.deepEqual(await looks(), { visitors: down.visitors, typesense: null });
      assert.deepEqual([...new Set(typesense.asked)], ['/health']);
    } finally {
      await Promise.allSettled(programsOf.map((one) => one.close()));
    }
  });
});
