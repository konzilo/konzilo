// The *Design* page (ADR 0100), in a site in Compose, in Chromium, Firefox and WebKit: an Admin has it
// in the menu, and an Editor and a Reviewer have neither the page nor a way to its routes. In each
// browser a design with faults, chosen with the keyboard, shows each fault and changes nothing; one
// dropped on the page says what it replaces, is saved by the Admin's own account once they say so,
// with the site's logo, and is followed on the page until visitors see it; the export downloads as a
// zip with what was imported; and the design before comes back once the Admin has said yes to the one
// named. In Chromium besides: another Admin's import meanwhile is not undone by a yes to an older
// question; a design the site cannot be built in leaves visitors the site as it was, says so and what
// to do, and the previous design has the site built again; the settings say beside the logo and the
// icon that an import replaces them, and the page and they are in Swedish for one who reads that; and
// a design's file of nearly the largest size goes in and out, in the memory the service has.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { unzip, zipFiles } from '../src/design/zip.js';
import { bytesOf, ENGINES, errorsMet, reported } from './lib/editor.js';
import { machineNeeded, makeSite, openEditor, seeded, sessionAs, signIn } from './lib/site.js';

const NOTHING = { outside: [], refused: [], errors: [] };
const STANDARD = 'Konzilo’s default design';
const LIVE = 'Visitors see the site in this design.';
const COLORS = { chromium: 'teal', firefox: 'purple', webkit: 'olive' };

const drawing = (color, side) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} 8"><path fill="${color}" d="M0 0h8v8H0z"/></svg>\n`;
const packed = (design, files = []) => zipFiles([{ name: 'design.json', content: JSON.stringify({ konzilo: '0.45', ...design }) }, ...files]);
const design = (color, { tool } = {}) => packed({
  values: { '--kz-page-background-light': color },
  assets: { logo: 'mark.svg', icon: 'icon.svg' },
  ...(tool ? { tool } : {}),
}, [{ name: 'mark.svg', content: drawing(color, 24) }, { name: 'icon.svg', content: drawing(color, 8) }]);
// The most memory the service's own process has held, in MB, and how many processes of its container the
// kernel has ended for want of it, read in the container, whose first process is Docker's own.
const HELD = `
const { readdirSync, readFileSync } = require('node:fs');
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const [service] = readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name) && /^[^\\0]*node\\0(?:[^\\0]*\\0)*[^\\0]*konzilo-service\\.js\\0/.test(read('/proc/' + name + '/cmdline')));
process.stdout.write(JSON.stringify({
  most: Number(/^VmHWM:\\s+([0-9]+) kB$/m.exec(read('/proc/' + service + '/status'))?.[1]) / 1024,
  ended: Number(/^oom_kill ([0-9]+)$/m.exec(read('/sys/fs/cgroup/memory.events'))?.[1]),
}));
`;
const BROKEN = packed({ values: { '--kz-no-such-value': 'red', '--kz-page-text-light': 'red; } body { display: none' } });

describe('the Design page', { skip: machineNeeded('it changes the site\'s code, and reads what the service took of its memory') }, () => {
  let site;
  let token;

  const api = async (path) => {
    const answer = await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source${path}`, { headers: { authorization: `token ${token}` } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    return answer.json();
  };
  const latest = async () => (await api('/commits?limit=1&stat=false&verification=false&files=false'))[0];
  const credentialOf = (page) => page.evaluate(() => `token ${JSON.parse(localStorage.getItem('sveltia-cms.user')).token}`);
  const service = (path, credential, { body, type = 'application/octet-stream' } = {}) => fetch(`${site.origin.admin}/_konzilo/design${path}`, { method: body ? 'POST' : 'GET', headers: { ...(credential ? { authorization: credential } : {}), ...(body ? { 'content-type': type } : {}) }, body });

  // The page's three parts, by their headings.
  const part = (page, name) => page.getByRole('region', { name, exact: true });
  const now = (page) => part(page, 'The site’s design');
  const importing = (page) => part(page, 'Import a design');
  const previous = (page) => part(page, 'The previous design');
  const opened = async (engine) => {
    const session = await sessionAs(engine, site, 'anna');
    await session.page.getByRole('radio', { name: 'Design', exact: true }).click();
    await now(session.page).waitFor({ timeout: 30_000 });
    return session;
  };
  const choose = async (page, name, buffer) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), importing(page).getByRole('button', { name: /^Choose (?:a|another) file…$/ }).press('Enter')]);
    await chooser.setFiles({ name, mimeType: 'application/zip', buffer });
    await importing(page).getByRole('group', { name: `Import ${name}?` }).waitFor();
  };
  const drop = async (page, name, buffer) => {
    const held = await page.evaluateHandle(({ given, bytes }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(bytes), (one) => one.charCodeAt(0))], given, { type: 'application/zip' }));
      return transfer;
    }, { given: name, bytes: buffer.toString('base64') });
    const ground = page.locator('.kz-design-drop');
    for (const kind of ['dragenter', 'dragover', 'drop']) await ground.dispatchEvent(kind, { dataTransfer: held });
    await importing(page).getByRole('group', { name: `Import ${name}?` }).waitFor();
  };
  const replace = (page) => importing(page).getByRole('button', { name: 'Import and replace' }).press('Enter');
  // Until the focus is on an element that `where` finds, a button, the file chosen or what has just been
  // said, and it holds `words`. Lost, the focus is the whole page's, which holds every word there is.
  const focused = (page, where, words) => page.waitForFunction(([selector, held]) => document.activeElement?.matches(selector) && document.activeElement.textContent.includes(held), [where, words], { timeout: 30_000 });
  const [BUTTON, CHOSEN, SAID] = ['button', '.kz-design-ready', '.kz-design-told'];
  const shows = (page, words, within = 240_000) => now(page).getByText(words, { exact: true }).waitFor({ timeout: within });
  // The logo of the site's start page, as a visitor has it.
  const logoShown = async () => {
    const html = await (await fetch(`${site.origin.site}/`)).text();
    const [, src] = /<img[^>]*\ssrc="([^"]+\.svg)"/.exec(html.slice(html.indexOf('<header'))) ?? [];
    return src ? (await fetch(new URL(src, site.origin.site))).text() : null;
  };

  before(async () => {
    site = await makeSite({ name: `accept-design-page-${process.pid}`, people: 'anna:admin,ebba:editor,rut:reviewer' });
    // The site's own code, which will not build in a design whose tool says so.
    const config = join(site.directory, 'astro.config.mjs');
    writeFileSync(config, `${readFileSync(config, 'utf8')}
import { existsSync, readFileSync } from 'node:fs';
if (existsSync('content/design/design.json') && JSON.parse(readFileSync('content/design/design.json', 'utf8')).tool?.inputs?.breaks) throw new Error('no page is drawn in this design');
`);
    site.up('--build');
    token = site.state('instance-token');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  for (const engine of Object.keys(ENGINES)) {
    describe(`in ${engine}`, () => {
      const color = COLORS[engine];
      const file = `${color}.zip`;
      let anna;

      before(async () => {
        anna = await opened(engine);
      }, { timeout: 240_000 });
      after(() => anna?.browser.close());

      test('an Editor and a Reviewer have no way to the page, nor to a route of it', async () => {
        const ebba = await sessionAs(engine, site, 'ebba');
        try {
          // The editor has been told that Ebba is no Admin, as the browser's own list of what it loaded shows.
          await ebba.page.waitForFunction(() => performance.getEntriesByType('resource').some(({ name, responseEnd }) => name.endsWith('/_konzilo/is-admin') && responseEnd > 0), undefined, { timeout: 60_000 });
          await ebba.page.getByRole('radio', { name: 'Users', exact: true }).waitFor({ timeout: 60_000 });
          assert.equal(await ebba.page.getByRole('radio', { name: 'Design', exact: true }).count(), 0);
          await ebba.page.evaluate(() => {
            window.location.hash = '#/pages/design';
          });
          await ebba.page.getByText('Page not found.', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
          assert.equal(await ebba.page.locator('.kz-design').count(), 0);
          const credential = await credentialOf(ebba.page);
          for (const [path, given] of [[''], ['/export'], ['/import?file=a.zip', { body: BROKEN }], ['/previous', { body: '{"from":null}', type: 'application/json' }]]) {
            assert.deepEqual([path, (await service(path, credential, given)).status], [path, 403]);
            assert.deepEqual([path, (await service(path, null, given)).status], [path, 401]);
          }
          assert.deepEqual(reported(ebba.seen), NOTHING);
        } finally {
          await ebba.browser.close();
        }
        const rut = await openEditor(engine, site);
        try {
          await signIn(rut, site, seeded(site, 'rut'));
          await rut.page.getByText(/This account reads the site’s live preview only/).waitFor({ timeout: 60_000 });
          // The address of the page, once the editor has heard of it and drawn what it shows there.
          await rut.page.evaluate((to) => new Promise((shown) => {
            window.addEventListener('hashchange', () => requestAnimationFrame(() => requestAnimationFrame(shown)), { once: true });
            window.location.hash = to;
          }), '#/pages/design');
          assert.equal(await rut.page.locator('.kz-design').count(), 0);
          assert.equal(await rut.page.getByRole('radio', { name: 'Design', exact: true }).count(), 0);
        } finally {
          await rut.browser.close();
        }
      }, { timeout: 240_000 });

      test('a design with faults shows each of them and changes nothing', async () => {
        const { sha } = await latest();
        const { page } = anna;
        // On the page before there is anything to say, so that a screen reader hears the first words.
        const lines = page.locator('.kz-design-told [role]');
        assert.ok(await lines.count() >= 4);
        for (const line of await lines.all()) assert.notEqual(await line.evaluate((one) => getComputedStyle(one).display), 'none');
        await choose(page, 'broken.zip', BROKEN);
        await importing(page).getByRole('button', { name: 'Cancel' }).press('Enter');
        await focused(page, BUTTON, 'Choose a file…');
        await choose(page, 'broken.zip', BROKEN);
        await replace(page);
        const refused = importing(page).getByRole('group', { name: 'broken.zip was not imported, and nothing was changed:' });
        await refused.waitFor({ timeout: 60_000 });
        const faults = await refused.getByRole('listitem').allTextContents();
        assert.equal(faults.length, 2, faults.join(' | '));
        assert.ok(faults.some((one) => one.includes('‘--kz-no-such-value’')) && faults.some((one) => one.includes('‘--kz-page-text-light’')), faults.join(' | '));
        await focused(page, SAID, '--kz-no-such-value');
        assert.equal((await latest()).sha, sha, 'nothing is saved');
        await now(page).getByText(STANDARD).waitFor();
        // The refusal's own answer, which the browser logs.
        assert.deepEqual(errorsMet(anna.seen), [`422 ${site.origin.admin}/_konzilo/design/import?file=broken.zip`]);
      }, { timeout: 120_000 });

      test('a design dropped on the page says what it replaces, and is the site\'s once the Admin says so and the site is built', async () => {
        const { sha } = await latest();
        const { page } = anna;
        await drop(page, file, design(color));
        const ready = importing(page).getByRole('group', { name: `Import ${file}?` });
        await ready.getByText(`It replaces ${STANDARD} whole`).waitFor();
        await ready.getByText('it replaces the site’s own in the site settings too').waitFor();
        await focused(page, CHOSEN, `Import ${file}?`);
        assert.equal((await latest()).sha, sha, 'nothing is sent before the Admin says so');
        await replace(page);
        await focused(page, SAID, `${file} is now the site’s design. It changed the site’s logo and icon too.`);
        await now(page).getByText(file, { exact: true }).waitFor();
        await now(page).getByText(/^The site is being built with this design\./).waitFor({ timeout: 60_000 });
        await shows(page, LIVE);
        const save = await latest();
        assert.deepEqual([save.author.username, save.commit.message.split('\n')[0]], ['anna', `Import the design ${file}`], 'saved by the Admin\'s own account');
        await now(page).getByText(/^Chosen .+ by .+\.$/).waitFor({ timeout: 60_000 });
        assert.ok((await logoShown())?.includes(color), 'visitors have the design\'s logo');
        assert.deepEqual(reported(anna.seen), NOTHING);
      }, { timeout: 420_000 });

      test('a visitor sees the public site in the design\'s own colour', async () => {
        const page = await anna.context.newPage();
        try {
          await page.emulateMedia({ colorScheme: 'light' });
          await page.goto(`${site.origin.site}/`);
          const { value, ground, wanted } = await page.evaluate((given) => {
            const probe = document.body.appendChild(document.createElement('i'));
            probe.style.color = given;
            const { color: painted } = getComputedStyle(probe);
            probe.remove();
            return { value: getComputedStyle(document.documentElement).getPropertyValue('--kz-page-background-light').trim(), ground: getComputedStyle(document.querySelector('.kz-page')).backgroundColor, wanted: painted };
          }, color);
          assert.deepEqual({ value, ground }, { value: color, ground: wanted });
        } finally {
          await page.close();
        }
      }, { timeout: 60_000 });

      test('the export downloads the design as a zip', async () => {
        const { page } = anna;
        const [download] = await Promise.all([page.waitForEvent('download'), now(page).getByRole('button', { name: 'Export the design' }).press('Enter')]);
        assert.equal(download.suggestedFilename(), `${site.name}-design.zip`);
        const files = unzip(await bytesOf(download));
        const [name] = [...files.keys()].filter((one) => one.endsWith('design.json'));
        const { values, assets } = JSON.parse(files.get(name));
        assert.deepEqual(values, { '--kz-page-background-light': color });
        assert.equal(files.get(name.replace('design.json', assets.logo)).toString(), drawing(color, 24));
        await now(page).getByText(`The design was exported as ${site.name}-design.zip.`).waitFor();
        await focused(page, BUTTON, 'Export the design');
      }, { timeout: 60_000 });

      test('the previous design comes back once the Admin has said yes to the one named', async () => {
        const { sha } = await latest();
        const { page } = anna;
        const back = previous(page).getByRole('button', { name: 'Use the previous design' });
        const question = page.getByRole('alertdialog', { name: 'Use the previous design?' });
        await back.press('Enter');
        await question.getByText(`This brings back ${STANDARD}.`).waitFor();
        await question.getByText(`It replaces ${file} whole`).waitFor();
        await focused(page, BUTTON, 'Cancel');
        await page.keyboard.press('Enter');
        await question.waitFor({ state: 'hidden' });
        assert.equal((await latest()).sha, sha, 'nothing is changed at a no');
        await back.press('Enter');
        await question.getByRole('button', { name: 'Use the previous design' }).click();
        await focused(page, SAID, `${STANDARD} is the site’s design again. It changed the site’s logo and icon too.`);
        await shows(page, LIVE);
        await now(page).getByText(STANDARD, { exact: true }).waitFor();
        await previous(page).getByText(file, { exact: true }).waitFor();
        assert.ok(!(await logoShown())?.includes(color), 'and so does the logo');
        assert.deepEqual(reported(anna.seen), NOTHING);
      }, { timeout: 420_000 });
    });
  }

  describe('in chromium besides', () => {
    let anna;
    before(async () => {
      anna = await opened('chromium');
    }, { timeout: 120_000 });
    after(() => anna?.browser.close());

    test('a yes to an older question undoes no design another Admin has imported meanwhile', async () => {
      const { page } = anna;
      await previous(page).getByRole('button', { name: 'Use the previous design' }).click();
      const question = page.getByRole('alertdialog', { name: 'Use the previous design?' });
      await question.waitFor();
      const other = await service('/import?file=navy.zip', await credentialOf(page), { body: design('navy') });
      assert.equal(other.status, 200, await other.text());
      const { sha } = await latest();
      await question.getByRole('button', { name: 'Use the previous design' }).click();
      const refused = previous(page).getByRole('group', { name: 'The previous design was not brought back, and nothing was changed:' });
      await refused.getByText(/^the site’s design was changed meanwhile/).waitFor({ timeout: 60_000 });
      await now(page).getByText('navy.zip', { exact: true }).waitFor();
      assert.equal((await latest()).sha, sha);
      await shows(page, LIVE);
      assert.deepEqual(errorsMet(anna.seen), [`422 ${site.origin.admin}/_konzilo/design/previous`]);
    }, { timeout: 420_000 });

    test('a design the site cannot be built in leaves the site as it was, and the previous one has it built again', async () => {
      const { page } = anna;
      // The design that stands, whichever a test before this one left, and the logo visitors have in it.
      const [stood, logo] = [await now(page).locator('p').first().textContent(), await logoShown()];
      await choose(page, 'fragile.zip', design('maroon', { tool: { inputs: { breaks: true } } }));
      await replace(page);
      await now(page).getByText(/^This design has not reached visitors: the site could not be built from it, .+ Import a design that has been put right, or use the previous design, and the site is built again\./).waitFor({ timeout: 240_000 });
      assert.equal(await logoShown(), logo, 'visitors see the site as it was');
      await previous(page).getByRole('button', { name: 'Use the previous design' }).click();
      await page.getByRole('alertdialog', { name: 'Use the previous design?' }).getByRole('button', { name: 'Use the previous design' }).click();
      await focused(page, SAID, `${stood} is the site’s design again.`);
      await shows(page, LIVE);
      assert.equal(await logoShown(), logo);
      assert.deepEqual(reported(anna.seen), NOTHING);
    }, { timeout: 600_000 });

    test('the settings say beside the logo and the icon that an import replaces them, and all of it is in Swedish for one who reads that', async () => {
      const sven = await openEditor('chromium', site, { locale: 'sv-SE', held: { 'sveltia-cms.user': site.signIns.get('anna'), 'sveltia-cms.prefs': '{"locale":"sv"}' } });
      try {
        await sven.page.getByRole('radio', { name: 'Design', exact: true }).click();
        for (const heading of ['Webbplatsens design', 'Importera en design', 'Den förra designen']) await part(sven.page, heading).waitFor({ timeout: 30_000 });
        await sven.page.goto(`${site.origin.admin}/#/collections/settings/entries/settings`);
        await sven.page.getByText('Logotypen och logotypen för mörk bakgrund byts ut när en Admin importerar en design som har en logotyp.').first().waitFor({ timeout: 60_000 });
        await sven.page.getByText('Ikonen byts ut när en Admin importerar en design som har en ikon.').first().waitFor();
        assert.deepEqual(reported(sven.seen), NOTHING);
      } finally {
        await sven.browser.close();
      }
    }, { timeout: 180_000 });

    test('a file of nearly the largest size goes in and out, in the memory the service has', async () => {
      const typeface = () => {
        const bytes = randomBytes(9_600_000);
        bytes.write('wOF2', 0, 'latin1');
        bytes.writeUInt32BE(bytes.length, 8);
        return bytes;
      };
      const faces = [1, 2, 3, 4, 5].map((at) => ({ family: `Face ${at}`, weight: '200 900', upright: `face-${at}.woff2`, license: 'license.txt' }));
      const large = packed({ assets: { typefaces: faces } }, [{ name: 'license.txt', content: 'Free to use.\n' }, ...faces.map(({ upright }) => ({ name: upright, content: typeface() }))]);
      assert.ok(large.length > 48_000_000 && large.length < 50_000_000, String(large.length));
      const credential = await credentialOf(anna.page);
      const answer = await service('/import?file=large.zip', credential, { body: large });
      assert.equal(answer.status, 200, await answer.text());
      const exported = await service('/export', credential);
      assert.equal(exported.status, 200);
      assert.ok((await exported.arrayBuffer()).byteLength > 48_000_000, 'the export has the typefaces');
      const { most, ended } = JSON.parse(site.compose('exec', '-T', 'editors', 'node', '-e', HELD));
      process.stderr.write(`the service held ${Math.round(most)} MB at most\n`);
      assert.equal(ended, 0, 'the kernel has ended no process of it');
      // More than the file itself, or it is not the service that was measured.
      assert.ok(most > 100 && most < 384, `the service held ${Math.round(most)} MB at most, of its 384`);
      await now(anna.page).getByText('large.zip', { exact: true }).waitFor({ timeout: 60_000 });
    }, { timeout: 420_000 });
  });
});
