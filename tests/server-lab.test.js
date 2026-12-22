// The server test's seam to where it makes its servers and names (server/lib/lab.js, ADR 0003):
// adapters the environment chooses, none a default; a run that touches no record below another
// label than its own; and what it made removed by ID whatever happened. Against stand-ins for
// Hetzner's and ClouDNS's APIs, which answer as theirs do; the server test runs them for real.

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cloudnsNames } from '../server/lib/cloudns.js';
import { hetznerServers } from '../server/lib/hetzner.js';
import { labFrom, leftOf, made, namesTaken } from '../server/lib/lab.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the lab', () => {
  test('is chosen by the environment, with no adapter a default, and says what to set', () => {
    assert.throws(() => labFrom({}), /KONZILO_TEST_SERVERS.*hetzner/);
    assert.throws(() => labFrom({ KONZILO_TEST_SERVERS: 'hetzner', HCLOUD_TOKEN: 't' }), /KONZILO_TEST_DNS.*cloudns/);
    assert.throws(() => labFrom({ KONZILO_TEST_SERVERS: 'elsewhere' }), /KONZILO_TEST_SERVERS/);
    assert.throws(() => labFrom({ KONZILO_TEST_SERVERS: 'hetzner', KONZILO_TEST_DNS: 'cloudns', KONZILO_TEST_ZONE: 'example.org', CLOUDNS_AUTH_PASSWORD: 'p', CLOUDNS_SUB_AUTH_USER: 'u' }), /HCLOUD_TOKEN/);
  });

  test('makes a fresh label for each run, with the labels and the prefix given', () => {
    const environment = { KONZILO_TEST_SERVERS: 'hetzner', HCLOUD_TOKEN: 't', KONZILO_TEST_DNS: 'cloudns', KONZILO_TEST_ZONE: 'example.org', CLOUDNS_AUTH_PASSWORD: 'p', CLOUDNS_SUB_AUTH_USER: 'u' };
    const one = labFrom(environment);
    assert.match(one.label, /^server-[0-9a-f]{6}$/);
    assert.deepEqual(one.labels, { 'konzilo-test': 'server' });
    assert.notEqual(labFrom(environment).label, one.label);
    const given = labFrom({ ...environment, KONZILO_TEST_PREFIX: 't308', KONZILO_TEST_LABELS: 'konzilo-run=147, konzilo-ticket=308' });
    assert.match(given.label, /^t308-[0-9a-f]{6}$/);
    assert.deepEqual(given.labels, { 'konzilo-run': '147', 'konzilo-ticket': '308' });
    assert.throws(() => labFrom({ ...environment, KONZILO_TEST_PREFIX: 'Not a label' }), /KONZILO_TEST_PREFIX/);
  });

  test('takes an earlier run\'s label again for the file given one, each file its own, and a fresh one for a file given none', () => {
    const environment = { KONZILO_TEST_SERVERS: 'hetzner', HCLOUD_TOKEN: 't', KONZILO_TEST_DNS: 'cloudns', KONZILO_TEST_ZONE: 'example.org', CLOUDNS_AUTH_PASSWORD: 'p', CLOUDNS_SUB_AUTH_USER: 'u', KONZILO_TEST_PREFIX: 't308' };
    const again = { ...environment, KONZILO_TEST_NAMES: 'site=t308-abc123, budgets=t308-def456' };
    assert.equal(labFrom(again, 'site').label, 't308-abc123');
    assert.equal(labFrom(again, 'budgets').label, 't308-def456');
    assert.match(labFrom(again).label, /^t308-[0-9a-f]{6}$/, 'a lab asked for no file has a label of its own');
    assert.match(labFrom({ ...environment, KONZILO_TEST_NAMES: 'site=t308-abc123' }, 'budgets').label, /^t308-[0-9a-f]{6}$/);
    assert.deepEqual(namesTaken(again), { site: 't308-abc123', budgets: 't308-def456' });
    assert.deepEqual(namesTaken(environment), {});
    for (const wrong of ['t308-abc123', 'site=', 'other=t308-abc123', 'site=Not a label', 'site=t308-abc123.example', 'site=t308-abc123,budgets=t308-abc123', 'site=t308-abc123,budgets=t308-abc123-b', 'site=t308-abc123,site=t308-def456']) {
      assert.throws(() => labFrom({ ...environment, KONZILO_TEST_NAMES: wrong }, 'site'), /KONZILO_TEST_NAMES/, wrong);
    }
  });

  // A lab of stand-ins, which notes what each is asked, and fails `failing` of its removals.
  const standInLab = ({ failing = [] } = {}) => {
    const asked = [];
    return {
      asked,
      lab: {
        label: 'server-abc123',
        labels: { 'konzilo-test': 'server' },
        servers: {
          make: async ({ name, labels }) => (asked.push(['make', name, labels]), { id: 7, key: 8, name, ipv4: '192.0.2.7' }),
          remove: async (server) => {
            asked.push(['remove server', server.id, server.key, ...(server.id === null ? [server.name] : [])]);
            if (failing.includes('server')) throw new Error('refused');
          },
        },
        names: {
          zone: 'example.org',
          set: async ({ name, type, value }) => (asked.push(['set', name, type, value]), { id: `r-${name}`, name, type }),
          remove: async ({ id }) => {
            asked.push(['remove record', id]);
            if (failing.includes(id)) throw new Error('refused');
          },
          served: async () => true,
        },
      },
    };
  };

  test('says what is left of a run where the lab keeps servers and names: a server of one of its names, and a record below its label', async () => {
    const lab = {
      label: 'server-abc123',
      labels: { 'konzilo-test': 'server' },
      servers: { list: async (labels) => (assert.deepEqual(labels, { 'konzilo-test': 'server' }), [{ id: 1, name: 'server-abc123-b' }, { id: 2, name: 'server-def456' }, { id: 3, name: 'server-abc1234' }]) },
      names: { zone: 'example.org', below: async (label) => (assert.equal(label, 'server-abc123'), [{ id: '9', name: 'www.server-abc123.example.org', type: 'A' }]) },
    };
    assert.deepEqual(await leftOf(lab), ['the server server-abc123-b', 'the record www.server-abc123.example.org A']);
    assert.deepEqual(await leftOf({ ...lab, servers: { list: async () => [] }, names: { zone: 'example.org' } }), [], 'an adapter that lists no records is asked for none');
  });

  test('sets records below the run\'s own label alone, and removes what it made, by ID, records first', async () => {
    const { lab, asked } = standInLab();
    const run = made(lab);
    await run.server(lab.label, 'ssh-ed25519 AAAA');
    await run.point(['server-abc123.example.org', 'www.server-abc123.example.org'], '192.0.2.7');
    await assert.rejects(run.point(['www.example.org'], '192.0.2.7'), /not below the run's own label/);
    await assert.rejects(run.point(['server-abc123x.example.org'], '192.0.2.7'), /not below the run's own label/);
    await assert.rejects(run.point(['xserver-abc123.example.org'], '192.0.2.7'), /not below the run's own label/);
    await run.remove();
    assert.deepEqual(asked, [
      ['make', 'server-abc123', { 'konzilo-test': 'server' }],
      ['set', 'server-abc123.example.org', 'A', '192.0.2.7'],
      ['set', 'www.server-abc123.example.org', 'A', '192.0.2.7'],
      ['remove record', 'r-server-abc123.example.org'],
      ['remove record', 'r-www.server-abc123.example.org'],
      ['remove server', 7, 8],
    ]);
  });

  // A second server, for a backup's destination and its restore (ADR 0099), made once the lab has
  // room, and the site's names led to it alone.
  test('makes a server once there is room among those it counts, and leads names to another server alone', async () => {
    const { lab, asked } = standInLab();
    let running = 3;
    lab.room = { most: 3, among: { 'konzilo-run': '147' } };
    lab.servers.list = async (labels) => (asked.push(['list', labels]), Array.from({ length: running -= 1 }, (unused, at) => ({ id: at })));
    const run = made(lab);
    await run.server(`${lab.label}-b`, 'key');
    assert.deepEqual(asked.filter(([what]) => what === 'list').length, 1, 'two of three ran, so there was room');
    await run.point(['server-abc123.example.org'], '192.0.2.7');
    await run.repoint(['server-abc123.example.org'], '192.0.2.8');
    assert.deepEqual(asked.filter(([what]) => what !== 'list').slice(1), [
      ['set', 'server-abc123.example.org', 'A', '192.0.2.7'],
      ['remove record', 'r-server-abc123.example.org'],
      ['set', 'server-abc123.example.org', 'A', '192.0.2.8'],
    ]);
  });

  // A run that measures the budgets takes one server type alone (ADR 0005): where no location has
  // room for it, it waits and asks again, and never takes another type.
  test('asks again a while later where no location has room for the server, as where the project has reached a limit', async () => {
    const said = [];
    const { lab } = standInLab();
    const refusals = ['Hetzner placed the server nowhere:\ncpx32 at hel1: 412', 'Hetzner answered POST /servers with 403: Primary IP limit exceeded'];
    const asked = [];
    lab.servers.make = async (wanted) => {
      asked.push(wanted);
      if (refusals.length > 0) throw new Error(refusals.shift());
      return { id: 7, key: 8, name: wanted.name, ipv4: '192.0.2.7', type: wanted.type, location: 'hel1' };
    };
    const server = await made(lab, { log: (line) => said.push(line), every: 1 }).server(lab.label, 'key', { type: 'cpx32' });
    assert.deepEqual([server.type, asked.length, asked.every(({ type }) => type === 'cpx32')], ['cpx32', 3, true]);
    assert.match(said[0], /^waiting for room for server-abc123: Hetzner placed the server nowhere/);
    assert.match(said[1], /^waiting for room for server-abc123: .*Primary IP limit exceeded/);
    const never = standInLab();
    never.lab.servers.make = async () => {
      throw new Error('Hetzner answered POST /servers with 422: invalid input');
    };
    await assert.rejects(made(never.lab, { every: 1 }).server(never.lab.label, 'key'), /422/);
  });

  test('removes all it can, and names what it could not', async () => {
    const { lab, asked } = standInLab({ failing: ['r-server-abc123.example.org'] });
    const run = made(lab);
    await run.server(lab.label, 'key');
    await run.point(['server-abc123.example.org'], '192.0.2.7');
    await assert.rejects(run.remove(), /server-abc123\.example\.org: refused/);
    assert.ok(asked.some(([what]) => what === 'remove server'), 'the server goes all the same');
  });

  // A making that fails after the server was made, as a wait for it to run that Hetzner does not
  // answer, leaves the server and its key: what was made is removed by its ID, as soon as one is
  // known, and by its name where none is.
  test('removes a server whose making failed after it was made, by its ID, and by its name where no ID is known', async () => {
    const said = [];
    const { lab, asked } = standInLab();
    lab.servers.make = async ({ name }, { made: noted }) => {
      noted({ key: 8 });
      noted({ id: 7 });
      throw new Error(`Hetzner answered GET /servers/7 for ${name} with 503`);
    };
    const run = made(lab, { log: (line) => said.push(line) });
    await assert.rejects(run.server(lab.label, 'key'), /503/);
    await run.remove();
    assert.deepEqual(asked, [['remove server', 7, 8]]);
    assert.deepEqual(said, ['removed the server server-abc123']);

    const nothing = standInLab();
    nothing.lab.servers.make = async () => {
      throw new Error('no answer within 30 s');
    };
    const unknown = made(nothing.lab);
    await assert.rejects(unknown.server(nothing.lab.label, 'key'), /no answer/);
    await unknown.remove();
    assert.deepEqual(nothing.asked, [['remove server', null, null, 'server-abc123']]);
  });
});

describe('Hetzner\'s adapter', () => {
  // A stand-in for Hetzner Cloud's API, with no room for `full`, each `type@location`, and, where
  // `unwell`, no answer but 503 to a question about the server it made.
  const standIn = ({ full = [], unwell = false } = {}) => {
    const asked = [];
    const get = async (url, init = {}) => {
      const { pathname, search, searchParams } = new URL(url);
      const method = init.method ?? 'GET';
      asked.push(`${method} ${pathname}${search}`);
      assert.equal(init.headers.authorization, 'Bearer token');
      const body = init.body ? JSON.parse(init.body) : null;
      if (method === 'POST' && pathname === '/v1/ssh_keys') return json({ ssh_key: { id: 11, name: body.name } }, 201);
      if (method === 'POST' && pathname === '/v1/servers') {
        if (full.includes(`${body.server_type}@${body.location}`)) return json({ error: { code: 'resource_unavailable', message: 'error during placement' } }, 412);
        return json({ server: { id: 22, status: 'initializing', public_net: { ipv4: { ip: '192.0.2.22' }, ipv6: { ip: '2001:db8::/64' } } } }, 201);
      }
      if (method === 'GET' && pathname === '/v1/servers/22') return unwell ? json({ error: { code: 'unavailable', message: 'try again' } }, 503) : json({ server: { id: 22, status: 'running' } });
      if (method === 'GET' && pathname === '/v1/servers' && searchParams.has('name')) return json({ servers: searchParams.get('name') === 'server-abc123' ? [{ id: 22, name: 'server-abc123' }] : [] });
      if (method === 'GET' && pathname === '/v1/ssh_keys') return json({ ssh_keys: searchParams.get('name') === 'server-abc123' ? [{ id: 11, name: 'server-abc123' }] : [] });
      if (method === 'GET' && pathname === '/v1/servers') return json({ servers: [{ id: 22, name: 'server-abc123' }] });
      if (method === 'DELETE') return json({}, 200);
      throw new Error(`the stand-in has no ${method} ${pathname}`);
    };
    return { asked, get };
  };
  const environment = { HCLOUD_TOKEN: 'token', KONZILO_TEST_LOCATION: 'hel1,nbg1', KONZILO_TEST_SERVER_TYPE: 'cx33,cpx32' };

  test('makes a server with a key of its own, trying the next type and location where one has no room', async () => {
    const hetzner = standIn({ full: ['cx33@hel1', 'cpx32@hel1'] });
    const servers = hetznerServers(environment, { get: hetzner.get });
    const server = await servers.make({ name: 'server-abc123', labels: { 'konzilo-test': 'server' }, publicKey: 'ssh-ed25519 AAAA' });
    assert.deepEqual(server, { id: 22, name: 'server-abc123', key: 11, ipv4: '192.0.2.22', ipv6: '2001:db8::/64', type: 'cx33', location: 'nbg1' });
    assert.deepEqual(hetzner.asked.filter((line) => line.startsWith('POST')), ['POST /v1/ssh_keys', 'POST /v1/servers', 'POST /v1/servers', 'POST /v1/servers']);
    await servers.remove(server);
    assert.deepEqual(hetzner.asked.filter((line) => line.startsWith('DELETE')), ['DELETE /v1/servers/22', 'DELETE /v1/ssh_keys/11']);
  });

  // A run that measures the budgets keeps to the one type they were set on (ADR 0005).
  test('makes a server of one type alone where asked, trying it at each location in turn', async () => {
    const hetzner = standIn({ full: ['cpx32@hel1'] });
    const server = await hetznerServers(environment, { get: hetzner.get }).make({ name: 'server-abc123', labels: {}, publicKey: 'k', type: 'cpx32' });
    assert.deepEqual([server.type, server.location], ['cpx32', 'nbg1']);
    const tried = hetzner.asked.filter((line) => line === 'POST /v1/servers');
    assert.equal(tried.length, 2, 'cpx32 at hel1, then at nbg1, and no cx33');
    const none = standIn({ full: ['cpx32@hel1', 'cpx32@nbg1'] });
    await assert.rejects(hetznerServers(environment, { get: none.get }).make({ name: 'server-abc123', labels: {}, publicKey: 'k', type: 'cpx32' }), /placed the server nowhere:\ncpx32 at hel1: .*\ncpx32 at nbg1: [^\n]*$/);
  });

  test('removes the key it made where no location has room, and says where it tried', async () => {
    const hetzner = standIn({ full: ['cx33@hel1', 'cpx32@hel1', 'cx33@nbg1', 'cpx32@nbg1'] });
    await assert.rejects(hetznerServers(environment, { get: hetzner.get }).make({ name: 'server-abc123', labels: {}, publicKey: 'k' }), /placed the server nowhere[\s\S]*cpx32 at nbg1/);
    assert.deepEqual(hetzner.asked.filter((line) => line.startsWith('DELETE')), ['DELETE /v1/ssh_keys/11']);
  });

  test('says what it made as soon as Hetzner answers, and removes the server and its key where it fails to see it run', async () => {
    const hetzner = standIn({ unwell: true });
    const noted = [];
    await assert.rejects(hetznerServers(environment, { get: hetzner.get }).make({ name: 'server-abc123', labels: {}, publicKey: 'k' }, { made: (part) => noted.push(part) }), /503/);
    assert.deepEqual(noted, [{ key: 11 }, { id: 22, ipv4: '192.0.2.22', ipv6: '2001:db8::/64' }]);
    assert.deepEqual(hetzner.asked.filter((line) => line.startsWith('DELETE')), ['DELETE /v1/servers/22', 'DELETE /v1/ssh_keys/11']);
  });

  test('removes a server and its key by their name where it knows no ID, and nothing where there is none', async () => {
    const hetzner = standIn();
    const servers = hetznerServers(environment, { get: hetzner.get });
    await servers.remove({ id: null, key: null, name: 'server-abc123' });
    assert.deepEqual(hetzner.asked, [
      'GET /v1/servers?name=server-abc123',
      'DELETE /v1/servers/22',
      'GET /v1/ssh_keys?name=server-abc123',
      'DELETE /v1/ssh_keys/11',
    ]);
    hetzner.asked.length = 0;
    await servers.remove({ name: 'server-def456' });
    assert.deepEqual(hetzner.asked, ['GET /v1/servers?name=server-def456', 'GET /v1/ssh_keys?name=server-def456']);
  });

  test('lists the servers with every one of the labels', async () => {
    const hetzner = standIn();
    assert.deepEqual(await hetznerServers(environment, { get: hetzner.get }).list({ 'konzilo-run': '147', 'konzilo-ticket': '308' }), [{ id: 22, name: 'server-abc123' }]);
    assert.deepEqual(hetzner.asked, [`GET /v1/servers?label_selector=${encodeURIComponent('konzilo-run=147,konzilo-ticket=308')}&per_page=50`]);
  });
});

describe('ClouDNS\'s adapter', () => {
  const environment = { KONZILO_TEST_ZONE: 'example.org', CLOUDNS_SUB_AUTH_USER: 'tester', CLOUDNS_AUTH_PASSWORD: 'secret' };
  // A stand-in for ClouDNS's API: every answer 200, a refusal said in its body.
  const standIn = () => {
    const asked = [];
    const get = async (url, init) => {
      const method = new URL(url).pathname.slice(1);
      const form = Object.fromEntries(new URLSearchParams(init.body.toString()));
      assert.equal(form['sub-auth-user'], 'tester');
      assert.equal(form['auth-password'], 'secret');
      assert.equal(form['domain-name'], 'example.org');
      asked.push([method, form]);
      if (method === 'dns/add-record.json') return json({ status: 'Success', data: { id: 501 } });
      if (method === 'dns/delete-record.json') return json(form['record-id'] === '404' ? { status: 'Failed', statusDescription: 'Invalid record-id param.' } : { status: 'Success' });
      if (method === 'dns/is-updated.json') return json(true);
      if (method === 'dns/records.json') {
        return json({
          601: { id: '601', type: 'A', host: 'server-abc123', record: '192.0.2.7', ttl: '60' },
          602: { id: '602', type: 'A', host: 'git.cms.server-abc123', record: '192.0.2.7', ttl: '60' },
          603: { id: '603', type: 'A', host: 'other-server-abc123', record: '192.0.2.8', ttl: '60' },
          604: { id: '604', type: 'NS', host: '', record: 'ns1.example.net', ttl: '3600' },
        });
      }
      return json({ status: 'Failed', statusDescription: 'Unknown method.' });
    };
    return { asked, get };
  };

  test('sets an A record by its name below the zone, for a minute, and removes it by its ID', async () => {
    const cloudns = standIn();
    const names = cloudnsNames(environment, { get: cloudns.get });
    const record = await names.set({ name: 'www.server-abc123.example.org', type: 'A', value: '192.0.2.7' });
    assert.deepEqual(record, { id: '501', name: 'www.server-abc123.example.org', type: 'A' });
    const [[method, form]] = cloudns.asked;
    assert.equal(method, 'dns/add-record.json');
    assert.deepEqual([form['record-type'], form.host, form.record, form.ttl], ['A', 'www.server-abc123', '192.0.2.7', '60']);
    await names.remove(record);
    await names.remove({ id: '404' });
    assert.equal(await names.served(), true);
    await assert.rejects(names.set({ name: 'www.example.com', type: 'A', value: '192.0.2.7' }), /not below the zone/);
  });

  test('lists the records below a run\'s label alone, so that a run can tell that it left none', async () => {
    const names = cloudnsNames(environment, { get: standIn().get });
    assert.deepEqual(await names.below('server-abc123'), [
      { id: '601', name: 'server-abc123.example.org', type: 'A' },
      { id: '602', name: 'git.cms.server-abc123.example.org', type: 'A' },
    ]);
    assert.deepEqual(await cloudnsNames(environment, { get: async () => json([]) }).below('server-abc123'), [], 'a zone with no records');
  });

  test('needs the zone and a sub-user, and says so', () => {
    assert.throws(() => cloudnsNames({ KONZILO_TEST_ZONE: 'example.org' }), /CLOUDNS_AUTH_PASSWORD/);
  });
});

// Let's Encrypt's staging roots, which the server test checks every certificate against, and its
// browsers and the site's own programs trust there: each a root, as letsencrypt.org gives it.
test('keeps Let\'s Encrypt\'s staging roots, each a root of its own, by its fingerprint', () => {
  const folder = fileURLToPath(new URL('../server/roots/letsencrypt-staging/', import.meta.url));
  const roots = Object.fromEntries(readdirSync(folder).sort().map((file) => {
    const certificate = new X509Certificate(readFileSync(join(folder, file)));
    assert.equal(certificate.subject, certificate.issuer, `${file} is a root`);
    assert.equal(certificate.ca, true, file);
    return [file, certificate.fingerprint256];
  }));
  assert.deepEqual(roots, {
    'bogus-broccoli-x2.pem': '9B:2A:33:9F:E6:A3:E8:55:85:C4:CD:75:53:6C:B8:C1:CF:7C:D6:03:B9:A6:4B:EC:25:21:85:8A:E4:8D:A8:5D',
    'pretend-pear-x1.pem': 'E7:05:70:A9:89:F8:56:5A:AB:DF:7C:AE:27:AB:D1:62:18:72:D6:A3:F8:11:E3:FE:F2:7E:3D:BA:02:91:21:98',
    'yearning-yucca-ye.pem': 'B5:9B:FC:0B:A5:2D:AF:84:98:53:B7:32:4A:91:E8:2F:03:1D:B3:39:7F:35:64:41:57:35:2C:DE:63:84:B5:6C',
    'yonder-yam-yr.pem': 'EF:11:5F:B5:9E:04:0F:F3:9D:15:FD:8F:3E:F5:40:63:C7:04:32:1D:83:CB:08:12:13:27:2F:77:D3:09:16:72',
  });
});
