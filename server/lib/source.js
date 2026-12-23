// The content of the budgets' site brought into its source repository, and the build of it
// (server/budgets.test.js): written on this machine (server/lib/content.js), pushed there in one
// commit as the seed pushes a local copy's demo content, and followed to the release visitors get.

import assert from 'node:assert/strict';

import { compose, PLACES, upload } from './prepare.js';
import { until } from './run.js';

// Where the server keeps the content the test pushes, outside the site's folder, readable by the
// containers' user; and where the push clones the source repository, on the server's disk, since
// the container's temporary folder, in memory, holds less than the photographs twice over, as a
// clone with them holds them.
const CONTENT = '/var/tmp/konzilo-budget-content';
const CLONE = '/var/tmp/konzilo-budget-clone';

// Pushes the content in CONTENT to the source repository of the site `site`, in one commit: from a
// container of the seed's own, in the web server's network, with the instance's credential, each
// original by Git LFS, at the address an LFS answer names, which the CA's roots the server's
// settings name are checked against, from a clone in CLONE. With ALONE=yes, what the source held
// goes, but the lines that keep every original in Git LFS. It says the commit.
const PUSH = (site) => [
  'set -e',
  'export HOME=/tmp/home GIT_TERMINAL_PROMPT=0',
  'mkdir -p "$HOME"',
  'if [ -n "${KONZILO_CERTIFICATE_ROOTS:-}" ]; then export GIT_SSL_CAINFO="$KONZILO_CERTIFICATE_ROOTS" GIT_SSL_CAPATH=/etc/ssl/certs; fi',
  'export GIT_CONFIG_COUNT=4 GIT_CONFIG_KEY_0=http.extraHeader GIT_CONFIG_KEY_1=user.name GIT_CONFIG_VALUE_1=Konzilo GIT_CONFIG_KEY_2=user.email GIT_CONFIG_VALUE_2=konzilo@localhost.invalid GIT_CONFIG_KEY_3=advice.ignoredHook GIT_CONFIG_VALUE_3=false',
  'GIT_CONFIG_VALUE_0="Authorization: Basic $(printf \'konzilo:%s\' "$(cat /state/instance-token)" | base64 -w0)"',
  'export GIT_CONFIG_VALUE_0',
  `git clone --quiet http://forgejo:3000/${site}/source.git /clone/source`,
  'cd /clone/source',
  'git lfs install --local --skip-repo >/dev/null',
  'if [ "${ALONE:-}" = yes ]; then git rm -r --quiet -- . ":(exclude).gitattributes"; fi',
  'cp -R /content/. .',
  'git add --all',
  'git commit --quiet --message="Add the content the site is asked for"',
  // LFS's hooks are not installed, so LFS is pushed by name.
  'git lfs push --all origin main >/dev/null',
  'git push --quiet origin main',
  'git rev-parse HEAD',
].join('\n');

// Brings the content in the folder `folder` here to the server, for pushContent().
export async function sendContent(remote, folder) {
  await upload(remote, folder, ['.'], CONTENT);
  await remote.run(`chmod -R a+rX ${CONTENT} && mkdir -p -m 1777 ${CLONE}`, { quiet: true });
}

// Pushes what sendContent() brought to the source of the site named `site`, beside what it holds,
// or, `alone`, in its place: the commit.
export async function pushContent(remote, site, { alone = false } = {}) {
  const said = await compose(remote, PLACES.site, `run --rm --no-deps -T ${alone ? '--env ALONE=yes ' : ''}--volume ${CONTENT}:/content:ro --volume ${CLONE}:/clone --entrypoint sh seed -s`, { input: PUSH(site) });
  await remote.run(`rm -rf ${CONTENT} ${CLONE}`, { quiet: true });
  const commit = said.trim().split('\n').at(-1);
  assert.match(commit, /^[0-9a-f]{40}$/);
  return commit;
}

// The record of the last build, as the builder keeps it.
const published = async (remote) => JSON.parse(await compose(remote, PLACES.site, 'exec -T builder cat /control/published.json', { quiet: true }));

// The build of `commit`, once its release is what visitors get. Where the build stopped since
// most of the site's posts would go, `removes` confirms it, as an operator who means it does, by
// the deletion's code (ADR 0028).
export async function buildOf(remote, commit, { within = 900_000, removes = false } = {}) {
  const recorded = (holds) => until(`a build of ${commit}`, async () => {
    const last = await published(remote);
    return last.source === commit && holds(last) && last;
  }, within, 5000);
  let record = await recorded(() => true);
  if (removes && record.stopped) {
    await compose(remote, PLACES.site, `exec -T builder node /konzilo/bin/konzilo-confirm.js ${record.stopped.code}`, { quiet: true });
    record = await recorded(({ stopped }) => !stopped);
  }
  assert.equal(record.outcome, 'live', JSON.stringify(record));
  return record;
}
