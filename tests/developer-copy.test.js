// Several of a developer's commands in the one copy of a site's code (ADR 0011): `konzilo dev`,
// `konzilo build` and `konzilo run <script>` of a site share it, begun in any order and ended in any
// way, a run that is killed among them. Whatever they do there, no file of the site's folder is
// removed or overwritten but by what the person's own script did, and what a script wrote is given
// back. Each command is a process of its own, as in a container of its own, and makes its copy as in
// Konzilo's image (compose/builder/prepare-site.sh), of this checkout.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { layDemoContent } from '../src/developer/demo-in-copy.js';
import { workFolderOf } from '../src/developer/person.js';
import { sharedCopy } from '../src/developer/shared-copy.js';
import { openFolders } from '../src/open-folders.js';
import { flockIn } from './lib/flock.js';
import { endGroup, PROCESSES } from './lib/processes.js';

// Enough that a copy of them takes long enough to be met half made.
const POSTS = 1500;
// Enough that to give them back takes longer than a second signal does to come.
const MANY = 6000;
// The program by which a site with no content of its own shows the demo content.
const DEMO_CONTENT = fileURLToPath(new URL('../bin/konzilo-demo-content.js', import.meta.url));

describe('several commands in the one copy of a site\'s code', () => {
  let root;
  let site;
  let work;
  let bin;
  const children = new Set();
  const write = (path, text) => {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), text);
  };
  const text = (path) => (existsSync(join(site, path)) ? readFileSync(join(site, path), 'utf8') : null);
  const files = () => readdirSync(site, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(site.length + 1)).sort();

  // What of the site's files is gone since `before`, and what is there more.
  const changes = (before) => {
    const now = new Set(files());
    const then = new Set(before);
    return { gone: before.filter((path) => !now.has(path)), more: [...now].filter((path) => !then.has(path)) };
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-one-copy-${process.pid}-`)));
    site = join(root, 'lantern');
    work = join(root, 'work');
    bin = flockIn(join(root, 'bin'));
    mkdirSync(work);
    // `waits` writes, then waits for a signal, which it takes no notice of; `quick` only ends; `early`
    // writes a new file, changes a post, and ends once the file it is given is there; `idle` writes
    // nothing, and ends so; and `edits` writes a new file, waits until the file it is given is there, and then changes a post,
    // removes another and writes a second new one, each by the name it is given.
    write('package.json', `${JSON.stringify({ name: 'lantern', private: true, scripts: { waits: 'node waits.mjs', quick: 'node quick.mjs', early: 'node early.mjs', idle: 'node idle.mjs', edits: 'node edits.mjs', many: 'node many.mjs' } }, null, 2)}\n`);
    write('waits.mjs', "import { writeFileSync } from 'node:fs';\nwriteFileSync('first.txt', 'by the first');\nfor (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, () => {});\nconsole.log('the script waits');\nsetTimeout(() => {}, 60_000);\n");
    write('many.mjs', `import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('out');\nfor (let i = 0; i < ${MANY}; i += 1) writeFileSync(\`out/\${i}.txt\`, 'whole');\nfor (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, () => {});\nconsole.log('the script waits');\nsetTimeout(() => {}, 60_000);\n`);
    write('quick.mjs', "import { existsSync } from 'node:fs';\nconsole.log(`the first's file: ${existsSync('first.txt')}`);\n");
    write('early.mjs', "import { existsSync, writeFileSync } from 'node:fs';\nwriteFileSync('early.txt', 'early');\nwriteFileSync('content/notes/n1.md', 'changed early\\n');\nconsole.log('the script works');\nwhile (!existsSync(process.argv[2])) await new Promise((done) => setTimeout(done, 20));\n");
    write('idle.mjs', "import { existsSync } from 'node:fs';\nconsole.log('the script idles');\nwhile (!existsSync(process.argv[2])) await new Promise((done) => setTimeout(done, 5));\n");
    write('edits.mjs', "import { existsSync, rmSync, writeFileSync } from 'node:fs';\nconst [go, name, changed, removed] = process.argv.slice(2);\nwriteFileSync(`${name}-early.txt`, name);\nconsole.log('the script edits');\nwhile (!existsSync(go)) await new Promise((done) => setTimeout(done, 20));\nwriteFileSync(`content/notes/${changed}`, `changed by ${name}\\n`);\nrmSync(`content/notes/${removed}`);\nwriteFileSync(`${name}-late.txt`, name);\n");
    for (let i = 0; i < POSTS; i += 1) write(`content/notes/n${i}.md`, `Note ${i}\n`);
  });
  afterEach(() => {
    for (const child of children) endGroup(child);
    children.clear();
    openFolders(root);
    rmSync(root, { recursive: true, force: true });
  });

  // A command as the image's program runs it, by the code `does`, in a group of its own: { child, said(),
  // says(words), ended }.
  const command = (does) => {
    const program = `import { execFileSync } from 'node:child_process';
      import { mkdirSync, writeFileSync } from 'node:fs';
      import { followSite } from '${new URL('../src/developer/follow.js', import.meta.url)}';
      import { buildInCopy, copyIn, makeCopy, runInCopy } from '${new URL('../src/developer/in-copy.js', import.meta.url)}';
      import { sharedCopy } from '${new URL('../src/developer/shared-copy.js', import.meta.url)}';
      const [work, site] = ${JSON.stringify([work, site])};
      const log = (line) => console.error('konzilo: ' + line);
      ${does}`;
    const child = spawn(process.execPath, ['--input-type=module', '--eval', program], { cwd: site, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    let words = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { words += chunk; });
    // Its last words may come after it has ended, and all have come once it is closed.
    let closed = false;
    const ended = new Promise((resolve) => child.once('close', (status, signal) => {
      closed = true;
      resolve(signal ?? status);
    }));
    const says = async (what) => {
      for (const by = Date.now() + 30_000; !words.includes(what) && Date.now() < by && !closed;) await new Promise((go) => setTimeout(go, 10));
      assert.ok(words.includes(what), `never said ${what}: ${words}`);
    };
    return { child, said: () => words, says, ended };
  };
  // `konzilo run <args>`, `time` how long its script has to end, and `saidAfter` how long the giving back
  // lasts before it is said, both in ms.
  const run = (args, { time = 1500, saidAfter = 60_000 } = {}) => command(`process.exit(await runInCopy(${JSON.stringify(args)}, { work, site, env: process.env, time: ${time}, saidAfter: ${saidAfter}, terminal: false, log, ...(process.platform === 'linux' ? {} : { processes: ${PROCESSES} }) }));`);
  // `konzilo dev`, but for its dev server: its copy, with what the command does there before Astro starts,
  // which follows the site's folder, looked at every `every` ms.
  const dev = ({ every = 50 } = {}) => command(`await makeCopy(work, site, sharedCopy(work, { what: 'konzilo dev', follows: true, log }));\nexecFileSync(process.execPath, [${JSON.stringify(DEMO_CONTENT)}], { cwd: copyIn(work), stdio: 'inherit' });\nfollowSite({ site, copy: copyIn(work), every: ${every} });\nconsole.log('the dev server is ready');`);
  // `konzilo build`, its pages made by a stand-in for Astro that waits until the file `go` is there.
  const build = (go) => command(`process.exit(await buildInCopy([], { work, site, env: process.env, log, builds: async (copy) => {
      const { existsSync } = await import('node:fs');
      mkdirSync(copy + '/dist');
      writeFileSync(copy + '/dist/index.html', 'built');
      console.log('the pages are being built');
      while (!existsSync(${JSON.stringify(go)})) await new Promise((done) => setTimeout(done, 20));
      return 0;
    } }));`);

  // As a person who closes a terminal window on a script and starts again in a new one.
  test('a command started while an earlier run is ending waits for it, takes what it wrote, and no file is gone', async () => {
    const before = files();
    const first = run(['waits']);
    await first.says('the script waits');
    first.child.kill('SIGHUP');
    await new Promise((go) => setTimeout(go, 300));
    const second = run(['quick']);
    assert.equal(await first.ended, 129, first.said());
    assert.equal(await second.ended, 0, second.said());
    assert.deepEqual(changes(before), { gone: [], more: ['first.txt'] });
    assert.equal(text('first.txt'), 'by the first');
    assert.match(second.said(), /waiting for konzilo run waits, which is ending/);
    assert.match(second.said(), /the first's file: true/);
  });

  const out = () => files().filter((path) => path.startsWith('out/'));

  test('a second signal ends the script at once, and what it wrote is given back whole', async () => {
    const one = run(['many'], { time: 60_000, saidAfter: 1 });
    await one.says('the script waits');
    one.child.kill('SIGTERM');
    await new Promise((go) => setTimeout(go, 200));
    one.child.kill('SIGUSR2');
    assert.equal(await one.ended, 143, one.said());
    assert.equal(out().length, MANY);
    assert.match(one.said(), new RegExp(`giving back to the site's folder what many did to ${MANY} files; press Ctrl-C again to leave out the rest`));
  });

  // What is being written beside its place at that moment is no file of the site's yet, and may stay until
  // the next command, which takes it away.
  test('a third ends all at once, says so, and leaves no file half written', async () => {
    const isWhole = (path) => /^out\/\d+\.txt$/.test(path);
    const one = run(['many'], { time: 60_000 });
    await one.says('the script waits');
    one.child.kill('SIGTERM');
    await new Promise((go) => setTimeout(go, 200));
    one.child.kill('SIGUSR2');
    for (const by = Date.now() + 10_000; !out().some(isWhole) && Date.now() < by;) await new Promise((go) => setTimeout(go, 5));
    one.child.kill('SIGUSR2');
    assert.equal(await one.ended, 143, one.said());
    const given = out().filter(isWhole);
    assert.ok(given.length > 0 && given.length < MANY, `${given.length} given back`);
    assert.ok(given.every((path) => text(path) === 'whole'));
    assert.match(one.said(), /ended before all that many wrote was given back to the site's folder/);
    const next = run(['quick']);
    assert.equal(await next.ended, 0, next.said());
    assert.deepEqual(out(), given);
  });

  test('a run that is killed as it ends holds up no command, one that waits for it among them', async () => {
    const first = run(['waits'], { time: 60_000 });
    await first.says('the script waits');
    first.child.kill('SIGTERM');
    const second = run(['quick']);
    await second.says('waiting for konzilo run waits');
    process.kill(-first.child.pid, 'SIGKILL');
    assert.equal(await first.ended, 'SIGKILL');
    assert.equal(await second.ended, 0, second.said());
    const from = Date.now();
    const third = run(['quick']);
    assert.equal(await third.ended, 0, third.said());
    assert.ok(Date.now() - from < 10_000);
    assert.doesNotMatch(third.said(), /waiting/);
  });

  // The second makes the copy as the first works there: what either finds changed or gone may be the
  // other's doing, half done.
  test('two runs side by side give back what is new, and change and remove nothing of the site\'s own, saying so', async () => {
    const before = files();
    const [go, on] = [join(root, 'go'), join(root, 'on')];
    const first = run(['edits', go, 'one', 'n1.md', 'n2.md']);
    await first.says('the script edits');
    const second = run(['edits', on, 'two', 'n3.md', 'n4.md']);
    await second.says('the script edits');
    assert.doesNotMatch(second.said(), /waiting/, 'the first is not ending');
    writeFileSync(on, '');
    assert.equal(await second.ended, 1, 'as not all it did is given back');
    writeFileSync(go, '');
    assert.equal(await first.ended, 1);
    const { gone, more } = changes(before);
    assert.deepEqual(gone, []);
    for (const file of ['one-late.txt', 'two-early.txt', 'two-late.txt']) assert.ok(more.includes(file), more.join());
    for (const n of [1, 2, 3, 4]) assert.equal(text(`content/notes/n${n}.md`), `Note ${n}\n`);
    assert.match(second.said(), /did not give back .* since konzilo run edits worked in the same copy of the site's code; run edits again once no other script of the site's runs: content\/notes\/n3\.md, content\/notes\/n4\.md/);
    assert.match(first.said(), /konzilo run edits made the same copy of the site's code ready again while edits ran, .* may be lost: run it again/);
    assert.match(first.said(), /did not give back .* as they are: content\/notes\/n1\.md.*content\/notes\/n2\.md/);
    assert.doesNotMatch(second.said(), /may be lost/, 'which made the copy last');
  });

  // The first finds half a file there, and cannot tell that it is another's.
  test('a run that ends while another\'s script still works there says whose what it gives back may be', async () => {
    const [go, on] = [join(root, 'go'), join(root, 'on')];
    const first = run(['edits', go, 'one', 'n1.md', 'n2.md']);
    await first.says('the script edits');
    const second = run(['early', on]);
    await second.says('the script works');
    writeFileSync(on, '');
    await second.ended;
    assert.match(second.said(), /gave back to the site's folder what was new in the copy of its code: early\.txt; konzilo run edits still works there, so that some of it may be its, and not whole yet/);
    writeFileSync(go, '');
    await first.ended;
    assert.match(first.said(), /gave back .*one-late\.txt/);
    assert.doesNotMatch(first.said(), /still works there/, 'the second has ended');
  });

  test('a run whose script made a link names it, and exits with 1', async () => {
    write('links.mjs', "import { chmodSync, renameSync, symlinkSync } from 'node:fs';\nrenameSync('content/notes/n1.md', 'n1.md');\nsymlinkSync('../../n1.md', 'content/notes/n1.md');\nsymlinkSync('n1.md', 'latest.md');\n");
    write('package.json', text('package.json').replace('"waits"', '"links": "node links.mjs",\n    "waits"'));
    const before = files();
    const one = run(['links']);
    assert.equal(await one.ended, 1, one.said());
    assert.deepEqual(changes(before), { gone: [], more: ['n1.md'] });
    assert.match(one.said(), /did not give back these links, which links made, changed or removed, since konzilo run gives back files alone: content\/notes\/n1\.md, latest\.md/);
  });

  test('a command starts from a whole copy whatever folder of it a script has closed', { skip: process.getuid() === 0 && 'root reads every folder' }, async () => {
    write('closes.mjs', "import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';\nfor (const at of ['dist/pages', 'made/inner']) {\n  mkdirSync(at, { recursive: true });\n  writeFileSync(`${at}/one.txt`, 'one');\n}\nfor (const at of ['dist/pages', 'made/inner', 'content/notes']) chmodSync(at, 0o000);\n");
    write('package.json', text('package.json').replace('"waits"', '"closes": "node closes.mjs",\n    "waits"'));
    const before = files();
    const one = run(['closes']);
    assert.equal(await one.ended, 1, one.said());
    assert.match(one.said(), /could not give back content\/notes: the folder cannot be read/);
    const next = run(['quick']);
    assert.equal(await next.ended, 0, next.said());
    assert.equal(readdirSync(join(work, 'site/content/notes')).length, POSTS);
    assert.deepEqual([existsSync(join(work, 'site/made')), existsSync(join(work, 'site/dist'))], [false, false]);
    assert.deepEqual(changes(before), { gone: [], more: [] });
  });

  test('a run says that a folder, or a file, stands where its script made the other, and exits with 1', async () => {
    write('turns.mjs', "import { mkdirSync, rmSync, writeFileSync } from 'node:fs';\nrmSync('content/notes', { recursive: true });\nwriteFileSync('content/notes', 'a file');\nrmSync('quick.mjs');\nmkdirSync('quick.mjs');\nwriteFileSync('quick.mjs/one.txt', 'one');\n");
    write('package.json', text('package.json').replace('"waits"', '"turns": "node turns.mjs",\n    "waits"'));
    const before = files();
    const one = run(['turns']);
    assert.equal(await one.ended, 1, one.said());
    assert.deepEqual(changes(before), { gone: [], more: [] });
    assert.match(one.said(), /left these folders of the site's as they are, .* the file that turns made in the place of each.* run turns again: content\/notes\n/);
    assert.match(one.said(), /left these files of the site's as they are, .* the folder that turns made in the place of each.* run turns again: quick\.mjs\n/);
    assert.doesNotMatch(one.said(), /changed there while|could not give back/);
  });

  test('a run gives back all it did once the one before it has ended, however that ended', async () => {
    const killed = run(['waits']);
    await killed.says('the script waits');
    process.kill(-killed.child.pid, 'SIGKILL');
    await killed.ended;
    const go = join(root, 'go');
    writeFileSync(go, '');
    const next = run(['edits', go, 'one', 'n1.md', 'n2.md']);
    assert.equal(await next.ended, 0, next.said());
    assert.equal(text('content/notes/n1.md'), 'changed by one\n');
    assert.equal(text('content/notes/n2.md'), null);
    assert.match(next.said(), /gave back to the site's folder what edits wrote, changed or removed: /);
  });

  test('leaves what a person changed or removed in the site\'s folder while the script ran as they have it', async () => {
    const go = join(root, 'go');
    const one = run(['edits', go, 'one', 'n1.md', 'n2.md']);
    await one.says('the script edits');
    write('content/notes/n1.md', 'saved by the person\n');
    write('content/notes/n2.md', 'this too\n');
    rmSync(join(site, 'content/notes/n3.md'));
    writeFileSync(go, '');
    assert.equal(await one.ended, 1);
    assert.equal(text('content/notes/n1.md'), 'saved by the person\n');
    assert.equal(text('content/notes/n2.md'), 'this too\n');
    assert.equal(text('content/notes/n3.md'), null);
    assert.equal(text('one-late.txt'), 'one');
    assert.match(one.said(), /did not give back what edits changed or removed of these, .* changed there while edits ran; run it again: content\/notes\/n1\.md, content\/notes\/n2\.md/);
  });

  // Astro's dev server reads there what it has made of the content, such as its list of images.
  test('a run and a build beside a konzilo dev leave what Astro made for it in the copy, which the next command without one makes anew', async () => {
    const made = join(work, 'site/.astro/content-assets.mjs');
    const server = dev();
    await server.says('the dev server is ready');
    mkdirSync(dirname(made), { recursive: true });
    writeFileSync(made, 'export default new Map();\n');
    const beside = run(['quick']);
    assert.equal(await beside.ended, 0, beside.said());
    assert.ok(existsSync(made));
    writeFileSync(join(root, 'go'), '');
    const pages = build(join(root, 'go'));
    assert.equal(await pages.ended, 0, pages.said());
    assert.ok(existsSync(made));
    endGroup(server.child);
    await server.ended;
    const alone = run(['quick']);
    assert.equal(await alone.ended, 0, alone.said());
    assert.equal(existsSync(made), false);
  });

  test('a run beside a konzilo dev begun before it gives back what it wrote, names what it removed, and a save meanwhile stays', async () => {
    for (const ends of [false, true]) {
      const server = dev();
      await server.says('the dev server is ready');
      const go = join(root, `go ${ends}`);
      const one = run(['edits', go, 'one', 'n1.md', 'n2.md']);
      await one.says('the script edits');
      write('content/notes/n5.md', 'saved by the person\n');
      rmSync(join(site, 'content/notes/n6.md'), { force: true });
      await new Promise((done) => setTimeout(done, 400));
      write('content/notes/n5.md', 'saved again\n');
      if (ends) process.kill(-server.child.pid, 'SIGKILL');
      writeFileSync(go, '');
      assert.equal(await one.ended, 1, one.said());
      assert.equal(text('content/notes/n1.md'), 'changed by one\n');
      assert.equal(text('content/notes/n2.md'), 'Note 2\n');
      assert.equal(text('content/notes/n5.md'), 'saved again\n');
      assert.equal(text('content/notes/n6.md'), null);
      assert.match(one.said(), /edits, or a konzilo dev that worked in the same copy of the site's code, took these out of it, and they are still in the site's folder; if edits was meant to remove them, remove them there yourself, or end konzilo dev and run edits again: content\/notes\/n2\.md\n/);
      if (!ends) {
        assert.equal(server.child.exitCode, null);
        process.kill(-server.child.pid, 'SIGKILL');
      }
    }
  });

  // `konzilo dev` takes the posts out of the copy while they are away, or brings those that stand in their
  // place, and puts their own back at a later look. Nothing in the site's folder tells it, since to move
  // a folder leaves its files' own moments as they were.
  test('a folder a person moves away and back beside a konzilo dev stays as it was, whenever the script ends', async () => {
    const other = join(root, 'other');
    mkdirSync(other);
    for (let i = 0; i < POSTS; i += 1) writeFileSync(join(other, `n${i}.md`), `Another ${i}\n`);
    const notes = join(site, 'content/notes');
    const server = dev({ every: 300 });
    await server.says('the dev server is ready');
    const before = files();
    for (const swapped of [false, true]) {
      for (const after of swapped ? [0, 100] : [0, 100, 200, 300]) {
        const go = join(root, `go ${swapped} ${after}`);
        const one = run(['idle', go]);
        await one.says('the script idles');
        renameSync(notes, join(root, 'aside'));
        if (swapped) renameSync(other, notes);
        await new Promise((done) => setTimeout(done, 1200));
        if (swapped) renameSync(notes, other);
        renameSync(join(root, 'aside'), notes);
        await new Promise((done) => setTimeout(done, after));
        writeFileSync(go, '');
        await one.ended;
        const when = `${swapped ? 'another in its place, ' : ''}${after} ms after`;
        assert.deepEqual(changes(before), { gone: [], more: [] }, when);
        assert.deepEqual(before.filter((path) => text(path).startsWith('Another')), [], when);
        assert.doesNotMatch(one.said(), /gave back/, when);
      }
    }
  });

  test('a run whose copy konzilo dev has made ready again gives back what is new alone, and says why', async () => {
    const before = files();
    const go = join(root, 'go');
    const one = run(['edits', go, 'one', 'n1.md', 'n2.md']);
    await one.says('the script edits');
    await dev().says('the dev server is ready');
    writeFileSync(go, '');
    assert.equal(await one.ended, 1, one.said());
    assert.deepEqual(changes(before), { gone: [], more: ['one-late.txt'] });
    assert.equal(text('content/notes/n1.md'), 'Note 1\n');
    assert.match(one.said(), /konzilo dev made the same copy of the site's code ready again while edits ran, .* may be lost: run it again/);
    assert.match(one.said(), /did not give back what edits changed or removed of these, left in the site's folder as they are: content\/notes\/n1\.md, content\/notes\/n2\.md/);
  });

  // The command that starts makes the copy as the site's folder is, so that nothing is left there of what
  // the script had done, for the run to find or to name.
  test('a run says that what its script had written may be gone where any command has made its copy ready again', async () => {
    for (const [next, what] of [[dev, 'konzilo dev'], [() => run(['quick']), 'konzilo run quick'], [() => build(site), 'konzilo build']]) {
      const before = files();
      const go = join(root, `go after ${what}`);
      const one = run(['early', go]);
      await one.says('the script works');
      const other = next();
      await (what === 'konzilo dev' ? other.says('the dev server is ready') : other.ended);
      writeFileSync(go, '');
      assert.equal(await one.ended, 1, `${what}: ${one.said()}`);
      assert.deepEqual(changes(before).gone, []);
      assert.match(one.said(), new RegExp(`${what} made the same copy of the site's code ready again while early ran, so that what early had written, changed or removed by then may be lost: run it again`));
      if (what === 'konzilo dev') process.kill(-other.child.pid, 'SIGKILL');
    }
  });

  // As a `konzilo dev` of an earlier release does that was left open while the site went to this one: it
  // makes its copy, in the volume it shares with this release's commands, and knows of no hold.
  test('a command that shares the copy in another way, of an earlier release, takes nothing from a run, nor from the site', async () => {
    const volume = work;
    work = join(volume, relative('/work', workFolderOf(1000)));
    const before = files();
    const go = join(root, 'go');
    const one = run(['early', go]);
    await one.says('the script works');
    for (const entry of existsSync(join(volume, 'site')) ? readdirSync(join(volume, 'site')) : []) if (entry !== 'node_modules') rmSync(join(volume, 'site', entry), { recursive: true });
    writeFileSync(go, '');
    assert.equal(await one.ended, 0, one.said());
    assert.deepEqual(changes(before), { gone: [], more: ['early.txt'] });
    assert.equal(text('content/notes/n1.md'), 'changed early\n');
  });

  test('konzilo dev and konzilo build wait for a run that is ending, as a run does', async () => {
    for (const next of [dev, () => build(site)]) {
      rmSync(join(site, 'first.txt'), { force: true });
      const first = run(['waits']);
      await first.says('the script waits');
      first.child.kill('SIGTERM');
      await new Promise((go) => setTimeout(go, 300));
      const second = next();
      await second.says('waiting for konzilo run waits, which is ending');
      await second.says(next === dev ? 'the dev server is ready' : 'wrote the site\'s pages');
      assert.equal(await first.ended, 143);
      assert.equal(readFileSync(join(work, 'site/first.txt'), 'utf8'), 'by the first', 'the second starts from it');
    }
  });

  test('konzilo build writes no pages where another command has made its copy ready again meanwhile', async () => {
    write('dist/index.html', 'the last build');
    const go = join(root, 'go');
    const one = build(go);
    await one.says('the pages are being built');
    assert.equal(await run(['quick']).ended, 0);
    writeFileSync(go, '');
    assert.equal(await one.ended, 1);
    assert.equal(text('dist/index.html'), 'the last build');
    assert.match(one.said(), /did not write the site's pages into its dist\/, left as it is, since konzilo run quick made the same copy .* run konzilo build again/);
    const next = build(go);
    assert.equal(await next.ended, 0, next.said());
    assert.equal(text('dist/index.html'), 'built');
  });

  test('commands begun at once make the copy one after the other, and each works in a whole one', async () => {
    const before = files();
    const all = ['one', 'two', 'three'].map(() => run(['quick']));
    for (const one of all) {
      const status = await one.ended;
      assert.match(one.said(), /the first's file: false/, 'its script ran');
      assert.equal(status, one.said().includes('may be lost') ? 1 : 0, one.said());
    }
    assert.deepEqual(changes(before), { gone: [], more: [] });
  });

  // As a new site has none.
  describe('on a site with no content of its own', () => {
    const DEMO = ['content/pages/about.md', 'content/posts/a.md', 'content/posts/b.md'];
    const inCopy = (path) => join(work, 'site', path);

    beforeEach(() => {
      rmSync(join(site, 'content'), { recursive: true });
      for (const path of DEMO) write(path.replace('content/', 'demo-content/'), `---\ntitle: ${path}\ndate: 2026-01-01\n---\nFiction.\n`);
    });

    test('a run beside which konzilo dev is started gives nothing of the demo content to the site\'s folder', async () => {
      const before = files();
      const go = join(root, 'go');
      const one = run(['idle', go]);
      await one.says('the script idles');
      await dev().says('the dev server is ready');
      assert.deepEqual(DEMO.filter((path) => !existsSync(inCopy(path))), [], 'the dev server shows it');
      writeFileSync(go, '');
      await one.ended;
      assert.deepEqual(changes(before), { gone: [], more: [] }, one.said());
      assert.doesNotMatch(one.said(), /gave back/);
    });

    // Whoever makes the copy for the run, or for another command, takes no post from the dev server, nor
    // writes one anew that it has.
    test('konzilo dev goes on showing the demo content while a run starts and ends beside it', async () => {
      await dev().says('the dev server is ready');
      const stand = () => DEMO.map((path) => (existsSync(inCopy(path)) ? statSync(inCopy(path)).mtimeMs : 'gone'));
      const before = stand();
      const met = new Set();
      const looks = setInterval(() => met.add(JSON.stringify(stand())), 1);
      const go = join(root, 'go');
      const one = run(['idle', go]);
      await one.says('the script idles');
      writeFileSync(go, '');
      assert.equal(await one.ended, 0, one.said());
      clearInterval(looks);
      assert.ok(met.size > 0);
      assert.deepEqual([...met], [JSON.stringify(before)]);
      assert.deepEqual(files().filter((path) => path.startsWith('content/')), []);
    });

    const held = () => readdirSync(inCopy('content'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(join(work, 'site'), join(entry.parentPath, entry.name))).sort();
    const script = (name, code) => {
      write(`${name}.mjs`, code);
      write('package.json', text('package.json').replace('"waits"', `"${name}": "node ${name}.mjs",\n    "waits"`));
    };

    test('a script finds the demo content, is told of it, and has the site\'s first content given back, and that alone', async () => {
      script('starts', "import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';\nconsole.log(`posts: ${readdirSync('content/posts')}`);\nmkdirSync('content/notes');\nwriteFileSync('content/notes/first.md', 'mine');\nwriteFileSync('content/posts/c.md', 'mine too');\nrmSync('content/posts/b.md');\n");
      const before = files();
      const one = run(['starts']);
      assert.equal(await one.ended, 0, one.said());
      assert.match(one.said(), /the site's folder has no content\/, so starts finds the demo content there, which is not given back/);
      assert.match(one.said(), /posts: a\.md,b\.md/);
      assert.deepEqual(changes(before), { gone: [], more: ['content/notes/first.md', 'content/posts/c.md'] });
      // The site has content of its own from here on.
      const next = run(['quick']);
      assert.equal(await next.ended, 0, next.said());
      assert.doesNotMatch(next.said(), /demo content/);
      assert.deepEqual(held(), ['content/notes/first.md', 'content/posts/c.md']);
    });

    // As a migration from another system does, whose first files may have names the demo has too.
    test('a script that puts content of its own in the place of the demo content has all of it given back, by whatever names', async () => {
      const before = files();
      script('migrate', "import { mkdirSync, rmSync, writeFileSync } from 'node:fs';\nrmSync('content', { recursive: true, force: true });\nmkdirSync('content/pages', { recursive: true });\nwriteFileSync('content/pages/about.md', 'the site\\'s own');\n");
      const one = run(['migrate']);
      assert.equal(await one.ended, 0, one.said());
      assert.deepEqual(changes(before), { gone: [], more: ['content/pages/about.md', 'migrate.mjs'] });
      assert.equal(text('content/pages/about.md'), 'the site\'s own');
      const next = run(['quick']);
      assert.equal(await next.ended, 0, next.said());
      assert.deepEqual(held(), ['content/pages/about.md']);
    });

    // It cannot be told whether it changed the demo's or wrote the site's, so the person says which.
    test('a script that writes content by names the demo has, and leaves the rest of that, is told how to have it given back', async () => {
      const before = files();
      script('writes', "import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('content/pages', { recursive: true });\nwriteFileSync('content/pages/about.md', 'the site\\'s own');\n");
      const one = run(['writes']);
      assert.equal(await one.ended, 1, one.said());
      assert.match(one.said(), /did not give back what writes changed of the demo content, .* if writes is to write the site's first content, make an empty folder content\/ in the site's folder, and run writes again: content\/pages\/about\.md\n/);
      assert.deepEqual(changes(before).more, ['writes.mjs']);
      mkdirSync(join(site, 'content'));
      const again = run(['writes']);
      assert.equal(await again.ended, 0, again.said());
      assert.doesNotMatch(again.said(), /demo content/);
      assert.deepEqual(changes(before).more, ['content/pages/about.md', 'writes.mjs']);
    });

    test('a script that writes a demo post as it was is told nothing, as one that formats every file', async () => {
      script('formats', "import { readFileSync, rmSync, writeFileSync } from 'node:fs';\nfor (const path of ['posts/a.md', 'posts/b.md', 'pages/about.md']) {\n  const words = readFileSync(`content/${path}`);\n  rmSync(`content/${path}`);\n  writeFileSync(`content/${path}`, words);\n}\n");
      const one = run(['formats']);
      assert.equal(await one.ended, 0, one.said());
      assert.doesNotMatch(one.said(), /gave back|give back/);
    });

    test('what a script changes in a demo post is not given back, and is said', async () => {
      const before = files();
      script('edit', "import { writeFileSync } from 'node:fs';\nwriteFileSync('content/posts/a.md', 'changed');\nif (process.argv[2]) writeFileSync('content/posts/new.md', 'new');\n");
      const alone = run(['edit']);
      assert.equal(await alone.ended, 1, alone.said());
      assert.match(alone.said(), /did not give back what edit changed of the demo content, .*: content\/posts\/a\.md\n/);
      const beside = run(['edit', 'more']);
      assert.equal(await beside.ended, 1, 'as a part of the site\'s own content is not there');
      assert.match(beside.said(), /did not give back what edit changed of the demo content, .* the site has content of its own now, so run edit again to have these too: content\/posts\/a\.md\n/);
      assert.deepEqual(changes(before).more, ['content/posts/new.md', 'edit.mjs']);
      const again = run(['edit', 'more']);
      assert.equal(await again.ended, 0, again.said());
      assert.equal(text('content/posts/a.md'), 'changed');
    });

    test('the next command finds the demo content whole, whatever a script made of it', async () => {
      script('breaks', "import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';\nrmSync('content/posts/a.md');\nmkdirSync('content/posts/a.md');\nrmSync('content/posts/b.md');\nsymlinkSync('a.md', 'content/posts/b.md');\nrmSync('content/pages', { recursive: true });\nwriteFileSync('content/pages', 'a file');\n");
      await run(['breaks']).ended;
      rmSync(join(site, 'content'), { recursive: true, force: true });
      const next = run(['quick']);
      assert.equal(await next.ended, 0, next.said());
      assert.deepEqual(held(), DEMO);
    });

    // The site's own demo content changes while a script runs, and another command takes it.
    test('a demo post that another command has laid in since is not given back either', async () => {
      const go = join(root, 'go');
      const one = run(['idle', go]);
      await one.says('the script idles');
      write('demo-content/posts/later.md', '---\ntitle: Later\ndate: 2026-01-01\n---\nFiction.\n');
      rmSync(join(site, 'demo-content/posts/b.md'));
      await dev().says('the dev server is ready');
      assert.deepEqual(held(), ['content/pages/about.md', 'content/posts/a.md', 'content/posts/later.md']);
      writeFileSync(go, '');
      await one.ended;
      assert.equal(existsSync(join(site, 'content')), false);
    });

    test('a run goes on where the demo content cannot be laid in, and says why', async () => {
      write('demo-content/posts/a.md', '---\n{ "title": "A", "date": 2026-01-01, "publishedWith": ["posts/b.md"] }\n---\nFiction.\n');
      const one = run(['quick']);
      assert.equal(await one.ended, 0, one.said());
      assert.match(one.said(), /quick finds no demo content there either: posts\/a\.md: publishedWith is written where a copy cannot take it out/);
      assert.equal(existsSync(inCopy('content')), false);
    });

    test('no demo content is laid in for a site\'s public host, nor where an install makes the content', () => {
      mkdirSync(inCopy('node_modules'), { recursive: true });
      assert.deepEqual(layDemoContent(work, site, { origin: 'https://example.org' }), { files: [], said: [], why: null });
      writeFileSync(inCopy('node_modules/.konzilo-made-by-install'), JSON.stringify({ files: ['content/posts/fetched.md'] }));
      assert.deepEqual(layDemoContent(work, site).files, []);
      writeFileSync(inCopy('node_modules/.konzilo-made-by-install'), JSON.stringify({ files: ['public/x.js'] }));
      assert.ok(layDemoContent(work, site, { origin: 'http://localhost' }).files.length > 0);
      // A link to where a person keeps the content leads nowhere in the image.
      symlinkSync('/nowhere/content', join(site, 'content'));
      assert.deepEqual(layDemoContent(work, site).files, []);
    });
  });
});

// A command looks at another's file by locking it for an instant, which may be the one in which the other
// locks its own; and may find it before a word is written there.
test('a command that has just begun is taken for one that lives, and whose script writes', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-begun-${process.pid}-`)));
  const { PATH } = process.env;
  const bin = flockIn(join(root, 'bin'));
  try {
    // The second lock asked for with no wait, the first command's on its own file, after the copy's, is
    // another's at that instant.
    renameSync(join(bin, 'flock'), join(bin, 'flock-itself'));
    writeFileSync(join(bin, 'flock'), `#!/bin/sh\nif [ "$1" = -n ]; then\n  echo x >>'${root}/asked'\n  if [ "$(wc -l <'${root}/asked')" -eq 2 ]; then exit 1; fi\nfi\nexec '${bin}/flock-itself' "$@"\n`);
    chmodSync(join(bin, 'flock'), 0o755);
    process.env.PATH = `${bin}:${PATH}`;
    const [one, two, three] = ['one', 'two', 'three'].map((name) => sharedCopy(root, { what: `konzilo run ${name}`, writes: true }));
    await one.makes(async () => {});
    await two.makes(async () => {});
    assert.deepEqual(two.met().beside, ['konzilo run one']);
    writeFileSync(join(root, 'commands', two.id), '');
    await three.makes(async () => {});
    assert.deepEqual(three.met().beside.sort(), ['another command', 'konzilo run one']);
    for (const command of [one, two, three]) command.leaves();
  } finally {
    process.env.PATH = PATH;
    rmSync(root, { recursive: true, force: true });
  }
});
