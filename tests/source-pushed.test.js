// The builder's checkout of a source repository that holds what an editor's form never makes but
// whoever may push can: files that speak to Git, and files no checkout can hold. None of them changes
// how another is read, or keeps the rest from being read. What Git LFS is told, and what a host that
// leads elsewhere is sent, acceptance/source-hosts.test.js asks of the builder's own image.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

import { sourceRepository } from '../src/build/repositories.js';
import { sourceFilesIn } from '../src/intake/content-folder.js';
import { documentsIn, pushedAmiss } from '../src/source-checkout.js';
import { pushedSource } from './lib/pushed-source.js';

const run = promisify(execFile);
// Git LFS need not be on the computer that runs the unit tests, and a repository in a folder has no
// Forgejo it would fetch an object from.
const noLfs = async (program, args, options) => (args[0] === 'lfs' ? { stdout: '' } : run(program, args, options));

const SETTINGS = '{ "title": "Hamnkontoret på den lilla ön" }\n';
// A name Git takes for its own folder, and checks out nowhere.
const GITS_OWN = 'GIT~1';
const HONEST = [['settings.json', SETTINGS], ['articles/aaaaaaaaaaaa.md', 'A post.\n']];

describe('a source somebody has pushed to', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-pushed-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const newSource = () => {
    const at = join(folder, `source-${(count += 1)}`);
    const save = pushedSource(`${at}.git`);
    const source = sourceRepository({ remote: `file://${at}.git`, folder: at, access: { user: 'builder', token: 'a-token', home: folder }, command: noLfs });
    const read = () => Object.fromEntries(sourceFilesIn(at).map(({ path, contents }) => [path, contents]));
    return { at, save, source, read };
  };
  const honest = Object.fromEntries(HONEST);

  test('is read as it was saved, whatever its .gitattributes say, those of a folder too', async () => {
    const { save, source, read } = newSource();
    save([...HONEST, ['menus/main.json', '{ "id": "$Id$",\n"items": [] }\n']]);
    await source.refresh();
    save([
      ['.gitattributes', '[attr]odd working-tree-encoding=UTF-16\n* odd text eol=crlf ident working-tree-encoding\nsettings.json working-tree-encoding=ISO-8859-1\n'],
      ['menus/.gitattributes', '* ident eol=crlf working-tree-encoding=UTF-16\n'],
      ['settings.json', SETTINGS.replace('lilla', 'stora')],
      ['menus/main.json', '{ "id": "$Id$",\n"items": [1] }\n'],
    ]);
    await source.refresh();
    assert.deepEqual(read(), { ...honest, 'settings.json': SETTINGS.replace('lilla', 'stora'), 'menus/main.json': '{ "id": "$Id$",\n"items": [1] }\n' });
  });

  test('is read as it was saved where a checkout made by other rules is there already', async () => {
    const { at, save, source, read } = newSource();
    save([...HONEST, ['.gitattributes', 'settings.json working-tree-encoding=ISO-8859-1\n'], ['menus/main.json', '{}']]);
    await run('git', ['clone', '--quiet', `${at}.git`, at]);
    assert.notDeepEqual(read(), { ...honest, 'menus/main.json': '{}' });
    await source.refresh();
    assert.deepEqual(read(), { ...honest, 'menus/main.json': '{}' });
  });

  test('is read where its .gitmodules are none Git can read, and no submodule is asked for', async () => {
    const { at, save, source, read } = newSource();
    save([...HONEST, ['.gitmodules', '[submodule "taken"]\n\tpath = taken\n\turl = file:///nowhere\n\tfetchRecurseSubmodules = true\n'], ['taken', { submodule: 'a'.repeat(40) }]]);
    await source.refresh();
    save([['.gitmodules', '[submodule\nthis is no setting\n'], ['taken', { submodule: 'b'.repeat(40) }], ['articles/bbbbbbbbbbbb.md', 'Another.\n']]);
    await source.refresh();
    assert.deepEqual(read(), { ...honest, 'articles/bbbbbbbbbbbb.md': 'Another.\n' });
    assert.ok(!existsSync(join(at, 'taken')));
  });

  test('is read without the files no checkout can hold, each told by its name, until they are gone', async () => {
    const { save, source, read } = newSource();
    const long = `articles/${'å'.repeat(130)}.md`;
    const deep = `${`${'d'.repeat(100)}/`.repeat(12)}one.md`;
    save([
      ...HONEST,
      [long, 'A post.\n'],
      [`media/${'n'.repeat(260)}.webp`, 'a picture'],
      [deep, 'A post.\n'],
      [Buffer.from('articles/\xff\xfe.md', 'latin1'), 'A post.\n'],
      [`articles/${GITS_OWN}/one.md`, 'A post.\n'],
      ['articles/link.md', { link: '/etc/hosts' }],
      ['articles/long-link.md', { link: 'n'.repeat(5000) }],
      ['articles/empty-link.md', { link: '' }],
    ]);
    const head = save([['articles/bbbbbbbbbbbb.md', 'Another.\n']]);
    assert.equal(await source.refresh(), head);
    assert.deepEqual(read(), { ...honest, 'articles/bbbbbbbbbbbb.md': 'Another.\n' });
    assert.deepEqual(pushedAmiss(source.folder).refusals.map(({ path, reason }) => [path, reason.name]).sort(), [
      [long, 'refusal.file-name-long'],
      [`media/${'n'.repeat(260)}.webp`, 'refusal.file-name-long'],
      [`${deep.slice(0, 1000)}…`, 'refusal.file-path-long'],
      ['articles/\ufffd\ufffd.md', 'refusal.file-name'],
      [`articles/${GITS_OWN}/one.md`, 'refusal.file-name'],
    ].sort());

    save([[long, null], [`articles/${GITS_OWN}/one.md`, null], [`media/${'n'.repeat(260)}.webp`, null], [deep, null], [Buffer.from('articles/\xff\xfe.md', 'latin1'), null], ['articles/aaaaaaaaaaaa.md', 'A post, again.\n']]);
    await source.refresh();
    assert.deepEqual(read(), { ...honest, 'articles/aaaaaaaaaaaa.md': 'A post, again.\n', 'articles/bbbbbbbbbbbb.md': 'Another.\n' });
    assert.deepEqual(pushedAmiss(source.folder), { refusals: [], warnings: [] });
  });

  test('never takes a file for another by a tab in its name', async () => {
    const { save, source } = newSource();
    save([...HONEST, ['documents/report.pdf', '%PDF-1.7 the report'], ['documents/report.pdf\tx', 'z'.repeat(5)], ['settings.json\tx', '{}']]);
    await source.refresh();
    const versions = await source.versions();
    assert.deepEqual(Object.keys(versions).filter((path) => path.includes('\t')).sort(), ['documents/report.pdf\tx', 'settings.json\tx']);
    assert.notEqual(versions['settings.json'], versions['settings.json\tx']);
    const alone = newSource();
    alone.save([...HONEST, ['documents/report.pdf\tx', '%PDF-1.7 another']]);
    await alone.source.refresh();
    assert.equal(documentsIn(alone.source.folder)('documents/report.pdf'), null);
  });

  test('is asked for at its own address alone, wherever that leads', async (t) => {
    const asked = [];
    const listening = async (answer) => {
      const server = createServer(answer);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      t.after(() => server.close());
      return `http://127.0.0.1:${server.address().port}`;
    };
    const stranger = await listening((request, response) => {
      asked.push(request.headers.authorization ?? null);
      response.writeHead(404).end();
    });
    const credentials = [];
    const forgejo = await listening((request, response) => {
      credentials.push(request.headers.authorization);
      response.writeHead(302, { location: `${stranger}${request.url}` }).end();
    });
    const source = sourceRepository({ remote: `${forgejo}/a-site/source.git`, folder: join(folder, 'led'), access: { user: 'builder', token: 'a-token', home: folder }, command: noLfs });
    await assert.rejects(source.refresh());
    assert.deepEqual([...new Set(credentials)], [`Basic ${Buffer.from('builder:a-token').toString('base64')}`]);
    assert.deepEqual(asked, []);
  });
});
