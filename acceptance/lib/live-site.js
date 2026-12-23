// The live copy (live-copy.js) as makeSite() gives a test its site (site.js, ADR 0014): the same
// object, its hosts the copy's own, with `live: true`, and Compose run on the server by its
// operator. The site stands already and whoever made it removes it, so a start and a removal do
// nothing. What only a site on this machine has, its folder, its settings and its ports, is
// refused, naming machineNeeded(), by which a test says that it needs it.
//
// The site is the only one the copy has, and each file of a run meets it as the one before left it.

import { spawnSync } from 'node:child_process';
import dns from 'node:dns';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { setDefaultCACertificates } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { THROWAWAY } from './live-copy.js';
import { shellWords } from './own-server.js';

// What a site with no templates and no site description of its own is built from.
const BUILT_IN = fileURLToPath(new URL('../../site-template/files/site-description.json', import.meta.url));
// The account a test signs in as where it names no one, an Admin, as a local copy's KONZILO_ACCOUNT.
const ACCOUNT = 'anna';

// Makes the people `listed`, as KONZILO_PEOPLE lists them, on the server, with `password`, as the
// seed makes a local copy's (src/people.js), where a server's own are its Admins' to add: each with
// a second factor whose key `state` keeps, so that `konzilo-code <login>` gives their code there
// too. It runs in a container of the seed's, with the instance's credential, which `state` keeps.
const peopleOnTheServer = (listed, password) => `
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { arrangement } from '/konzilo/src/arrangement.js';
import { enrolSecondFactor, must } from '/konzilo/src/forgejo.js';
import { ACCOUNT_NAME, peopleOf, seedPeople } from '/konzilo/src/people.js';

const { forgejo } = arrangement();
const known = (name) => (existsSync(join('/state', name)) ? readFileSync(join('/state', name), 'utf8').trim() : null);
const token = known('instance-token');
const call = async (method, path, body) => {
  const answer = await fetch(forgejo + '/api/v1' + path, {
    method,
    headers: { authorization: 'token ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await answer.text();
  return { status: answer.status, body: text && answer.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
};
await seedPeople(peopleOf({ KONZILO_PEOPLE: ${JSON.stringify(listed)} }), {
  call,
  teams: must('listing the teams', await call('GET', '/orgs/' + process.env.KONZILO_SITE + '/teams'), 200),
  enrol: (name, password) => enrolSecondFactor({ forgejo }, name, password),
  known,
  remember: (name, value) => {
    mkdirSync(dirname(join('/state', name)), { recursive: true, mode: 0o700 });
    writeFileSync(join('/state', name), value + '\\n');
    chmodSync(join('/state', name), 0o600);
  },
  passwordOf: () => ${JSON.stringify(password)},
  // As konzilo-code reads whose key is \`account-totp\`.
  account: known(ACCOUNT_NAME) ?? process.env.KONZILO_ACCOUNT ?? null,
  log: (line) => console.log(line),
});
`;

// Has this process reach the live copy `copy` as a visitor's computer would whose resolver and
// whose trusted certificates are the copy's: each of its hosts' names leads to its address, where
// it gives one, and a certificate is checked against its roots, where it gives any, and against
// nothing else. No check is turned off.
let reaching = false;
function reach(copy) {
  if (reaching) return;
  reaching = true;
  if (copy.roots) setDefaultCACertificates(copy.roots.map((file) => readFileSync(file, 'utf8')));
  if (!copy.address) return;
  const own = new Set(Object.values(copy.origins).map((origin) => new URL(origin).hostname));
  const family = isIP(copy.address);
  const { lookup } = dns;
  dns.lookup = (hostname, options, callback = options) => {
    if (!own.has(hostname)) return lookup(hostname, options, callback);
    return process.nextTick(() => (options?.all ? callback(null, [{ address: copy.address, family }]) : callback(null, copy.address, family)));
  };
}

// Refuses the live copy `copy` unless its server, which `onServer` runs a line of shell on, says that
// it is a throwaway one made for this very site at these very hosts (THROWAWAY, live-copy.js).
function isThrowaway(copy, onServer) {
  const refuse = (why) => {
    throw new Error(`the suite runs against a throwaway server alone, since it makes and removes people, posts and settings there, and nothing was changed on this one: ${why}`);
  };
  let made;
  try {
    made = JSON.parse(onServer(`cat ${THROWAWAY}`));
  } catch (error) {
    refuse(`it has no mark that says so, ${THROWAWAY}, which whoever makes a server for a run writes: ${error.message}`);
  }
  if (!isDeepStrictEqual(made, { name: copy.name, origins: copy.origins })) refuse(`its mark, ${THROWAWAY}, names ${JSON.stringify(made)}, and KONZILO_LIVE_COPY's file ${JSON.stringify({ name: copy.name, origins: copy.origins })}`);
}

// The live copy `copy` as makeSite() gives a site, with the people `people` lists, as makeSite()
// takes them, else the one Admin: no other person is changed.
export function liveSite(copy, { people = `${ACCOUNT}:admin` } = {}) {
  reach(copy);
  const onServer = (line, input = '') => {
    const [program, ...args] = copy.asOperator;
    const run = spawnSync(program, [...args, line], { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(`on the live copy, ${line.slice(0, 300)}: ${run.status ?? run.signal ?? run.error?.message}\n${run.stdout}\n${run.stderr}`);
    return run.stdout;
  };
  const compose = (...args) => onServer(`${copy.compose} ${shellWords(args)}`);
  const here = (what) => {
    throw new Error(`a live copy has no ${what} on this machine: a test that needs it says so by skip: machineNeeded('<why>') (acceptance/lib/live-copy.js)`);
  };
  // Before anything else is asked or changed there.
  isThrowaway(copy, onServer);
  onServer(`${copy.compose} run --rm --no-deps -T --entrypoint node seed --input-type=module -`, peopleOnTheServer(people, copy.password));
  return {
    name: copy.name,
    project: copy.name,
    live: true,
    origin: { ...copy.origins, mail: copy.mailbox },
    description: BUILT_IN,
    password: copy.password,
    steps: [],
    built: true,
    compose,
    up: () => '',
    code: (login = ACCOUNT) => compose('run', '--rm', '-T', 'code', login).trim().split('\n').at(-1),
    state: (file) => compose('run', '--rm', '-T', '--entrypoint', 'cat', 'code', `/state/${file}`).trim(),
    remove: () => [],
    get directory() { return here('folder'); },
    get env() { return here('settings'); },
    set: () => here('settings'),
    move: async () => here('ports'),
  };
}
