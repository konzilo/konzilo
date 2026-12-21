// How the server test finds the address of a host of its zone (server/lib/lookups.js): from the
// zone's own name servers, and, where none of them answers, as this machine finds any name and from
// the name server it asks, each such lookup recorded with what each said. By stand-ins for the
// zone's servers, this machine's resolver and its name server.

import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { test } from 'node:test';

import { heldBy, lookupsLine, lookupsOf, ownServers } from '../server/lib/lookups.js';

const HOST = 'git.cms.server-ab12cd.example.org';
const failing = (code) => {
  throw Object.assign(new Error(`${code} ${HOST}`), { code });
};
// A stand-in for one who is asked: it answers each time with the next of `answers`, an address or
// the code of a failure, and with the last again; `asked` holds the names it was asked.
const answering = (...answers) => {
  const asked = [];
  const one = async (name) => {
    asked.push(name);
    const answer = answers[Math.min(asked.length, answers.length) - 1];
    return /^[A-Z]/.test(answer) ? failing(answer) : answer;
  };
  return Object.assign(one, { asked });
};
// The lookups of a file whose ways are `zone`, `machine` and `nameServer`, with what it noted.
const looking = (ways, options = {}) => {
  const noted = [];
  return { noted, lookups: lookupsOf({ file: 'site', other: 'elsewhere.example', every: 1, note: (mark, line) => noted.push({ mark, line }), ...ways, ...options }) };
};

test('finds a host of the zone by the zone\'s own servers alone, asking neither this machine\'s resolver nor its name server, and records nothing', async () => {
  const [zone, machine, nameServer] = [answering('192.0.2.7'), answering('ENOTFOUND'), answering('ESERVFAIL')];
  const { lookups, noted } = looking({ zone, machine, nameServer });
  assert.equal(await lookups.find(HOST), '192.0.2.7');
  assert.deepEqual([zone.asked, machine.asked, nameServer.asked], [[HOST], [], []]);
  assert.deepEqual([noted, lookups.marks], [[], []]);
});

test('records a failed lookup once, with what the zone\'s servers, this machine\'s resolver and its name server said, and what the name server said of another zone\'s name at the same moment', async () => {
  const { lookups, noted } = looking({ zone: answering('ETIMEOUT', 'ETIMEOUT', '192.0.2.7'), machine: answering('ENOTFOUND'), nameServer: async (name) => (name === 'elsewhere.example' ? '198.51.100.4' : failing('ESERVFAIL')) }, { every: 10 });
  assert.equal(await lookups.find(HOST), '192.0.2.7');
  assert.equal(noted.length, 1);
  const [{ mark: { begun, ms, ...mark }, line }] = noted;
  assert.deepEqual(mark, {
    mark: 'lookup',
    file: 'site',
    name: HOST,
    zone: ['ETIMEOUT', 'ETIMEOUT', '192.0.2.7'],
    machine: 'ENOTFOUND',
    nameServer: ['ESERVFAIL', 'ESERVFAIL', 'ESERVFAIL'],
    other: { name: 'elsewhere.example', said: '198.51.100.4' },
    found: '192.0.2.7',
  });
  assert.ok(Math.abs(begun - Date.now()) < 60_000 && ms >= 15, 'when it began, and how long it held the test');
  assert.deepEqual(lookups.marks, [noted[0].mark]);
  assert.match(line, new RegExp(`^a name lookup failed, and held the test 0\\.0 s: of ${HOST}, the zone's own servers said ETIMEOUT 2 times, then 192\\.0\\.2\\.7; this machine's resolver, ENOTFOUND; its name server, ESERVFAIL 3 times, and of elsewhere\\.example, another zone's name, asked at the same moment, 198\\.51\\.100\\.4$`));
});

test('records a lookup that took long, though the zone\'s servers answered it, and nothing the others would say of it', async () => {
  const [machine, nameServer] = [answering('192.0.2.7'), answering('192.0.2.7')];
  const { lookups, noted } = looking({ zone: async () => new Promise((go) => setTimeout(go, 30, '192.0.2.7')), machine, nameServer }, { long: 20 });
  assert.equal(await lookups.find(HOST), '192.0.2.7');
  assert.equal(noted.length, 1);
  const [{ mark: { begun, ms, ...mark }, line }] = noted;
  assert.deepEqual(mark, { mark: 'lookup', slow: true, file: 'site', name: HOST, zone: ['192.0.2.7'], found: '192.0.2.7' });
  assert.ok(Math.abs(begun - Date.now()) < 60_000 && ms >= 20);
  assert.deepEqual([lookups.marks, machine.asked, nameServer.asked], [[noted[0].mark], [], []]);
  assert.match(line, new RegExp(`^a name lookup was slow, and held the test 0\\.\\d s: of ${HOST}, which the zone's own servers answered$`));
});

test('goes on by whichever of the others finds the name where the zone\'s servers do not answer, and records it', async () => {
  const byMachine = looking({ zone: answering('ETIMEOUT'), machine: answering('192.0.2.7'), nameServer: answering('ESERVFAIL') });
  assert.equal(await byMachine.lookups.find(HOST), '192.0.2.7');
  assert.deepEqual(byMachine.noted.map(({ mark }) => [mark.zone, mark.machine, mark.nameServer, mark.found]), [[['ETIMEOUT'], '192.0.2.7', ['ESERVFAIL'], '192.0.2.7']]);
  const byNameServer = looking({ zone: answering('ETIMEOUT'), machine: answering('ENOTFOUND'), nameServer: answering('ESERVFAIL', '198.51.100.4', '192.0.2.7') });
  assert.equal(await byNameServer.lookups.find(HOST), '192.0.2.7', 'the name server itself, past what this machine\'s resolver keeps');
});

test('gives up on a name nobody finds once its time is out, with what this machine\'s resolver said, and records that', async () => {
  const { lookups, noted } = looking({ zone: answering('ENOTFOUND'), machine: answering('ENOTFOUND'), nameServer: answering('ENOTFOUND') }, { within: 20 });
  await assert.rejects(lookups.find(HOST), { code: 'ENOTFOUND', message: `ENOTFOUND ${HOST}` });
  assert.equal(noted.length, 1);
  assert.equal(noted[0].mark.found, null);
  assert.ok(noted[0].mark.zone.length > 1, 'asked again first');
  assert.match(noted[0].line, /^a name lookup failed, and held the test 0\.0 s, until it gave up: of git\./);
});

const failedOnce = (name, begun, ms, zone) => ({ mark: 'lookup', file: 'site', name, zone, machine: 'ENOTFOUND', nameServer: ['ESERVFAIL'], other: { name: 'elsewhere.example', said: '198.51.100.4' }, found: '192.0.2.7', begun, ms });

test('sums a run\'s failed lookups, the time they held it, those at once counted once, and which the zone\'s servers answered', () => {
  const marks = [
    { mark: 'step', file: 'site', ms: 90_000 },
    failedOnce('a.example.org', 1_000_000, 80_000, ['ETIMEOUT']),
    failedOnce('git.a.example.org', 1_040_000, 100_000, ['ETIMEOUT', '192.0.2.7']),
    failedOnce('a.example.org', 2_000_000, 10_000, ['ESERVFAIL', 'ETIMEOUT']),
  ];
  assert.equal(lookupsLine(marks), '3 name lookups failed, and held the run 2.5 min in all: 2 of a.example.org, which the zone\'s own servers never answered; 1 of git.a.example.org, which they answered once asked again');
  assert.equal(lookupsLine(marks.slice(0, 2)), '1 name lookup failed, and held the run 1.3 min in all: 1 of a.example.org, which the zone\'s own servers never answered');
});

const slowOnce = (name, begun, ms) => ({ mark: 'lookup', slow: true, file: 'site', name, zone: ['192.0.2.7'], found: '192.0.2.7', begun, ms });

test('tells a run\'s slow lookups apart from its failed ones', () => {
  const slow = [slowOnce('a.example.org', 1_000_000, 2_000), slowOnce('b.example.org', 1_001_000, 2_000), slowOnce('a.example.org', 1_500_000, 3_000)];
  assert.equal(lookupsLine(slow), '3 name lookups were slow, and held the run 6.0 s in all: 2 of a.example.org; 1 of b.example.org');
  assert.equal(lookupsLine([slow[0], failedOnce('a.example.org', 2_000_000, 10_000, ['ESERVFAIL'])]), '1 name lookup failed, and held the run 10.0 s in all: 1 of a.example.org, which the zone\'s own servers never answered. 1 name lookup was slow, and held the run 2.0 s in all: 1 of a.example.org');
});

test('says nothing of lookups in a run where none failed or was slow', () => {
  assert.equal(lookupsLine([]), null);
  assert.equal(lookupsLine([{ mark: 'step', file: 'site', ms: 90_000 }]), null);
});

test('says of a sample taken across failed or slow lookups how many they were and how long they held it, and nothing of another', () => {
  assert.deepEqual(heldBy([]), { mark: {}, said: '' });
  assert.deepEqual(heldBy([failedOnce('a.example.org', 1_000_000, 5_100, ['ETIMEOUT', '192.0.2.7'])]), {
    mark: { lookups: { failed: 1, slow: 0, heldMs: 5_100 } },
    said: '; taken across 1 failed name lookup, which held this machine 5.1 s of it, so its time is not the site\'s alone',
  });
  assert.equal(heldBy([failedOnce('a.example.org', 1_000_000, 5_000, []), failedOnce('b.example.org', 1_010_000, 5_000, [])]).said, '; taken across 2 failed name lookups, which held this machine 10.0 s of it, so its time is not the site\'s alone');
  assert.deepEqual(heldBy([slowOnce('a.example.org', 1_000_000, 2_000), slowOnce('b.example.org', 1_010_000, 2_000)]), {
    mark: { lookups: { failed: 0, slow: 2, heldMs: 4_000 } },
    said: '; taken across 2 slow name lookups, which held this machine 4.0 s of it, so its time is not the site\'s alone',
  });
  assert.match(heldBy([failedOnce('a.example.org', 1_000_000, 5_000, []), slowOnce('b.example.org', 1_010_000, 2_000)]).said, /^; taken across 1 failed and 1 slow name lookups, which held this machine 7\.0 s of it,/);
});

// A zone's own name server on this machine, which gives every host the address 192.0.2.7, or, where
// `silent`, no answer at all, and how many questions it was asked, handed to `work` with its address.
const servingZone = async (work, { silent = false } = {}) => {
  let asked = 0;
  const server = createSocket('udp4', (question, { address, port }) => {
    asked += 1;
    if (silent) return;
    const end = question.indexOf(0, 12) + 5;
    const answer = Buffer.concat([question.subarray(0, 2), Buffer.from([0x84, 0, 0, 1, 0, 1, 0, 0, 0, 0]), question.subarray(12, end), Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 0, 2, 7])]);
    server.send(answer, port, address);
  });
  await new Promise((bound) => server.bind(0, '127.0.0.1', bound));
  try {
    await work(`127.0.0.1:${server.address().port}`, () => asked);
  } finally {
    server.close();
  }
};

test('asks the zone\'s own servers themselves, having been told once where they are, and says so where it could not be told', async () => {
  await servingZone(async (server, asked) => {
    const told = [];
    const own = ownServers(() => 'example.org', { where: async (zone) => {
      told.push(zone);
      if (told.length === 1) failing('ESERVFAIL');
      return [server];
    } });
    await assert.rejects(own(HOST), { code: 'nothing, since its name server said ESERVFAIL of where they are' }, 'no fault of the zone\'s servers');
    assert.deepEqual([await own(HOST), await own(HOST)], ['192.0.2.7', '192.0.2.7']);
    assert.deepEqual([told, asked()], [['example.org', 'example.org'], 2]);
  });
});

test('asks the one of the zone\'s servers that answered last first, so that a silent one is waited for once', async () => {
  await servingZone(async (silent, askedSilent) => {
    await servingZone(async (server, asked) => {
      const own = ownServers(() => 'example.org', { where: async () => [silent, server], timeout: 100 });
      assert.deepEqual([await own(HOST), askedSilent(), asked()], ['192.0.2.7', 1, 1]);
      assert.deepEqual([await own(HOST), await own(`www.${HOST}`), askedSilent(), asked()], ['192.0.2.7', '192.0.2.7', 1, 3]);
    });
  }, { silent: true });
});
