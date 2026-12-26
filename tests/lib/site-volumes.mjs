// A site's volumes as the backup's container mounts them (src/backup/collect.js), each a folder
// below `folder`, for the tests of what an archive takes of them: the site's code in a repository
// of one commit; Forgejo's database, its repository `acme/source` with one post, one original by its
// ID and another Forgejo is still writing; the service's data; the seed's `state`; and a release of
// one page.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { FOLDERS } from '../../src/backup/collect.js';

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'A', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'A', GIT_COMMITTER_EMAIL: 'a@example.com' } }).trim();
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');
export const ORIGINAL = 'the original image';
export const HALF = 'half an upload';
export const RELEASE = '20261217T030000.000Z-a1b2c3d4e5f6';

const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

export function siteVolumes(folder) {
  const folders = Object.fromEntries(Object.entries(FOLDERS).map(([name, path]) => [name, join(folder, 'volumes', path)]));
  for (const path of Object.values(folders)) mkdirSync(path, { recursive: true });
  const source = join(folders.forgejo, 'git/repositories/acme/source.git');
  const work = join(folder, 'source-work');
  const lfsPath = (oid) => join(folders.forgejo, 'git/lfs', oid.slice(0, 2), oid.slice(2, 4), oid.slice(4));
  // What a person does on the site, by what of it changes.
  const site = {
    folders,
    source,
    lfsPath,
    // The site's code changes: `files`, each text by its path, in a commit.
    code(files) {
      for (const [path, text] of Object.entries(files)) write(join(folders.site, path), text);
      git(folders.site, 'add', '.');
      git(folders.site, 'commit', '-q', '-m', 'The site');
    },
    // A post is saved: `files`, each text by its path, in a commit Forgejo takes.
    save(files) {
      for (const [path, text] of Object.entries(files)) write(join(work, path), text);
      git(work, 'add', '.');
      git(work, 'commit', '-q', '-m', 'A save');
      git(work, 'push', '-q', source, 'main');
    },
    // An original is uploaded; gives its ID.
    upload(text, oid = sha256(text)) {
      write(lfsPath(oid), text);
      return oid;
    },
    // A visitor sends a form.
    send(text) {
      const service = new DatabaseSync(join(folders.service, 'service.sqlite'));
      service.prepare('INSERT INTO submission (text) VALUES (?)').run(text);
      service.close();
    },
    // A build makes the release `name` of `pages`, each text by its path, and takes it into use.
    release(name, pages) {
      for (const [path, text] of Object.entries(pages)) write(join(folders.public, 'releases', name, path), text);
      rmSync(join(folders.public, 'current'), { force: true });
      symlinkSync(`releases/${name}`, join(folders.public, 'current'));
    },
    // A purge takes `path` and the original `oid` out of the site, its history rewritten, and is done
    // at `at`, before any build has made the release anew.
    purge({ path, oid, at, control }) {
      rmSync(join(work, path));
      git(work, 'add', '--all');
      const tree = git(work, 'write-tree');
      git(work, 'reset', '-q', '--hard', git(work, 'commit-tree', tree, '-m', 'The site, a post purged'));
      git(work, 'push', '-q', '--force', source, 'main');
      git(source, 'reflog', 'expire', '--expire=now', '--all');
      git(source, 'gc', '-q', '--prune=now');
      rmSync(lfsPath(oid));
      control.notePurged(at);
    },
  };

  git(folders.site, 'init', '-q', '-b', 'main');
  site.code({ 'site-description.json': '{}\n' });
  mkdirSync(join(folders.forgejo, 'data'), { recursive: true });
  const database = new DatabaseSync(join(folders.forgejo, 'data/gitea.db'));
  database.exec("CREATE TABLE repository (id INTEGER PRIMARY KEY, owner_name TEXT, lower_name TEXT, default_branch TEXT); INSERT INTO repository (owner_name, lower_name, default_branch) VALUES ('acme', 'source', 'main')");
  database.close();
  mkdirSync(source, { recursive: true });
  git(source, 'init', '-q', '--bare', '-b', 'main');
  mkdirSync(work);
  git(work, 'init', '-q', '-b', 'main');
  site.save({ 'post.md': '# A post\n' });
  site.upload(ORIGINAL);
  site.upload(HALF, sha256('whole upload'));
  write(join(folders.forgejo, 'custom/conf/app.ini'), '[security]\nINTERNAL_TOKEN = internal-token-value\n');
  const service = new DatabaseSync(join(folders.service, 'service.sqlite'));
  service.exec("PRAGMA journal_mode = WAL; CREATE TABLE submission (id INTEGER PRIMARY KEY, text TEXT); INSERT INTO submission (text) VALUES ('Hello')");
  service.close();
  writeFileSync(join(folders.state, 'instance-token'), 'token\n');
  site.release(RELEASE, { 'pages/index.html': '<!doctype html>' });
  return site;
}
