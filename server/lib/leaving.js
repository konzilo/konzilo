// A site taken off its server, as whoever leaves Konzilo's makers takes it (ADR 0006, ADR 0014): the
// first half of the exit test, on the budgets' site while its server is there (server/budgets.test.js).
// A visitor's forms and consents are planted, what the site holds is read, its owner's own command
// writes the archive, scrubbed, and the archive is brought here, beside what it has to bring back, for
// the second half, which imports it once the server is gone (server/lib/exit-run.js,
// server/exit.test.js). What was planted then goes from the site, whose own tests count theirs.
//
// The archive is not locked, since the site holds nobody's data but the test's; an archive's locks are
// the acceptance suite's to prove (acceptance/archive.test.js).

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { isDeepStrictEqual } from 'node:util';

import { consents, sendsForm } from '../../raise/lib/filled.js';
import { LEFT } from './exit-run.js';
import { asOwner } from './prepare.js';

const FORM = 'contact';
// The archive's name in the folder it is brought to.
export const ARCHIVE = 'site.konzilo';

async function asked({ get }, credential, address, method = 'GET') {
  const answer = await get(address, { method, headers: { authorization: credential, accept: 'application/json' } });
  const said = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${address}: ${answer.status} ${said.slice(0, 300)}`);
  return said ? JSON.parse(said) : null;
}

// What the site holds that whoever takes it has to find again, asked with an Admin's `credential`, as
// the archive names it wherever the site runs: `source`, the commit its content is at, which names
// every file and revision before it; its people and their roles; each post visitors meet; each
// submission of its form; and the records of the consent IDs `consentIds`. `site` is { origin, get,
// repository }, as the raise asks one (raise/lib/filled.js).
export async function holdsNow(site, { credential, consentIds }) {
  const { origin, repository } = site;
  const service = (path) => asked(site, credential, `${origin.admin}/_konzilo${path}`);
  const { commit } = await asked(site, credential, `${origin.git}/api/v1/repos/${repository}/branches/main`);
  const { people } = await service('/users');
  const { posts } = await service('/status');
  const { submissions } = await service(`/submissions/${FORM}`);
  const consentRecords = [];
  for (const id of consentIds) consentRecords.push(...(await service(`/consent-records?id=${id}`)).records);
  return {
    source: commit.id,
    people: people.map(({ login, name, role }) => ({ login, name, role })),
    posts: posts.filter(({ status }) => status === 'live').map(({ file, version, title, address }) => ({ file, version, title, address })),
    submissions,
    consentRecords,
  };
}

// Each of the posts `held` that is not among `now`, both as holdsNow() gives them, or reads otherwise
// there, a line each; a post that is only in `now`, saved since, is none.
export function lostOf(held, now) {
  return held.flatMap(({ file, ...was }) => {
    const found = now.find((post) => post.file === file);
    if (!found) return [`${file}, which is no longer out`];
    const { file: same, ...is } = found;
    return isDeepStrictEqual(is, was) ? [] : [`${file}, which was ${JSON.stringify(was)} and is ${JSON.stringify(is)}`];
  });
}

async function sha256Of(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Brings the file `there` on the server of `remote` to `here`, held to its bytes there.
async function bring(remote, there, here) {
  const [wanted] = (await remote.run(`sha256sum ${there}`, { quiet: true })).trim().split(/\s/);
  const [program, ...args] = remote.asOperator;
  const child = spawn(program, [...args, `cat ${there}`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const ended = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  await Promise.all([pipeline(child.stdout, createWriteStream(here, { mode: 0o600 })), ended]);
  if (await sha256Of(here) !== wanted) throw new Error(`the archive did not come here whole: ${there} on the server has the SHA-256 ${wanted}`);
}

// Takes `site`, as holdsNow() asks it, by its Admin's `credential`, off the server of `remote`, at the
// release `version`, into the folder `into` here: the archive, and LEFT, what the site held as it was
// made, with `person`, who is to be let in again. `there` is where its owner writes the archive on the
// server. An error says what stopped it, and then `into` holds no LEFT. Gives what LEFT holds.
export async function leave({ site, remote, credential, person, version, into, say, there = '/srv/konzilo/leaving/site.konzilo' }) {
  mkdirSync(into, { recursive: true, mode: 0o700 });
  // What it planted on the site, and the archive on the server, taken away.
  const cleared = async () => {
    await remote.run(`rm -f ${there}`, { quiet: true });
    const planted = (await asked(site, credential, `${site.origin.admin}/_konzilo/submissions/${FORM}`)).submissions.map(({ id }) => id);
    if (planted.length > 0) await asked(site, credential, `${site.origin.admin}/_konzilo/personal-data?ids=${planted.join(',')}`, 'DELETE');
  };
  let left;
  try {
    await sendsForm(site, 2);
    const consentIds = await consents(site, 2);
    const held = await holdsNow(site, { credential, consentIds });
    say(`exporting the site for leaving, scrubbed: ${held.posts.length.toLocaleString('en-GB')} posts, ${held.submissions.length} submissions and ${held.consentRecords.length} consent records`);
    const { status, said } = await asOwner(remote, `mkdir -p ${dirname(there)} && konzilo export --scrubbed --unlocked ${there}`);
    if (status !== 0) throw new Error(`the export for leaving ended with ${status}: ${said.trim()}`);
    await bring(remote, there, join(into, ARCHIVE));
    left = { site: site.repository.split('/')[0], version, person, consentIds, held };
  } catch (error) {
    await cleared().catch(() => {});
    throw error;
  }
  await cleared();
  writeFileSync(join(into, LEFT), `${JSON.stringify(left, null, 2)}\n`, { mode: 0o600 });
  return left;
}
