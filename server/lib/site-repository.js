// The site repository of the server test, whose developer the test is: made by `new-site --release`
// from one of the test's releases, with what the test adds committed on top, in a folder here, and
// served from a bare clone of it by Git's plain HTTP, read-only, at a port on this machine's
// loopback, which a server reaches through a tunnel at the same port. A change is a commit here,
// pushed to the bare clone, as a developer pushes to the repository a server pulls from.

import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';

// Makes the site `name`, pinned to the release `tag` of those under the address `releases`, by this
// checkout's new-site, with `files`, { path: text }, committed as `message`, and serves it: { port,
// address, work, head(), read(path), commit(message, change), raise(tag, folder), revert(),
// remove() }, `address` what a server clones, and `work` the clone here.
export async function siteRepository({ core, name, releases, tag, files = {}, message = 'Add the server test\'s own files' }) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-site-'));
  const work = join(folder, name);
  const bare = join(folder, 'served', `${name}.git`);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Server Test', '-c', 'user.email=server-test@example.org', ...args], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const publish = () => {
    git('push', '--quiet', 'origin', 'HEAD:main');
    execFileSync('git', ['update-server-info'], { cwd: bare });
  };
  execFileSync(join(core, 'bin/new-site'), ['--release', tag, name], { cwd: folder, stdio: 'pipe', env: { ...process.env, KONZILO_RELEASES: releases } });
  for (const [path, text] of Object.entries(files)) writeFileSync(join(work, path), text);
  git('add', '--all');
  git('commit', '--quiet', '--message', message);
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
    // Raises the pin to the release `tag`, its package and its Compose files, from the release's
    // files in the folder `releases`, in one commit, as site-template/README.md says, with what
    // `also(work)` changes beside them.
    raise(tag, releases, also = () => {}) {
      const version = tag.slice(1);
      return this.commit(`Raise the core to ${tag}`, () => {
        for (const old of readdirSync(join(work, 'vendor')).filter((file) => /^kntnt-konzilo-.*\.tgz$/.test(file))) rmSync(join(work, 'vendor', old));
        execFileSync('cp', [join(releases, tag, `kntnt-konzilo-${version}.tgz`), join(work, 'vendor')]);
        const manifest = JSON.parse(readFileSync(join(work, 'package.json'), 'utf8'));
        manifest.dependencies['@kntnt/konzilo'] = `file:vendor/kntnt-konzilo-${version}.tgz`;
        writeFileSync(join(work, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
        rmSync(join(work, 'vendor/konzilo'), { recursive: true, force: true });
        execFileSync('mkdir', [join(work, 'vendor/konzilo')]);
        execFileSync('tar', ['-x', '-z', '-f', join(releases, tag, `konzilo-compose-${version}.tgz`), '-C', join(work, 'vendor/konzilo')]);
        also(work);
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
