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
//
// A run makes a fresh label below the zone, and every name it sets is below that label, so that it
// touches no record it did not make. What it makes it remembers as soon as it is made, and removes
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

// The lab the environment names: { servers, names, labels, label }, `label` the run's fresh one.
export function labFrom(environment) {
  const servers = SERVERS[environment.KONZILO_TEST_SERVERS];
  const names = NAMES[environment.KONZILO_TEST_DNS];
  if (!servers) throw new Error(`KONZILO_TEST_SERVERS names the adapter that makes the test's server, one of: ${Object.keys(SERVERS).join(', ')}`);
  if (!names) throw new Error(`KONZILO_TEST_DNS names the adapter that sets the test's records, one of: ${Object.keys(NAMES).join(', ')}`);
  const prefix = environment.KONZILO_TEST_PREFIX || 'server';
  if (!/^[a-z0-9](?:[a-z0-9-]{0,40}[a-z0-9])?$/.test(prefix)) throw new Error(`KONZILO_TEST_PREFIX is a label's start, lowercase letters, digits and inner hyphens: ${prefix}`);
  return {
    servers: servers(environment),
    names: names(environment),
    labels: labelsOf(environment.KONZILO_TEST_LABELS),
    label: `${prefix}-${randomBytes(3).toString('hex')}`,
  };
}

// What a run makes in `lab`, remembered as it is made, and removed by remove() whatever happened:
// { server(name, publicKey), point(names, address), remove() }.
export function made(lab, { log = () => {} } = {}) {
  const servers = [];
  const records = [];
  return {
    // A server named `name`, which `publicKey` signs in to, labelled with the lab's labels.
    // What is made is remembered as soon as the adapter says it is, so that a making that fails
    // after it removes it by its ID, and by its name where no ID is known.
    async server(name, publicKey) {
      const remembered = { id: null, key: null, name };
      servers.push(remembered);
      const server = await lab.servers.make({ name, labels: lab.labels, publicKey }, { made: (part) => Object.assign(remembered, part) });
      Object.assign(remembered, server);
      log(`made the server ${name}, ${server.id}, at ${server.ipv4}`);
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
