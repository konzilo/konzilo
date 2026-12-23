// The server test's seam to where it makes its servers and names (ADR 0003): one adapter that
// makes a server and one that sets DNS records, each chosen by the environment, none a default, so
// that anyone may run the test with their own, or by hand. Hetzner's and ClouDNS's are those Kntnt
// uses, for its lab project and its test zone (docs/agents/autonomy.md).
//
//   KONZILO_TEST_SERVERS   the adapter that makes a server: hetzner (server/lib/hetzner.js)
//   KONZILO_TEST_DNS       the adapter that sets records: cloudns (server/lib/cloudns.js)
//   KONZILO_TEST_LABELS    the labels each server and key is made with, key=value apart by commas,
//                          `konzilo-test=server` where none are given
//   KONZILO_TEST_PREFIX    what each run's fresh label below the zone starts with, `server` unless set
//   KONZILO_TEST_MOST_SERVERS  how many servers may run at once among those with the labels
//                          KONZILO_TEST_MOST_AMONG names, key=value apart by commas, this run's
//                          among them; a server is made once there is room, and with neither set,
//                          at once
//   KONZILO_TEST_NAMES     the label of an ended run each file takes again in place of a fresh one,
//                          `site=<label>,budgets=<label>`, either or both: Let's Encrypt counts a
//                          certificate for a name it has issued one for as a renewal, against that
//                          name's 5 a week and not the zone's 50 (server/lib/certificates.js)
//
// A run makes a fresh label below the zone, or takes an ended run's again, of which nothing may be
// left (scripts/server.js), and every name it sets is below that label, so that it touches no
// record it did not make. What it makes it remembers as soon as it is made, and removes
// by ID whatever happened, a server by its name where no ID is known: the server, its key, and each
// record.

import { randomBytes } from 'node:crypto';

import { cloudnsNames } from './cloudns.js';
import { hetznerServers } from './hetzner.js';

const SERVERS = { hetzner: hetznerServers };
const NAMES = { cloudns: cloudnsNames };

const labelsOf = (text) => Object.fromEntries((text || 'konzilo-test=server').split(',').map((pair) => pair.trim()).filter(Boolean).map((pair) => {
  const [key, value = ''] = pair.split('=');
  return [key.trim(), value.trim()];
}));

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?$/;
const FILES = ['site', 'budgets', 'timer'];

// The label of an ended run each file takes again, by the file, as KONZILO_TEST_NAMES gives them;
// nothing for a file given none. Two files never share names, nor may one's hold the other's, since
// each file removes what is at its own label or below it.
export function namesTaken(environment) {
  const pairs = (environment.KONZILO_TEST_NAMES || '').split(',').map((pair) => pair.trim()).filter(Boolean).map((pair) => pair.split('='));
  const taken = Object.fromEntries(pairs);
  const labels = Object.values(taken);
  const apart = labels.every((one, at) => labels.every((other, beside) => at === beside || (one !== other && !one.startsWith(`${other}-`))));
  if (pairs.some((pair) => pair.length !== 2 || !FILES.includes(pair[0]) || !LABEL.test(pair[1])) || labels.length !== pairs.length || !apart) throw new Error(`KONZILO_TEST_NAMES gives a file the label of an ended run, site=<label>,budgets=<label>, a label of its own for each: ${environment.KONZILO_TEST_NAMES}`);
  return taken;
}

// The lab the environment names: { servers, names, labels, label }, `label` the run's fresh one, or
// the ended run's that `file`, one of FILES, takes again.
export function labFrom(environment, file = null) {
  const servers = SERVERS[environment.KONZILO_TEST_SERVERS];
  const names = NAMES[environment.KONZILO_TEST_DNS];
  if (!servers) throw new Error(`KONZILO_TEST_SERVERS names the adapter that makes the test's server, one of: ${Object.keys(SERVERS).join(', ')}`);
  if (!names) throw new Error(`KONZILO_TEST_DNS names the adapter that sets the test's records, one of: ${Object.keys(NAMES).join(', ')}`);
  const prefix = environment.KONZILO_TEST_PREFIX || 'server';
  if (!LABEL.test(prefix)) throw new Error(`KONZILO_TEST_PREFIX is a label's start, lowercase letters, digits and inner hyphens: ${prefix}`);
  const most = environment.KONZILO_TEST_MOST_SERVERS ? Number(environment.KONZILO_TEST_MOST_SERVERS) : null;
  if (most !== null && !(Number.isInteger(most) && most > 0 && environment.KONZILO_TEST_MOST_AMONG)) throw new Error('KONZILO_TEST_MOST_SERVERS is a whole number from 1, with KONZILO_TEST_MOST_AMONG naming the labels of the servers it counts');
  return {
    servers: servers(environment),
    names: names(environment),
    labels: labelsOf(environment.KONZILO_TEST_LABELS),
    label: namesTaken(environment)[file] ?? `${prefix}-${randomBytes(3).toString('hex')}`,
    room: most === null ? null : { most, among: labelsOf(environment.KONZILO_TEST_MOST_AMONG) },
  };
}

// Waits until fewer servers than the lab's room allows run among those it counts, looking every
// `every` ms, for `within` ms at most.
async function roomIn(lab, { every = 30_000, within = 3_600_000, log = () => {} } = {}) {
  if (!lab.room) return;
  const deadline = Date.now() + within;
  for (let told = false; ; told = true) {
    const running = (await lab.servers.list(lab.room.among)).length;
    if (running < lab.room.most) return;
    if (Date.now() > deadline) throw new Error(`no room for another server within ${within / 1000} s: ${running} of ${lab.room.most} run`);
    if (!told) log(`waiting for room for another server: ${running} of ${lab.room.most} run`);
    await new Promise((go) => setTimeout(go, every));
  }
}

// What is left of the run of `lab`'s label where the lab keeps servers and names: each server with
// the lab's labels named by the label or by a name that starts with it and a hyphen, and each record
// at or below the label, where the adapter that sets them lists them; none where nothing is.
export async function leftOf(lab) {
  const servers = (await lab.servers.list(lab.labels)).filter(({ name }) => name === lab.label || name.startsWith(`${lab.label}-`));
  const records = lab.names.below ? await lab.names.below(lab.label) : [];
  return [...servers.map(({ name }) => `the server ${name}`), ...records.map(({ name, type }) => `the record ${name} ${type}`)];
}

// What a run makes in `lab`, remembered as it is made, and removed by remove() whatever happened:
// { server(name, publicKey), point(names, address), repoint(names, address), served(), remove() }.
// A making the provider refuses for want of room is asked again every `every` ms.
export function made(lab, { log = () => {}, every = 30_000 } = {}) {
  const servers = [];
  const records = [];
  return {
    // A server named `name`, which `publicKey` signs in to, labelled with the lab's labels, made once
    // the lab has room for it, and again a while later where the provider says the project has
    // reached a limit, such as of its addresses, or that it has room for the server nowhere, as for a
    // type it is asked for alone, which is never changed for another. `options`, as the adapter takes
    // them, such as { ipv6: false } and { type }. What is made is remembered as soon as the adapter says it is, so that a making
    // that fails after it removes it by its ID, and by its name where no ID is known.
    async server(name, publicKey, options = {}) {
      await roomIn(lab, { log });
      const remembered = { id: null, key: null, name };
      servers.push(remembered);
      let server;
      for (const deadline = Date.now() + 1_800_000; ;) {
        try {
          server = await lab.servers.make({ name, labels: lab.labels, publicKey, ...options }, { made: (part) => Object.assign(remembered, part) });
          break;
        } catch (error) {
          if (!/limit exceeded|placed the server nowhere/i.test(error.message) || Date.now() > deadline) throw error;
          log(`waiting for room for ${name}: ${error.message}`);
          await new Promise((go) => setTimeout(go, every));
        }
      }
      Object.assign(remembered, server);
      log(`made the server ${name}, ${server.id}, at ${server.ipv4}${server.type ? `, ${server.type} at ${server.location}` : ''}`);
      return server;
    },
    // Each of `names` leads to `address` by an A record, set below the run's label alone.
    async point(names, address) {
      for (const name of names) {
        const own = `${lab.label}.${lab.names.zone}`;
        if (name !== own && !name.endsWith(`.${own}`)) throw new Error(`${name} is not below the run's own label`);
        records.push(await lab.names.set({ name, type: 'A', value: address }));
        log(`set ${name} A ${address}`);
      }
    },
    // Leads each of `names` to `address` alone: the records the run set for them go, and new ones
    // are set, as a site moved to another server is.
    async repoint(names, address) {
      for (const record of records.filter((one) => names.includes(one.name))) {
        await lab.names.remove(record);
        records.splice(records.indexOf(record), 1);
        log(`removed ${record.name} ${record.type}`);
      }
      await this.point(names, address);
    },
    // Waits until every server of the zone answers with what was set.
    async served(within = 600_000) {
      const deadline = Date.now() + within;
      while (!await lab.names.served()) {
        if (Date.now() > deadline) throw new Error(`the zone's servers did not all answer with the run's records within ${within / 1000} s`);
        await new Promise((go) => setTimeout(go, 5000));
      }
    },
    // Removes every record and server made, by ID, a server by its name where no ID is known, and
    // says what could not be.
    async remove() {
      const failed = [];
      for (const record of records.splice(0)) {
        try {
          await lab.names.remove(record);
          log(`removed ${record.name} ${record.type}`);
        } catch (error) {
          failed.push(`${record.name}: ${error.message}`);
        }
      }
      for (const server of servers.splice(0)) {
        try {
          await lab.servers.remove(server);
          log(`removed the server ${server.name}`);
        } catch (error) {
          failed.push(`${server.name}: ${error.message}`);
        }
      }
      if (failed.length > 0) throw new Error(`not removed, which must be by hand:\n${failed.join('\n')}`);
    },
  };
}
