// The site repository of the server test, whose developer the test is: a site made by this
// checkout's `konzilo new-site` for a major, with the built-in templates written out as its own by
// `konzilo eject`, as a developer who changes them makes one, and what the test adds, committed, in
// a folder here; served from a bare clone of it by Git's plain HTTP, read-only, at a port on this
// machine's loopback, which a server reaches through a tunnel at the same port. A change is a
// commit here, pushed to the bare clone, as a developer pushes to the repository a server pulls
// from.

import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

import { majorOf } from '../../src/launcher/pick.js';

const AUTHOR = { GIT_AUTHOR_NAME: 'Server Test', GIT_AUTHOR_EMAIL: 'server-test@example.org', GIT_COMMITTER_NAME: 'Server Test', GIT_COMMITTER_EMAIL: 'server-test@example.org' };

// Makes the site `name` for the major of the release `version` by this checkout `core`'s command,
// its templates its own, with `files`, { path: text }, committed as `message`, and serves it: {
// port, address, work, head(), read(path), commit(message, change), nameMajor(major), revert(),
// remove() }, `address` what a server clones, and `work` the clone here.
export async function siteRepository({ core, name, version, files = {}, message = 'Add the server test\'s own files' }) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-site-'));
  const work = join(folder, name);
  const bare = join(folder, 'served', `${name}.git`);
  const git = (...args) => execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...AUTHOR } });
  const konzilo = (cwd, ...args) => execFileSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd, stdio: 'pipe', env: { ...process.env, ...AUTHOR, KONZILO_RELEASE: version, KONZILO_SITE_DIR: '' } });
  const publish = () => {
    git('push', '--quiet', 'origin', 'HEAD:main');
    execFileSync('git', ['update-server-info'], { cwd: bare });
  };
  konzilo(folder, 'new-site', '--major', majorOf(version), name);
  konzilo(work, 'eject');
  for (const [path, text] of Object.entries(files)) writeFileSync(join(work, path), text);
  git('add', '--all');
  git('commit', '--quiet', '--message', message);
  git('branch', '--move', 'main');
  execFileSync('git', ['clone', '--quiet', '--bare', work, bare]);
  execFileSync('git', ['update-server-info'], { cwd: bare });
  git('remote', 'add', 'origin', bare);

  // Git's plain HTTP: each file of the bare clone at its path, and nothing else.
  const served = join(folder, 'served');
  const server = createServer((request, answer) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://here').pathname));
    const file = join(served, path);
    if (!file.startsWith(`${served}/`) || !existsSync(file) || !statSync(file).isFile()) {
      answer.writeHead(404).end();
      return;
    }
    answer.writeHead(200, { 'content-type': 'application/octet-stream' });
    createReadStream(file).pipe(answer);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    port,
    address: `http://127.0.0.1:${port}/${name}.git`,
    work,
    head: () => git('rev-parse', 'HEAD').trim(),
    // The site's text at `path`, as the clone here holds it.
    read: (path) => readFileSync(join(work, path), 'utf8'),
    // Changes the clone by `change(work)`, and commits and pushes it as `message`.
    commit(message, change) {
      change(work);
      git('add', '--all');
      git('commit', '--quiet', '--message', message);
      publish();
      return git('rev-parse', 'HEAD').trim();
    },
    // Names the major `major` in the site's package.json, as engines.konzilo, in a commit of its
    // own, as a developer does who has checked the site against it.
    nameMajor(major) {
      return this.commit(`Make the site for Konzilo ${major}`, () => {
        const manifest = JSON.parse(readFileSync(join(work, 'package.json'), 'utf8'));
        manifest.engines = { ...manifest.engines, konzilo: major };
        writeFileSync(join(work, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
      });
    },
    // Reverts the last commit, by a commit of its own.
    revert() {
      git('revert', '--no-edit', 'HEAD');
      publish();
      return git('rev-parse', 'HEAD').trim();
    },
    remove() {
      server.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
