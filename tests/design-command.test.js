// `konzilo design import`, `export` and `previous` (ADR 0100): what each is asked, what it says, and
// the step each has done in the project, from a container of the seed's own, where Forgejo's address
// and the instance's token are.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { designRequest, usageOf, UsageError } from '../src/archive/command.js';
import { DesignRefusal, designOf } from '../src/design/command.js';
import { designStep } from '../src/design/step.js';
import { unzip, zipFiles } from '../src/design/zip.js';
import { sourceForgejo } from './lib/source-forgejo.js';

let folder;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-design-command-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

const DESIGN = zipFiles([{ name: 'design.json', content: JSON.stringify({ konzilo: '0.45', values: { '--kz-page-text-light': 'teal' } }) }]);

test('takes a file to import, a file or a folder to export to, and nothing to bring back the design before', () => {
  assert.deepEqual(designRequest(['import', 'harbour.zip']), { step: 'import', file: 'harbour.zip' });
  assert.deepEqual(designRequest(['import', '--', '-harbour.zip']), { step: 'import', file: '-harbour.zip' });
  assert.deepEqual(designRequest(['export']), { step: 'export', file: undefined });
  assert.deepEqual(designRequest(['export', 'out.zip']), { step: 'export', file: 'out.zip' });
  assert.deepEqual(designRequest(['previous']), { step: 'previous' });
  for (const [args, said] of [
    [[], /^design takes import, export or previous$/],
    [['take'], /^design takes import, export or previous, and was given take$/],
    [['import'], /^design import takes the design's file, a zip or a design\.json$/],
    [['import', 'a', 'b'], /^design import takes one file, and was given 2: a, b$/],
    [['export', 'a', 'b'], /^design export takes one file or folder, and was given 2: a, b$/],
    [['previous', 'a'], /^design previous takes no argument, and was given a$/],
    [['import', '--force', 'a'], /^unknown option '--force'$/],
  ]) assert.throws(() => designRequest(args), (error) => error instanceof UsageError && said.test(error.message), args.join(' '));
  assert.match(usageOf('design'), /konzilo design import <file>\n {2}konzilo design export \[<file or folder>\]\n {2}konzilo design previous/);
});

// Docker as the command uses it: Forgejo runs or not, and the step answers `answer`.
function docker(answer, { running = true } = {}) {
  const asked = [];
  return {
    asked,
    project: () => ({ name: 'harbour', site: 'harbour', volumes: { 'build-control': 'harbour_build-control', 'backup-control': 'harbour_backup-control', 'site-work': 'harbour_site-work' } }),
    compose: () => (running ? 'web\nforgejo\n' : 'web\n'),
    runService(service, command, options) {
      asked.push({ service, command, ...options });
      return `${JSON.stringify(answer)}\n`;
    },
  };
}
const NOW = new Date('2026-11-03T12:00:00Z');
const asking = (given, more = {}) => designOf({ folder: '/sites/harbour', docker: given, cwd: folder, now: NOW, ...more });
const refused = (promise, said) => assert.rejects(promise, (error) => error instanceof DesignRefusal && (typeof said === 'string' ? error.message === said : said.test(error.message)));

test('an import hands the file on standard input to a container of the seed\'s, with its name and the person\'s', async () => {
  writeFileSync(join(folder, 'harbour.zip'), DESIGN);
  const site = docker({ saved: { commit: 'c0ffee', images: ['logo', 'logo-dark', 'icon'] } });
  assert.deepEqual(await asking(site, { by: 'Ada Lind' }).import('harbour.zip'), ['the site has the design harbour.zip from its next build, which begins now, and with it its logo, its logo for dark backgrounds and its site icon']);
  assert.deepEqual(site.asked, [{
    service: 'seed',
    command: ['node', '/konzilo/src/archive/in-container.js', 'design', 'import', '{"file":"harbour.zip","by":"Ada Lind"}'],
    input: DESIGN,
    volumes: ['harbour_build-control:/control:ro', 'harbour_backup-control:/backup-control:ro', 'harbour_site-work:/work:ro'],
  }]);
  assert.deepEqual(await asking(docker({ saved: { commit: 'c0ffee', images: [] } })).import('harbour.zip'), ['the site has the design harbour.zip from its next build, which begins now']);
  assert.deepEqual(await asking(docker({ saved: { commit: null, images: [] } })).import('harbour.zip'), ['the site has the design harbour.zip already, so nothing is changed']);
});

test('a refused import says every fault in plain words, with nothing of the design\'s own that a terminal would act on', async () => {
  const refusals = [{ name: 'refusal.design-newer', values: { needs: '0.46', runs: '0.45' } }, { name: 'refusal.design-font', values: { file: 'a\u001b[2Jb.woff2' } }];
  await refused(asking(docker({ refusals })).import('harbour.zip'), /^harbour\.zip is not imported, and nothing is changed:\n {2}the design is made for Konzilo 0\.46, and this site runs 0\.45; update Konzilo first\n {2}[^\n\u001b]*‘a\[2Jb\.woff2’[^\n]*$/u);
});

test('refuses, before anything is asked of the site, a file that is not there, one too large, and a Forgejo that does not run', async () => {
  const site = docker({});
  await refused(asking(site).import('none.zip'), /none\.zip cannot be read: there is no such file$/);
  await refused(asking(site).import('.'), '. is a folder: name the design\'s zip, or its design.json');
  writeFileSync(join(folder, 'large.zip'), Buffer.alloc(51_100_000));
  await refused(asking(site).import('large.zip'), /^large\.zip is not imported, and nothing is changed:\n.*50 MB/);
  await refused(asking(docker({}, { running: false })).import('harbour.zip'), 'Forgejo does not run, and it keeps the site\'s design: start the site with konzilo up, and ask again');
  await refused(asking(docker({}, { running: false }), { server: true }).previous(), /start the site with konzilo start, and ask again$/);
  assert.deepEqual(site.asked, []);
});

test('an export writes the design\'s zip where it is told, or beside the caller by the site\'s name and the moment, and over no file', async () => {
  const site = docker({ file: 'harbour-design.zip', zip: DESIGN.toString('base64') });
  assert.equal(await asking(site).export(), join(folder, 'harbour-design-20261103T120000Z.zip'));
  assert.ok(readFileSync(join(folder, 'harbour-design-20261103T120000Z.zip')).equals(DESIGN));
  assert.equal(await asking(site).export('out.zip'), join(folder, 'out.zip'));
  await refused(asking(site).export('out.zip'), /out\.zip exists already, and an export never writes over a file$/);
  await refused(asking(site).export('none/out.zip'), /there is no such folder$/);
  await refused(asking(site).export('out.txt'), /out\.txt is neither a file ending in \.zip nor a folder that is there$/);
  await refused(asking(docker({ refusals: [{ name: 'refusal.image-gone', values: { name: 'mark.svg' } }] })).export('b.zip'), /^the design is not exported:\n {2}.*mark\.svg/);
  assert.deepEqual(readdirSync(folder).filter((name) => name.startsWith('b.')), []);
});

test('the design before says which it is', async () => {
  const back = (saved) => asking(docker({ saved: { commit: 'c0ffee', images: [], ...saved } }), { by: 'Ada Lind' }).previous();
  assert.deepEqual(await back({ file: 'harbour.zip', images: ['logo'] }), ['the site has the design before, harbour.zip, from its next build, which begins now, and with it its logo']);
  assert.deepEqual(await back({ file: null, left: ['logo', 'logo-dark'] }), ['the site has the design before from its next build, which begins now. The site keeps its logo and its logo for dark backgrounds as they are, since those from before are gone, from the site\'s history too']);
  assert.deepEqual(await back({ file: null, left: ['icon'] }), ['the site has the design before from its next build, which begins now. The site keeps its site icon as it is, since the one from before is gone, from the site\'s history too']);
  assert.deepEqual(await back({ file: null, left: ['logo'], kept: ['logo-dark'] }), ['the site has the design before from its next build, which begins now. The site keeps its logo as it is, since the one from before is gone, from the site\'s history too, and its logo for dark backgrounds as it is, so that the two logos match']);
  assert.deepEqual(await back({ file: null }), ['the site has the design before from its next build, which begins now']);
  assert.deepEqual(await back({ standard: true }), ['the site has Konzilo\'s default design from its next build, which begins now']);
  await refused(asking(docker({ refusals: [{ name: 'refusal.design-first', values: {} }] })).previous(), 'no design is brought back, and nothing is changed:\n  the site has had no other design to bring back');
});

test('the step in the project imports, exports and brings back by the store', async () => {
  const forgejo = sourceForgejo({ 'settings.json': '{}' });
  const step = (name, about, input) => designStep([name, ...(about ? [JSON.stringify(about)] : [])], { input: async () => input, store: { forgejo: 'http://forgejo', repository: 'harbour/source', token: 'secret', runs: '0.45', known: forgejo.known(), get: forgejo.get, pause: async () => {} } });
  const { saved } = await step('import', { file: 'harbour.zip', by: 'Ada Lind' }, DESIGN);
  assert.ok(saved.commit);
  assert.equal(forgejo.log()[0], 'Import the design harbour.zip\n\nImported by Ada Lind');
  const { file, zip } = await step('export');
  assert.equal(file, 'harbour-design.zip');
  assert.equal(JSON.parse(unzip(Buffer.from(zip, 'base64')).get('design.json')).values['--kz-page-text-light'], 'teal');
  assert.equal((await step('previous', {})).saved.standard, true);
  await assert.rejects(step('take'), /No step design take/);
});
