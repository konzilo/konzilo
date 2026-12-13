// A refused block in the live preview, in a site in Compose, in each browser engine (ADR 0032): a
// draft the site refuses for blocks of its body alone is drawn all the same, each such block
// marked where it stands by a layer of the core's own, with how many refusals it holds, blurred
// as it last looked where it went through before and a stand-in where it never did, while what is
// written beside it shows; the marks follow each answer where a draft changes nothing else on the
// page, which is then not drawn again: a refusal written into a component, a second one, one put
// right, and all of them; a card refused within a refused section gives one mark, on the
// section; a click on a marked block selects its block in the structure field, and the line round
// it is whole while that block, or one within it, is selected; no note stands above such a page
// of the structure field, and above one of the body field the note says what to change; a
// field's refusal still leaves the last good page, with the note above it; a tab of the live
// preview marks the blocks too; and the build of the same source refuses the post and publishes
// nothing of it. The components, their check and their look are this test's own.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ENGINES, openEditor, openNew, signIn } from './lib/editor.js';
import { framesWhile, isBlank } from './lib/frames.js';
import { askedOfPage } from './lib/pane-page.js';
import { makeSite } from './lib/site.js';

const ON_THE_PAGE = 60_000;

// A section and a card, each with one setting of two values, which a design draws with a class
// of its own; the section places its block's mark itself, and the card leaves it to the core.
const COMPONENTS = {
  section: { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } },
  card: { label: 'Card', form: 'container', body: 'blocks', attributes: { tone: { type: 'string', label: 'Tone', values: ['calm', 'loud'], default: 'calm' } } },
};
const SECTION = '<section class="site-section" data-surface={Astro.props.surface} data-konzilo-block={Astro.props["data-konzilo-block"]}><slot /></section>\n';
const CARD = '<div class="site-card" data-tone={Astro.props.tone}><slot /></div>\n';
// The site's own check: a section holds something.
const CHECKS = "export function componentProblems(name, attributes, blocks) {\n  return name === 'section' && blocks.length === 0 ? ['a section needs something in it'] : [];\n}\n";

const section = (words, setting = '') => `:::section${setting}\n\n${words}\n\n:::`;
// A canvas of two sections the site takes. Its first section, then, as it is written refused, for
// a setting, for a setting it does not have too, and holding a refused card alone, which leaves
// it nothing the site takes, so that the site's own check refuses it as well; its second section
// changed, and grown long enough for the page to scroll; and a third, refused from the start.
const FIRST = section('First words.', '{surface="raised"}');
const SECOND = section('Second words.');
const TAKEN = [FIRST, SECOND].join('\n\n');
const FIRST_REFUSED = section('First words, written on.', '{surface="dark"}');
const FIRST_REFUSED_TWICE = section('First words, written on.', '{surface="dark" mood="odd"}');
const FIRST_NESTED = '::::section{surface="raised"}\n\n:::card{tone="odd"}\n\nCard words.\n\n:::\n\n::::';
const LINES = Array.from({ length: 160 }, (_, at) => `Line ${at + 1}.`);
const SECOND_CHANGED = section(['Second words, changed.', ...LINES].join('\n\n'));
const THIRD_REFUSED = section('Third words.', '{surface="dim"}');
const REFUSED = [FIRST_REFUSED, SECOND_CHANGED, THIRD_REFUSED].join('\n\n');

describe('a refused block in the live preview', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-refused-${process.pid}` });
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.components = COMPONENTS;
    description.componentChecks = 'component-checks.mjs';
    // A canvas is written in the structure field, and an article in the body field; both take a
    // section.
    description.types.canvas = { ...description.types.canvas, editor: 'structure', elements: [...description.types.canvas.elements, 'section', 'card'] };
    description.types.article = { ...description.types.article, elements: [...description.types.article.elements, 'section'] };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    writeFileSync(join(site.directory, 'component-checks.mjs'), CHECKS);
    writeFileSync(join(site.directory, 'src/components/Section.astro'), SECTION);
    writeFileSync(join(site.directory, 'src/components/Card.astro'), CARD);
    const configured = join(site.directory, 'astro.config.mjs');
    const config = readFileSync(configured, 'utf8');
    const directives = "directives: { form: './src/components/Form.astro' }";
    assert.ok(config.includes(directives), 'the template gives its form component through directives');
    writeFileSync(configured, config.replace(directives, "directives: { form: './src/components/Form.astro', section: './src/components/Section.astro', card: './src/components/Card.astro' }"));
    site.up('--build');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  const paneOf = (page) => page.frameLocator('iframe.preview');
  const frameOf = (page) => paneOf(page).frameLocator('iframe');
  const until = async (check, within = ON_THE_PAGE) => {
    const deadline = Date.now() + within;
    for (;;) {
      try {
        return await check();
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await new Promise((go) => setTimeout(go, 250));
      }
    }
  };
  // Each mark on a page, a frame's or a tab's: the block it stands on, by the block's mark, what
  // its label says, whether its block is blurred, as one drawn as it last looked is, how its line
  // is drawn, and whether it lies over the block's own box.
  const marksOn = (shown) => askedOfPage(shown, () => shown.locator('konzilo-preview-marks .layer').evaluateAll((layers) => layers.map((layer) => {
    const style = getComputedStyle(layer);
    const [box, block] = [layer.getBoundingClientRect(), document.querySelector(`[data-konzilo-block="${layer.dataset.block}"]`).getBoundingClientRect()];
    return {
      block: layer.dataset.block,
      label: layer.textContent.trim(),
      blurred: /blur/.test(style.backdropFilter || style.webkitBackdropFilter || ''),
      line: style.borderTopStyle,
      over: Math.abs(box.left - block.left) < 1 && Math.abs(box.top - block.top) < 1 && Math.abs(box.width - block.width) < 1 && Math.abs(box.height - block.height) < 1,
    };
  })));
  const marked = async (shown, expected) => until(async () => assert.deepEqual(await marksOn(shown), expected));
  const mark = (block, label, blurred, line = 'dashed') => ({ block, label, blurred, line, over: true });

  for (const engine of Object.keys(ENGINES)) {
    describe(`in ${engine}`, () => {
      let session;
      let page;
      const title = `A canvas in ${engine}`;

      before(async () => {
        session = await openEditor(engine, site);
        ({ page } = session);
        await signIn(session, site);
      }, { timeout: 300_000 });

      after(() => session?.browser.close());

      const tree = () => page.locator('.konzilo-tree-host').first();
      // The body in the structure field's Markdown made what `change` makes of it, and the tree
      // shown again, with nothing selected: back from the Markdown the block the caret was in is,
      // the last one.
      const rewrite = async (change) => {
        await tree().locator('.konzilo-tree-modes button').nth(1).click();
        const source = tree().locator('.konzilo-tree-source');
        await source.fill(change(await source.inputValue()));
        await tree().locator('.konzilo-tree-modes button').nth(0).click();
        await tree().locator('.konzilo-tree-crumbs button').first().click();
        await selectedRow().waitFor({ state: 'detached' });
      };
      const write = (body) => rewrite(() => body);
      // One part of the body written anew, and the rest left as the form holds it.
      const change = (from, to) => rewrite((body) => {
        assert.ok(body.includes(from), `the form holds ${JSON.stringify(from.slice(0, 60))}: ${JSON.stringify(body.slice(0, 200))}`);
        return body.replace(from, to);
      });
      // Whether the page in the frame is the one `stays()` was called in, not drawn again since.
      const STAYS = 'konziloSuiteStays';
      const stays = () => frameOf(page).locator('html').evaluate((_, name) => {
        window[name] = true;
      }, STAYS);
      const stayed = () => frameOf(page).locator('html').evaluate((_, name) => window[name] === true, STAYS);
      const onPage = (words) => frameOf(page).getByText(words, { exact: true });
      const selectedRow = () => tree().locator('li[data-selected="true"]');

      test('draws a draft with a refused component, marked where it stands with its count, blurred as it last looked or a stand-in where it never went through, while a change beside it shows, and says nothing above the page', async () => {
        await openNew(page, 'canvases', '.konzilo-tree-host');
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
        await write(TAKEN);
        await onPage('Second words.').waitFor({ timeout: 240_000 });
        assert.deepEqual(await marksOn(frameOf(page)), []);

        // A refusal written into the first section, and nothing else: the section is drawn as it
        // last went through, so the page shows what it showed and is not drawn again, and has
        // the mark all the same.
        await stays();
        await change(FIRST, FIRST_REFUSED);
        await marked(frameOf(page), [mark('0', '1 problem', true)]);
        assert.equal(await onPage('First words.').count(), 1);
        assert.equal(await stayed(), true, 'the page was not drawn again');

        // A change in the second section is drawn, and a third, refused from the start, is a
        // stand-in.
        await change(SECOND, [SECOND_CHANGED, THIRD_REFUSED].join('\n\n'));
        await onPage('Second words, changed.').waitFor({ timeout: ON_THE_PAGE });
        await marked(frameOf(page), [mark('0', '1 problem', true), mark('2', '1 problem', false)]);
        // The first section as it last went through, and nothing of the third, which never did.
        assert.equal(await onPage('First words.').count(), 1);
        assert.equal(await frameOf(page).locator('[data-konzilo-block="0"]').getAttribute('data-surface'), 'raised');
        assert.equal(await onPage('Third words.').count(), 0);
        assert.ok(await frameOf(page).locator('[data-konzilo-block="2"]').evaluate((standIn) => standIn.getBoundingClientRect().height) >= 192, 'the stand-in has its height');
        // The design's own selectors find what they find on the public site: nothing stands
        // between the page's main and the sections, and the body's children are the page's own,
        // the marks' layer beside the body.
        assert.equal(await frameOf(page).locator('main > section.site-section').count(), 2);
        assert.deepEqual(await frameOf(page).locator('html').evaluate(() => [
          [...document.body.children].filter((child) => child.localName === 'konzilo-preview-marks' || (child.localName === 'script' && child.textContent.includes('konzilo-preview-marks'))).length,
          document.querySelector('konzilo-preview-marks').parentElement === document.documentElement,
        ]), [0, true]);
        assert.equal(await paneOf(page).getByRole('alert').count(), 0, 'no note above the page');
      }, { timeout: 600_000 });

      // A draft that changes only within a marked block changes nothing the page shows, so the
      // page is not drawn again, and its marks are the answer's all the same.
      test('brings the marks up to each answer where nothing else on the page changes: a second refusal in a marked component, one put right, the mark gone with the last, and come again', async () => {
        const both = (label) => [mark('0', label, true), mark('2', '1 problem', false)];
        await stays();
        await change(FIRST_REFUSED, FIRST_REFUSED_TWICE);
        await marked(frameOf(page), both('2 problems'));
        await change(FIRST_REFUSED_TWICE, FIRST_REFUSED);
        await marked(frameOf(page), both('1 problem'));
        // Put right as it last went through, the section is drawn as written, which is what the
        // page shows already.
        await change(FIRST_REFUSED, FIRST);
        await marked(frameOf(page), [mark('2', '1 problem', false)]);
        await change(FIRST, FIRST_REFUSED);
        await marked(frameOf(page), both('1 problem'));
        assert.equal(await stayed(), true, 'the page was not drawn again');
        assert.equal(await paneOf(page).getByRole('alert').count(), 0);
      }, { timeout: 300_000 });

      // The redraw keeps its view transition and its scroll with marked blocks on the page
      // (ADR 0067).
      test('draws the page again with its marks, with no empty frame, and keeps the scroll', async () => {
        const shown = frameOf(page).locator('html');
        await shown.evaluate(() => new Promise((resolve) => {
          if (document.readyState === 'complete') resolve();
          else window.addEventListener('load', resolve, { once: true });
        }));
        // A paragraph of the second section, selected in the tree, which brings it into sight on
        // the page; the page is scrolled from there, and the paragraph written on in its form.
        const second = tree().locator('.konzilo-tree-tree > li').nth(1);
        await second.locator('.konzilo-tree-name').first().click();
        await second.locator('.konzilo-tree-kids .konzilo-tree-name').first().click();
        const words = selectedRow().locator('.konzilo-tree-body .ProseMirror');
        await words.waitFor();
        await page.waitForTimeout(500);
        await shown.evaluate(() => window.scrollTo(0, 300));
        const scrolled = await shown.evaluate(() => window.scrollY);
        assert.ok(scrolled > 0, 'the page could be scrolled');
        const frames = await framesWhile(page, paneOf(page).locator('iframe'), async () => {
          await words.click();
          await page.keyboard.press('End');
          await page.keyboard.type(' And on.', { delay: 30 });
          await onPage('Second words, changed. And on.').waitFor({ timeout: ON_THE_PAGE });
          await page.waitForTimeout(800);
        });
        assert.ok(frames.length > 0, 'frames were caught');
        const blank = frames.filter(isBlank);
        if (await shown.evaluate(() => 'CSSViewTransitionRule' in window)) assert.deepEqual(blank, []);
        else assert.deepEqual(blank.filter(({ brightness }) => brightness < 250), []);
        assert.equal(await shown.evaluate(() => window.scrollY), scrolled);
        await marked(frameOf(page), [mark('0', '1 problem', true), mark('2', '1 problem', false)]);
      }, { timeout: 300_000 });

      test('a click on a marked component selects its block in the field, and its line is whole while that block or one within it is selected', async () => {
        const marks = frameOf(page).locator('konzilo-preview-marks .layer');
        await marks.first().click();
        await until(async () => assert.deepEqual([await selectedRow().getAttribute('data-name'), await tree().locator('.konzilo-tree-tree > li').first().getAttribute('data-selected')], ['section', 'true']));
        await marked(frameOf(page), [mark('0', '1 problem', true, 'solid'), mark('2', '1 problem', false)]);
        assert.equal(await page.evaluate(() => document.activeElement?.matches('iframe.preview') ?? false), true, 'the focus stays in the preview');
        // A block within it.
        await tree().locator('.konzilo-tree-tree > li').first().locator('.konzilo-tree-kids .konzilo-tree-name').first().click();
        await until(async () => assert.equal(await selectedRow().getAttribute('data-kind'), 'paragraph'));
        await marked(frameOf(page), [mark('0', '1 problem', true, 'solid'), mark('2', '1 problem', false)]);
        // Another block.
        await tree().locator('.konzilo-tree-tree > li').nth(1).locator('.konzilo-tree-name').first().click();
        await marked(frameOf(page), [mark('0', '1 problem', true), mark('2', '1 problem', false)]);
        // The other marked one, from the page.
        await marks.nth(1).click();
        await marked(frameOf(page), [mark('0', '1 problem', true), mark('2', '1 problem', false, 'solid')]);
        // And a block that is not marked again, which leaves both lines dashed.
        await tree().locator('.konzilo-tree-tree > li').nth(1).locator('.konzilo-tree-name').first().click();
        await marked(frameOf(page), [mark('0', '1 problem', true), mark('2', '1 problem', false)]);
      }, { timeout: 300_000 });

      test('a card refused within a refused section gives one mark, on the section, counting both', async () => {
        await change(FIRST_REFUSED, FIRST_NESTED);
        await marked(frameOf(page), [mark('0', '2 problems', true), mark('2', '1 problem', false)]);
        assert.equal(await paneOf(page).getByRole('alert').count(), 0);
      }, { timeout: 300_000 });

      test('a draft with a field\'s refusal too shows the note above the last good page', async () => {
        const field = page.getByRole('textbox', { name: 'Title', exact: true });
        await field.fill('');
        const note = paneOf(page).getByRole('alert');
        await note.waitFor({ timeout: ON_THE_PAGE });
        assert.match(await note.textContent(), /the page below is the last good one/);
        assert.match(await note.textContent(), /title/i);
        assert.equal(await onPage('Second words, changed. And on.').count(), 1, 'the last good page stands');
        await marked(frameOf(page), [mark('0', '2 problems', true), mark('2', '1 problem', false)]);
        await field.fill(title);
        await note.waitFor({ state: 'detached', timeout: ON_THE_PAGE });
        await marked(frameOf(page), [mark('0', '2 problems', true), mark('2', '1 problem', false)]);
      }, { timeout: 300_000 });

      test('a tab of the live preview marks the blocks too, and leads nowhere from them', async () => {
        const address = new URL(await paneOf(page).locator('iframe').getAttribute('src')).pathname;
        const tab = await session.context.newPage();
        try {
          await tab.goto(`${site.origin.preview}${address}`);
          await tab.getByText('Second words, changed. And on.', { exact: true }).waitFor({ timeout: ON_THE_PAGE });
          await marked(tab, [mark('0', '2 problems', true), mark('2', '1 problem', false)]);
          assert.equal(await tab.locator('konzilo-preview-marks .layer').first().evaluate((layer) => layer.localName), 'div');
          await tab.getByRole('region', { name: 'Live preview' }).waitFor();
        } finally {
          await tab.close();
        }
      }, { timeout: 300_000 });

      test('an article of the body field has its refused component marked the same way, and a note that says what to change', async () => {
        await openNew(page, 'articles');
        await page.getByRole('textbox', { name: 'Working name', exact: true }).fill(`An article in ${engine}`);
        await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill(`An article in ${engine}`);
        await page.getByRole('button', { name: 'Show Markdown' }).click();
        await page.locator('.konzilo-body-source').fill(['Opening words.', section('In the section.', '{surface="dark"}'), 'Closing words.'].join('\n\n'));
        await onPage('Closing words.').waitFor({ timeout: ON_THE_PAGE });
        await marked(frameOf(page), [mark('1', '1 problem', false)]);
        assert.equal(await onPage('In the section.').count(), 0);
        const note = paneOf(page).getByRole('alert');
        await note.waitFor({ timeout: ON_THE_PAGE });
        assert.match(await note.textContent(), /^The site cannot publish this yet\. What to change:/);
        assert.match(await note.textContent(), /surface/i);
        assert.doesNotMatch(await note.textContent(), /last good/);
        assert.deepEqual(session.seen.refused, []);
      }, { timeout: 300_000 });
    });
  }

  // The public site's build reads the source as it is saved, and refuses the post: nothing of it
  // is published, and nothing that stands in for a block reaches a release.
  test('the build of the same source refuses the post and publishes nothing of it', async () => {
    const token = site.state('instance-token');
    const headers = { authorization: `token ${token}`, 'content-type': 'application/json' };
    const file = 'canvases/a289d000000a.md';
    const source = `---\ntitle: "A canvas the site refuses"\nslug: "a-canvas-the-site-refuses"\nstatus: "published"\n---\n\n${REFUSED}\n`;
    const saved = await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/${file}?sudo=anna`, { method: 'POST', headers, body: JSON.stringify({ content: Buffer.from(source).toString('base64'), message: 'A save' }) });
    assert.equal(saved.status, 201);
    const post = await until(async () => {
      const answer = await fetch(`${site.origin.admin}/_konzilo/status`, { headers });
      const found = answer.status === 200 ? (await answer.json()).posts.find((one) => one.file === file) : null;
      assert.equal(found?.status, 'failed', JSON.stringify(found ?? null));
      return found;
    }, 300_000);
    assert.deepEqual(post.refusals.map(({ block }) => block?.path), ['1', '3']);
    const page = await fetch(`${site.origin.site}/landing/a-canvas-the-site-refuses/`);
    assert.equal(page.status, 404);
    assert.doesNotMatch(await page.text(), /Second words, changed\.|konzilo-preview-marks/);
  }, { timeout: 600_000 });
});
