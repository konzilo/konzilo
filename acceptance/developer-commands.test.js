// A site as `konzilo new-site` makes it, run by a developer's commands in Konzilo's images (ADR
// 0011): its files hold none of Konzilo but the major; `konzilo up` starts the whole local copy on
// the built-in templates, where a person signs in and a save is published; `konzilo dev` answers at
// the site's port and follows the site's folder; `konzilo eject` writes the built-in templates out,
// and the dev server and the next build take a change to one of them; `konzilo run` beside it gives back
// nothing of the demo content, which the dev server goes on showing; `konzilo run` runs a script
// of the site's own that imports the core, and gives back files that are the person's own, whatever
// their user ID on Linux; a command that a signal ends takes its container with it, once a script has
// had its time to end and what it wrote is given back; `konzilo down --volumes` leaves nothing, but
// for a command that still runs, of which it says so; and `konzilo up` starts it all again for a
// person on Linux of another user ID, whose files the services read a copy of. Chromium alone, since
// the editor is proved in every engine elsewhere (ADR 0014).

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { thisPerson } from '../src/developer/person.js';
import { hearReloads } from '../src/preview/dev-server.js';
import { reported } from './lib/editor.js';
import { saveSeen } from './lib/saved.js';
import { buildImages, makeSite, openEditor, signIn } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
const major = version.startsWith('0.') ? version.split('.').slice(0, 2).join('.') : version.split('.')[0];

// The demo content's published article a save changes, and its page.
const ARTICLE = 'Golden harbours and the harbour';
const PAGE = '/golden-harbours-and-the-harbour/';

describe('a site made by konzilo new-site, run by a developer\'s commands', () => {
  let site;
  let dev = null;
  // The end of what `konzilo dev` said, Compose's and Astro's lines among it.
  let said = '';
  // How many times Astro's dev server has said it is ready, at its start and at each start again.
  let readies = 0;
  let reloads = 0;
  let stopHearing = () => {};

  // Ends `konzilo dev` as Ctrl-C in its terminal does, by a signal to its whole process group, Compose
  // among it, and waits for it to end.
  const stopDev = async () => {
    if (!dev || dev.exitCode !== null || dev.signalCode !== null) return;
    const ended = new Promise((resolve) => {
      dev.once('exit', resolve);
      setTimeout(resolve, 30_000);
    });
    process.kill(-dev.pid, 'SIGINT');
    await ended;
  };

  // The containers of the developer's own commands that are there, by their names.
  const developing = () => execFileSync('docker', ['ps', '--all', '--filter', `label=com.docker.compose.project=${site.project}`, '--filter', 'label=com.docker.compose.service=develop', '--format', '{{.Names}} {{.State}}'], { encoding: 'utf8' }).trim();

  // Konzilo's command, as a developer runs it in the site's folder.
  const konzilo = (...args) => spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site.directory, env: { ...site.env }, encoding: 'utf8', maxBuffer: 1 << 26 });
  const file = (path) => join(site.directory, path);

  // What an address answers, once it answers 200 with `words`, or what it answered when the time
  // was up.
  const answering = async (address, words, within = 180_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      let said = 'nothing';
      try {
        const answer = await fetch(address);
        const text = await answer.text();
        if (answer.status === 200 && text.includes(words)) return text;
        said = `${answer.status} ${text.slice(0, 300)}`;
      } catch (error) {
        said = error.cause?.code ?? error.message;
      }
      if (Date.now() > deadline) return said;
      await new Promise((go) => setTimeout(go, 500));
    }
  };

  before(async () => {
    site = await makeSite({ name: `accept-dev-${process.pid}`, templates: 'built-in' });
  }, { timeout: 120_000 });

  after(async () => {
    stopHearing();
    await stopDev();
    site?.remove();
  });

  test('makes a site whose files hold none of Konzilo but the major, a Git repository of one commit', () => {
    const manifest = JSON.parse(readFileSync(file('package.json'), 'utf8'));
    assert.deepEqual(manifest.engines, { konzilo: major });
    for (const field of ['dependencies', 'devDependencies', 'overrides']) assert.equal(manifest[field], undefined, field);
    assert.deepEqual(manifest.scripts, { dev: 'konzilo dev', build: 'konzilo build' });
    for (const path of ['compose.yaml', 'vendor', 'node_modules', 'astro.config.mjs', 'site-description.json', 'src']) assert.equal(existsSync(file(path)), false, path);
    for (const path of ['.env', '.gitignore', 'README.md', 'local-secrets/account-password']) assert.ok(existsSync(file(path)), path);
    assert.equal(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: site.directory, encoding: 'utf8' }).trim(), '1');
  });

  test('konzilo up starts the whole local copy on the built-in templates, and says its addresses', async () => {
    buildImages(site);
    const up = konzilo('up', '--wait-timeout', '600');
    assert.equal(up.status, 0, up.stderr);
    assert.match(up.stdout, new RegExp(`^The site: +${site.origin.site.replaceAll('.', '\\.')}$`, 'm'));
    assert.match(up.stdout, new RegExp(`^The editor: +${site.origin.admin.replaceAll('.', '\\.')}[,;] .*konzilo code`, 'm'));
    assert.match(await answering(`${site.origin.site}${PAGE}`, ARTICLE), new RegExp(ARTICLE));
  });

  test('signs a person in, and publishes a save to visitors within a minute', async () => {
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site);
      const { page } = session;
      await page.getByText(ARTICLE).first().click();
      const headline = page.getByRole('textbox', { name: 'Main headline' });
      await headline.waitFor();
      await headline.fill('A headline saved on the built-in templates');
      await saveSeen(page);
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    } finally {
      await session.browser.close();
    }
    assert.match(await answering(`${site.origin.site}${PAGE}`, 'A headline saved on the built-in templates', 90_000), /A headline saved on the built-in templates/);
  });

  // A site that has content of its own runs on it alone, and one with none on the demo content
  // (bin/konzilo-demo-content.js): the post written goes again before the copy is made again.
  test('konzilo dev answers at the site\'s port, and follows a post written in the site\'s folder, and removed', async () => {
    // For the run beside it below, here since a change to package.json makes the dev server start again.
    const manifest = JSON.parse(readFileSync(file('package.json'), 'utf8'));
    writeFileSync(file('package.json'), `${JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, count: 'node count.mjs' } }, null, 2)}\n`);
    writeFileSync(file('count.mjs'), "import { readdirSync, writeFileSync } from 'node:fs';\nwriteFileSync('count.txt', String(readdirSync('content/articles').length));\n");
    dev = spawn(process.execPath, [join(core, 'bin/konzilo.js'), 'dev'], { cwd: site.directory, env: { ...site.env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    for (const stream of [dev.stdout, dev.stderr]) {
      stream.on('data', (chunk) => {
        said = (said + chunk).slice(-20_000);
        readies += (String(chunk).match(/ready in/g) ?? []).length;
      });
    }
    assert.match(await answering(`${site.origin.dev}${PAGE}`, ARTICLE, 300_000), new RegExp(ARTICLE), said);
    assert.match(said, new RegExp(`The dev server: ${site.origin.dev.replaceAll('.', '\\.')}, reloading as the site's files change`));
    stopHearing = hearReloads(Number(new URL(site.origin.dev).port), () => { reloads += 1; });
    mkdirSync(file('content/articles'), { recursive: true });
    writeFileSync(file('content/articles/lanterns-at-dusk.md'), '---\ntitle: "Lanterns at dusk"\ndate: 2026-01-12T08:00:00Z\nmodified: 2026-01-12T08:00:00Z\nheadline: "Lanterns at dusk"\nstandfirst: "The harbour lights its lanterns."\nauthors: ["ines-holm"]\ncategory: ["meadows"]\ntopics: ["orchards"]\n---\n\nThe lanterns are lit at dusk.\n');
    assert.match(await answering(`${site.origin.dev}/lanterns-at-dusk/`, 'The lanterns are lit at dusk.', 60_000), /The lanterns are lit at dusk\./, said);
    rmSync(file('content'), { recursive: true });
    let gone = 0;
    for (const deadline = Date.now() + 60_000; gone !== 404 && Date.now() < deadline; await new Promise((go) => setTimeout(go, 500))) gone = (await fetch(`${site.origin.dev}/lanterns-at-dusk/`)).status;
    assert.equal(gone, 404, said);
  });

  test('konzilo eject writes the built-in templates out, which the dev server takes, reloading on a change to one', async () => {
    const ejected = konzilo('eject');
    assert.equal(ejected.status, 0, ejected.stderr);
    assert.match(ejected.stderr, /wrote the built-in templates of Konzilo .* as the site's own, \d+ files: the site runs on them from now on/);
    for (const path of ['astro.config.mjs', 'site-description.json', 'src/layouts/Site.astro']) assert.ok(existsSync(file(path)), path);
    assert.equal(konzilo('eject').status, 1, 'refused, the site holding templates of its own');
    // The dev server makes its copy again from the site's own templates, starts again, and answers.
    for (const deadline = Date.now() + 300_000; readies < 2 && Date.now() < deadline;) await new Promise((go) => setTimeout(go, 500));
    assert.match(said, /astro\.config\.mjs changed: making the site's code ready again/);
    assert.equal(readies, 2, said);
    assert.match(await answering(`${site.origin.dev}${PAGE}`, ARTICLE, 120_000), new RegExp(ARTICLE), said);
    const layout = readFileSync(file('src/layouts/Site.astro'), 'utf8');
    const heard = reloads;
    writeFileSync(file('src/layouts/Site.astro'), layout.replace('<footer>', '<footer><p data-changed>Changed by the developer</p>'));
    assert.match(await answering(`${site.origin.dev}${PAGE}`, 'Changed by the developer', 60_000), /Changed by the developer/, said);
    for (let tries = 0; reloads === heard && tries < 50; tries += 1) await new Promise((go) => setTimeout(go, 100));
    assert.ok(reloads > heard, `the dev server told its pages to reload: ${said}`);
  });

  test('konzilo run beside konzilo dev finds the demo content, which the dev server goes on showing, and gives back none of it', async () => {
    const statuses = new Set();
    let running = true;
    const watching = (async () => {
      while (running) {
        statuses.add(await fetch(`${site.origin.dev}${PAGE}`).then(({ status }) => status, () => 'no answer'));
        await new Promise((go) => setTimeout(go, 100));
      }
    })();
    const run = spawn(process.execPath, [join(core, 'bin/konzilo.js'), 'run', 'count'], { cwd: site.directory, env: { ...site.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let words = '';
    for (const stream of [run.stdout, run.stderr]) stream.on('data', (chunk) => { words += chunk; });
    const status = await new Promise((resolve) => run.once('close', resolve));
    running = false;
    await watching;
    assert.equal(status, 0, words);
    assert.match(words, /finds the demo content there, which is not given back/);
    assert.match(words, /gave back to the site's folder what count wrote, changed or removed: count\.txt\n/);
    assert.ok(Number(readFileSync(file('count.txt'), 'utf8')) > 0, 'the script found the demo content');
    assert.equal(existsSync(file('content')), false, words);
    assert.deepEqual([...statuses], [200], said);
  });

  test('konzilo build writes the site\'s pages, the changed component among them, into its dist/', async () => {
    stopHearing();
    await stopDev();
    assert.equal(dev.signalCode, 'SIGINT', said);
    assert.equal(developing(), '', 'the dev server\'s container went with it');
    const built = konzilo('build');
    assert.equal(built.status, 0, built.stderr);
    assert.match(readFileSync(file(`dist${PAGE}index.html`), 'utf8'), /Changed by the developer/);
  });

  test('konzilo run runs a script of the site\'s own that imports the core, and gives back what it wrote', () => {
    const manifest = JSON.parse(readFileSync(file('package.json'), 'utf8'));
    writeFileSync(file('package.json'), `${JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, parts: 'node parts.mjs' } }, null, 2)}\n`);
    writeFileSync(file('parts.mjs'), "import { writeFileSync } from 'node:fs';\nimport * as parts from '@kntnt/konzilo/article-parts';\nwriteFileSync('parts.json', JSON.stringify(Object.keys(parts)));\nconsole.log('the parts are read');\n");
    const ran = konzilo('run', 'parts');
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, /the parts are read/);
    assert.ok(JSON.parse(readFileSync(file('parts.json'), 'utf8')).length > 0, 'written into the site\'s folder');
  });

  // `konzilo run` of a script that waits until it is ended, `ends` what it does at a signal, once it
  // waits: the command, how it ends, its status or its signal, and what it has said.
  const waitingScript = async (ends = '') => {
    const manifest = JSON.parse(readFileSync(file('package.json'), 'utf8'));
    writeFileSync(file('package.json'), `${JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, wait: 'node wait.mjs' } }, null, 2)}\n`);
    writeFileSync(file('wait.mjs'), `import { writeFileSync } from 'node:fs';\nwriteFileSync('begun.txt', String(Date.now()));\nfor (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => { ${ends || 'process.exit(0);'} });\nconsole.log('the script waits');\nsetTimeout(() => {}, 600_000);\n`);
    const waiting = spawn(process.execPath, [join(core, 'bin/konzilo.js'), 'run', 'wait'], { cwd: site.directory, env: { ...site.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    const ended = new Promise((resolve) => waiting.once('close', (status, by) => resolve(by ?? status)));
    let words = '';
    for (const stream of [waiting.stdout, waiting.stderr]) stream.on('data', (chunk) => { words += chunk; });
    for (const deadline = Date.now() + 60_000; !words.includes('the script waits') && Date.now() < deadline;) await new Promise((go) => setTimeout(go, 100));
    assert.match(words, /the script waits/);
    return { command: waiting, ended, words: () => words };
  };
  const written = (name) => (existsSync(file(name)) ? readFileSync(file(name), 'utf8') : null);

  // As a program stops a command, and as a terminal window that is closed ends what runs in it.
  test('a script that SIGTERM or SIGHUP ends has time to clean up, and what it wrote is given back; its container goes, and the command ends by that signal', async () => {
    for (const signal of ['SIGTERM', 'SIGHUP']) {
      const { command: waiting, ended, words } = await waitingScript("setTimeout(() => { writeFileSync('cleaned.txt', signal); process.exit(0); }, 700);");
      waiting.kill(signal);
      const late = setTimeout(() => waiting.kill('SIGKILL'), 30_000);
      assert.equal(await ended, signal, words());
      clearTimeout(late);
      assert.equal(written('cleaned.txt'), signal, words());
      assert.match(words(), /gave back to the site's folder what wait wrote, changed or removed: begun\.txt, cleaned\.txt/);
      assert.equal(developing(), '', signal);
    }
  });

  test('a script that takes no notice of a signal is killed at the next, and what it wrote is given back', async () => {
    rmSync(file('begun.txt'));
    const { command: waiting, ended, words } = await waitingScript('console.log("told");');
    waiting.kill('SIGTERM');
    await new Promise((go) => setTimeout(go, 1500));
    assert.equal(waiting.signalCode, null, 'it has its time');
    const from = Date.now();
    waiting.kill('SIGTERM');
    const late = setTimeout(() => waiting.kill('SIGKILL'), 30_000);
    assert.equal(await ended, 'SIGTERM', words());
    clearTimeout(late);
    assert.ok(Date.now() - from < 8000, 'the wait is over at once');
    assert.ok(written('begun.txt'), words());
    assert.equal(developing(), '');
  });

  test('a script that takes no notice of a signal is killed when its ten seconds are out, and what it wrote by then is given back', async () => {
    const { command: waiting, ended, words } = await waitingScript("writeFileSync('late.txt', signal);");
    const from = Date.now();
    waiting.kill('SIGTERM');
    const late = setTimeout(() => waiting.kill('SIGKILL'), 60_000);
    assert.equal(await ended, 'SIGTERM', words());
    clearTimeout(late);
    assert.ok(Date.now() - from >= 10_000, 'it had its time');
    assert.match(words(), /wait did not end in 10 s, and was stopped/);
    assert.equal(written('late.txt'), 'SIGTERM', words());
    assert.equal(developing(), '');
  });

  // On Linux a file is its user ID's, and a Mac's folder, as Docker mounts it, is anyone's who writes
  // there, so the site's folder is here a volume, whose files have the IDs Linux gives them, all
  // the person's, 1001 of the group 1500, and none of them another's to read.
  test('gives back what a script wrote as the own files of a person of another user ID on Linux, and takes them again', () => {
    const image = `konzilo-builder:${site.name}`;
    const volume = `${site.name}-person`;
    const folder = mkdtempSync(join(tmpdir(), 'konzilo-person-'));
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' });
    const inVolume = (command) => docker('run', '--rm', '--user', '0:0', '--volume', `${volume}:/site`, '--volume', `${site.directory}:/from:ro`, '--entrypoint', 'sh', image, '-c', command);
    try {
      docker('volume', 'create', volume);
      inVolume('cp -a /from/. /site/ && rm /site/parts.json && chown -R 1001:1500 /site && chmod -R go-rwx /site');
      const override = join(folder, 'person.yaml');
      writeFileSync(override, `services:\n  develop:\n    volumes: ["person:/site"]\nvolumes:\n  person:\n    name: ${volume}\n    external: true\n`);
      const program = `import { develop } from '${new URL('../src/developer/develop.js', import.meta.url).href}';
        const folder = process.cwd();
        process.exitCode = await develop('run', ['parts'], { folder, site: folder, env: process.env, say: () => {}, person: { platform: 'linux', uid: 1001, gid: 1500 } });`;
      for (const time of ['first', 'second']) {
        const ran = spawnSync(process.execPath, ['--input-type=module', '--eval', program], { cwd: site.directory, env: { ...site.env, COMPOSE_FILE: override }, encoding: 'utf8' });
        assert.equal(ran.status, 0, `the ${time} run: ${ran.stderr}`);
        assert.match(ran.stderr, /gave back to the site's folder what parts wrote, changed or removed: parts\.json/, `the ${time} run`);
      }
      assert.equal(inVolume('find /site ! -uid 1001 -o ! -gid 1500'), '', 'no file is another\'s');
      assert.ok(JSON.parse(inVolume('cat /site/parts.json')).length > 0);
    } finally {
      spawnSync('docker', ['volume', 'rm', '--force', volume]);
      rmSync(folder, { recursive: true, force: true });
    }
  });

  // What Docker still has of the copy, `kind` 'network' or 'volume', by its names.
  const left = (kind) => execFileSync('docker', [kind, 'ls', '--filter', `label=com.docker.compose.project=${site.project}`, '--format', '{{.Name}}'], { encoding: 'utf8' }).trim();

  // After the rest, since it takes the copy down.
  test('konzilo down --volumes leaves a developer\'s command that runs, saying so, and nothing once it has ended', async () => {
    const { command: waiting, ended } = await waitingScript();
    const [container] = developing().split(' ');
    const first = konzilo('down', '--volumes');
    assert.equal(first.status, 0, first.stderr);
    assert.ok(first.stderr.includes(`konzilo: konzilo run wait still runs, in the container ${container}: it goes on`), first.stderr);
    assert.equal(developing(), `${container} running`);
    waiting.kill('SIGTERM');
    await ended;
    const second = konzilo('down', '--volumes');
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stderr, /still runs|ended with it/);
    assert.deepEqual([left('network'), left('volume')], ['', '']);
  });

  // The volumes are Linux's own on every system, where a file is its user ID's, so that the services,
  // which run as 1000, read what the person's container copied only where it is given to them. On
  // Linux the person is whoever runs this, whose own files these are.
  const person = process.platform === 'linux' ? thisPerson() : { platform: 'linux', uid: 1001, gid: 1500 };
  test('konzilo up starts the whole local copy for a person of another user ID on Linux, and takes a change to the site at the next', { skip: person.uid === 1000 && 'user 1000\'s files the services read' }, async () => {
    const command = (name, ...args) => {
      const program = `import { ${name} } from '${new URL('../src/developer/local-copy.js', import.meta.url).href}';
        process.exitCode = ${name}(process.cwd(), ${JSON.stringify(args)}, { env: process.env, log: console.error, say: () => {}, person: ${JSON.stringify(person)} });`;
      const ran = spawnSync(process.execPath, ['--input-type=module', '--eval', program], { cwd: site.directory, env: { ...site.env }, encoding: 'utf8', maxBuffer: 1 << 26 });
      assert.equal(ran.status, 0, `${name}: ${ran.stderr.slice(-3000)}`);
    };
    const container = (service) => execFileSync('docker', ['ps', '--all', '--filter', `label=com.docker.compose.project=${site.project}`, '--filter', `label=com.docker.compose.service=${service}`, '--format', '{{.ID}}'], { encoding: 'utf8' }).trim();
    const inBuilder = (script) => execFileSync('docker', ['exec', container('builder'), 'sh', '-c', script], { encoding: 'utf8' }).trim();
    writeFileSync(file('gone.txt'), 'first');
    command('up', '--wait-timeout', '300');
    assert.match(await answering(`${site.origin.site}${PAGE}`, ARTICLE), new RegExp(ARTICLE));
    assert.equal(inBuilder('cat /site/gone.txt'), 'first');
    assert.equal(inBuilder('find /site -perm /007 ! -type l | wc -l'), '0', 'no file of the copy is another\'s to read');
    assert.equal(inBuilder('find /site ! -uid 1000 -name package.json -exec stat -c %u:%g {} +'), `${person.uid}:1000`);
    const web = container('web');
    rmSync(file('gone.txt'));
    writeFileSync(file('src/layouts/Site.astro'), readFileSync(file('src/layouts/Site.astro'), 'utf8').replace('Changed by the developer', 'Changed for the next start'));
    command('up', '--wait-timeout', '300');
    assert.match(await answering(`${site.origin.site}${PAGE}`, 'Changed for the next start'), /Changed for the next start/);
    assert.equal(inBuilder('ls /site/gone.txt 2>/dev/null || echo gone'), 'gone');
    assert.equal(container('web'), web, 'a container that reads nothing of the site is not made anew');
    command('down', '--volumes');
    assert.deepEqual([left('network'), left('volume')], ['', '']);
  });
});
