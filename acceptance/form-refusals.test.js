// A page's refusals beside Save, in a site made from the site template in Compose, with the live
// preview, in each browser engine (ADR 0097): the count of the refusals of a form's body, which
// falls as each is put right and is gone at none; a press on it, which goes through each refused
// block in turn, in the structure field's tree and in the Crepe field's text and its Markdown; a
// draft, which saves whatever its page's refusals; and a published post, which is stopped at Save
// while its page has any, a refusal only the site's own check of its components gives among them,
// which the editor has from the live preview's answer, and with the preview off the early check's
// alone. The component and its check are this test's own.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { DRAFT_PATH } from '../src/cms/preview/paths.js';
import { ENGINES, openEditor, openNew, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const WITHIN = 30_000;
// How long the live preview's first page is waited for: its dev server starts when the first
// draft comes, and has three minutes to.
const STARTS_WITHIN = 240_000;
// What the site's own check says of a section that holds no heading, which the early check, the
// core's alone, knows nothing of.
const SITES_OWN = 'A section needs a heading of its own.';
const LOUD = 'the site cannot publish the setting ‘surface’ with the value ‘loud’; choose another';
const stopped = (n) => (n === 1
  ? 'The page has 1 problem, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problem right, or choose the status Draft to save it as a draft. What to change:'
  : `The page has ${n} problems, so the site cannot publish it, and nothing has been saved. Your text is still here. Put the problems right, or choose the status Draft to save it as a draft. What to change:`);

// A body with two sections, each with a setting the site does not take, and text between them.
const TWO_REFUSED = ['Before.', ':::section{surface="loud"}', '## The first', 'Text in the first.', ':::', 'Between.', ':::section{surface="odd"}', '## The second', ':::'].join('\n\n');
// One that only the site's own check refuses: its second section holds no heading.
const SITE_REFUSED = ['Before.', ':::section{surface="raised"}', '## The first', ':::', ':::section', 'No heading here.', ':::'].join('\n\n');

describe('a page\'s refusals beside Save', () => {
  let site;
  let token;

  const api = async (path) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { headers: { authorization: `token ${token}` } });
    assert.equal(answer.status, 200, path);
    return answer.json();
  };
  const repository = () => `/repos/${site.name}/source`;
  const textOf = async (path) => Buffer.from((await api(`${repository()}/contents/${path}`)).content, 'base64').toString();
  // The source file of the post with this title, once the source has one, and its text.
  const fileNamed = async (page, collection, title) => {
    for (let tries = 0; tries < 60; tries += 1) {
      for (const file of await api(`${repository()}/contents/${collection}`)) {
        const text = await textOf(file.path);
        if (text.includes(`title: ${title}`) || text.includes(`title: "${title}"`)) return { path: file.path, text };
      }
      await page.waitForTimeout(500);
    }
    return null;
  };
  const lastCommit = async (path) => (await api(`${repository()}/commits?path=${path}&limit=1`))[0].sha;
  // The file once it holds what `holds` looks for, or as it stood when the time was up.
  const fileOnce = async (page, path, holds) => {
    for (let tries = 0; ; tries += 1) {
      const text = await textOf(path);
      if (holds(text) || tries === 60) return text;
      await page.waitForTimeout(500);
    }
  };

  before(async () => {
    site = await makeSite({ name: `accept-form-refusals-${process.pid}` });
    // A component of the site's own, a section whose surface is one of two, which a canvas, edited
    // in the structure field, and an article, in the Crepe field, both take, with the site's own
    // check of what a section holds.
    const description = join(site.directory, 'site-description.json');
    const read = JSON.parse(readFileSync(description, 'utf8'));
    writeFileSync(description, `${JSON.stringify({
      ...read,
      components: { section: { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } } },
      componentChecks: 'component-checks.js',
      types: {
        ...read.types,
        article: { ...read.types.article, elements: [...read.types.article.elements, 'section'] },
        canvas: { ...read.types.canvas, editor: 'structure', elements: [...read.types.canvas.elements, 'section'] },
      },
    }, null, 2)}\n`);
    writeFileSync(join(site.directory, 'component-checks.js'), `export function componentProblems(name, attributes, blocks) {\n  return name === 'section' && !blocks.some((block) => block.type === 'heading') ? [${JSON.stringify(SITES_OWN)}] : [];\n}\n`);
    mkdirSync(join(site.directory, 'src/components'), { recursive: true });
    writeFileSync(join(site.directory, 'src/components/Section.astro'), '<section class="site-section" data-surface={Astro.props.surface} data-konzilo-block={Astro.props["data-konzilo-block"]}><slot /></section>\n');
    const config = join(site.directory, 'astro.config.mjs');
    const directives = "directives: { form: './src/components/Form.astro' },";
    const written = readFileSync(config, 'utf8');
    assert.ok(written.includes(directives), 'the site template names its directives as this test reads them');
    writeFileSync(config, written.replace(directives, "directives: { form: './src/components/Form.astro', section: './src/components/Section.astro' },"));
    site.up('--build');
    token = site.state('instance-token');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  for (const engine of Object.keys(ENGINES)) {
    test(`are counted, led to in turn, saved in a draft and stopped in a published post, in ${engine}`, { timeout: 600_000 }, async () => {
      const session = await openEditor(engine, site);
      const { page, seen } = session;
      // A form left with changes unsaved asks first, and the test leaves it.
      page.on('dialog', (dialog) => dialog.accept());
      // What the pane sent the live preview and what it was answered, which a count that does not
      // come is told with: where the preview answers for a body, the count is that of its last
      // answer, and the pane sends no draft while one waits for its answer.
      const drafts = { sent: 0, last: null, answer: null };
      const bodyIn = (asked) => {
        try {
          return JSON.parse(asked.postData()).fields?.body;
        } catch {
          return undefined;
        }
      };
      const isDraft = (asked) => asked.method() === 'POST' && new URL(asked.url()).pathname === DRAFT_PATH;
      page.on('request', (asked) => {
        if (!isDraft(asked)) return;
        drafts.sent += 1;
        drafts.last = { asked, at: Date.now(), outcome: 'not answered yet' };
      });
      page.on('requestfailed', (asked) => {
        if (asked === drafts.last?.asked) drafts.last.outcome = `failed, ${asked.failure()?.errorText}`;
      });
      page.on('response', async (answer) => {
        const asked = answer.request();
        if (!isDraft(asked)) return;
        if (asked === drafts.last?.asked) drafts.last.outcome = 'answered';
        const read = await answer.json().catch(() => null);
        drafts.answer = { at: Date.now(), status: answer.status(), body: bodyIn(asked), refusals: read?.refusals?.map(({ reason }) => reason) };
      });
      const ago = (at) => `${((Date.now() - at) / 1000).toFixed(1)} s ago`;
      const draftsTold = () => [
        drafts.last === null ? 'The pane has sent the preview no draft.' : `The pane has sent the preview ${drafts.sent} drafts, the last ${ago(drafts.last.at)}, ${drafts.last.outcome}, with the body ${JSON.stringify(bodyIn(drafts.last.asked))}.`,
        drafts.answer === null ? 'The preview has answered none.' : `The preview last answered ${ago(drafts.answer.at)}, with ${drafts.answer.status} and the refusals ${JSON.stringify(drafts.answer.refusals)}, to the body ${JSON.stringify(drafts.answer.body)}.`,
      ].join(' ');
      const count = page.locator('.konzilo-refusals-button');
      // A wait for the count: one in vain says what the count stood at and what became of the
      // drafts.
      const forCount = async (wait) => {
        try {
          await wait;
        } catch (error) {
          const stands = await count.innerText({ timeout: 1000 }).catch(() => null);
          throw new Error(`${error.message}\nThe count stands at ${JSON.stringify(stands)}. ${draftsTold()}`, { cause: error });
        }
      };
      const counts = (words) => forCount(count.filter({ hasText: words }).waitFor({ timeout: WITHIN }));
      const noCount = () => forCount(count.waitFor({ state: 'hidden', timeout: WITHIN }));
      const save = () => page.getByRole('button', { name: 'Save', exact: true }).click();
      const saved = () => page.waitForFunction(() => /\/entries\//.test(window.location.hash), null, { timeout: WITHIN });
      const dialog = page.getByRole('alertdialog');
      // A form drawn anew, once it is whole. Its field Published with is drawn a moment after the
      // rest, when the publish status and the publishing sets have been read, and moves everything
      // below it down, the body's field too: a button pressed there just then is let go beside,
      // and its press is lost.
      const whole = () => page.locator('[data-key-path="group-status.publishedWith"] > :not(.konzilo-group-label)').first().waitFor({ timeout: WITHIN });
      const opened = async (collection, ready) => {
        await openNew(page, collection, ready);
        await whole();
      };
      // The editor's choice of where the preview stands, from its menu, which draws the form anew:
      // the fields that stand are marked first, and the new form is there once none of them is.
      const viewIn = async (words) => {
        await page.getByRole('button', { name: 'Show Editor Options' }).click();
        await page.locator('section.field').evaluateAll((fields) => {
          for (const field of fields) field.dataset.left = '';
        });
        await page.getByRole('menuitemradio', { name: words }).click();
        await page.locator('section.field[data-left]').first().waitFor({ state: 'detached', timeout: WITHIN });
        await whole();
      };
      // A published Save that is stopped: what the dialog says, and that nothing was committed.
      const isStopped = async (path, n, line) => {
        const before = await lastCommit(path);
        await save();
        await dialog.getByText(stopped(n)).waitFor({ timeout: WITHIN });
        await dialog.getByText(line).first().waitFor();
        assert.equal(await dialog.getByText('Please try again later').count(), 0);
        await dialog.getByRole('button', { name: 'OK' }).click();
        assert.equal(await lastCommit(path), before, 'nothing is committed');
      };

      try {
        await signIn(session, site);
        await page.getByText('Articles').first().waitFor({ timeout: 60_000 });

        // A page of the structure field.
        const title = `Problems in ${engine}`;
        const tree = page.locator('.konzilo-tree');
        const source = tree.locator('.konzilo-tree-source');
        const inMarkdown = async (text) => {
          await tree.getByRole('button', { name: 'Markdown', exact: true }).click();
          await source.fill(text);
        };
        const inStructure = () => tree.getByRole('button', { name: 'Structure', exact: true }).click();
        // Which of the body's blocks is selected in the tree, by its place, and its name.
        const selected = () => tree.locator('.konzilo-tree-tree > li').evaluateAll((rows) => {
          const at = rows.findIndex((row) => row.querySelector('li[data-selected="true"]') !== null || row.dataset.selected === 'true');
          return at === -1 ? null : [at, rows[at].dataset.name ?? rows[at].dataset.kind];
        });
        await opened('canvases', '.konzilo-tree');
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
        // The live preview, once it has started: its pane then waits no more for its first page.
        // Until the preview's first answer the count is the early check's, and the pane sends no
        // newer draft, so a refusal only the site's own check gives is not counted before the dev
        // server has started, however long that takes.
        await page.frameLocator('iframe.preview').locator('[aria-busy="false"]').first().waitFor({ timeout: STARTS_WITHIN });
        await inMarkdown(TWO_REFUSED);
        await counts('2 problems on the page');
        assert.equal(await count.getAttribute('title'), 'Show the next problem');

        // A press in the Markdown puts the caret at the line of the next refusal's block.
        await count.click();
        assert.equal(await source.evaluate((area) => area.value.slice(area.selectionStart).split('\n')[0]), ':::section{surface="loud"}');
        assert.equal(await source.evaluate((area) => document.activeElement === area), true, 'the focus is in the text');
        await count.click();
        assert.equal(await source.evaluate((area) => area.value.slice(area.selectionStart).split('\n')[0]), ':::section{surface="odd"}');

        // And in the tree it selects the block, each in turn, the first after the last.
        await inStructure();
        await count.click();
        assert.deepEqual(await selected(), [1, 'section']);
        await count.click();
        assert.deepEqual(await selected(), [3, 'section']);
        await count.click();
        assert.deepEqual(await selected(), [1, 'section']);

        // A draft saves, and the source holds the refused component.
        await save();
        await saved();
        const canvas = await fileNamed(page, 'canvases', title);
        assert.ok(canvas, 'the draft is saved');
        assert.match(canvas.text, /^:::section\{surface="loud"\}$/m);
        assert.doesNotMatch(canvas.text, /^status: "?(?:published|scheduled)/m);

        // Published, it is stopped, with how many refusals and how to go on.
        await page.getByRole('radio', { name: 'Published' }).click();
        await counts('2 problems on the page');
        await isStopped(canvas.path, 2, `Block 2: ${LOUD}`);
        assert.equal(await page.getByRole('radio', { name: 'Published' }).isChecked(), true, 'the form keeps what was chosen');
        assert.equal(await tree.locator('.konzilo-tree-tree > li[data-name="section"]').count(), 2, 'and what was written');

        // Each refusal put right takes one from the count, which is gone at none. The turn goes on
        // from where it was, and leads to the one that is left.
        await count.click();
        assert.deepEqual(await selected(), [3, 'section']);
        const surface = () => tree.locator('li[data-selected="true"] > .konzilo-tree-form select').first();
        await surface().selectOption('raised');
        await counts('1 problem on the page');
        await count.click();
        assert.deepEqual(await selected(), [1, 'section']);
        await surface().selectOption('raised');
        await noCount();

        // What only the site's own check refuses is counted, from the live preview's answer, and
        // stops a published Save.
        await inMarkdown(SITE_REFUSED);
        await counts('1 problem on the page');
        await isStopped(canvas.path, 1, `Block 3: ${SITES_OWN}`);

        // With the preview off, the early check's refusals alone count, and stop a published Save.
        await viewIn('Preview: off');
        try {
          await noCount();
          // The form is drawn anew without its preview, its field as it opens.
          await inMarkdown(TWO_REFUSED.replace('surface="odd"', 'surface="raised"'));
          await counts('1 problem on the page');
          await isStopped(canvas.path, 1, `Block 2: ${LOUD}`);
          // Put right, the published page saves.
          await source.fill(TWO_REFUSED.replace('surface="odd"', 'surface="raised"').replace('surface="loud"', 'surface="page"'));
          await noCount();
          await save();
          const now = await fileOnce(page, canvas.path, (text) => /^status: "?published/m.test(text));
          assert.match(now, /^status: "?published/m);
          assert.match(now, /^:::section\{surface="raised"\}$/m);
        } finally {
          await viewIn('Preview: beside');
        }

        // An article, of the Crepe field, behaves the same.
        const headline = `Problems in an article in ${engine}`;
        await opened('articles');
        await page.getByRole('textbox', { name: 'Working name', exact: true }).fill(headline);
        await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill(headline);
        const field = page.locator('.konzilo-body').first();
        const text = field.locator('.konzilo-body-source');
        await field.getByRole('button', { name: 'Show Markdown' }).click();
        await text.fill(TWO_REFUSED);
        await counts('2 problems on the page');
        await count.click();
        assert.equal(await text.evaluate((area) => area.value.slice(area.selectionStart).split('\n')[0]), ':::section{surface="loud"}');
        // In the editor, the caret is put in each refused block in turn.
        await field.getByRole('button', { name: 'Show the editor' }).click();
        const sections = field.locator('.konzilo-body-visual .ProseMirror .konzilo-component[data-component="section"]');
        await sections.nth(1).waitFor({ timeout: WITHIN });
        const caretIn = () => sections.evaluateAll((all) => {
          const { anchorNode } = document.getSelection();
          return all.findIndex((one) => one.contains(anchorNode));
        });
        await counts('2 problems on the page');
        await count.click();
        const first = await caretIn();
        await count.click();
        const second = await caretIn();
        await count.click();
        assert.deepEqual([first, second, await caretIn()], [1, 0, 1], 'each section in turn, after the last the first');
        assert.equal(await field.locator('.ProseMirror').evaluate((editor) => editor.contains(document.activeElement) || editor === document.activeElement), true, 'the focus is in the text');

        await save();
        await saved();
        const article = await fileNamed(page, 'articles', headline);
        assert.ok(article, 'the draft is saved');
        assert.match(article.text, /^:::section\{surface="loud"\}$/m);
        await page.getByRole('radio', { name: 'Published' }).click();
        await isStopped(article.path, 2, `Block 2: ${LOUD}`);

        assert.deepEqual(seen.outside, []);
        assert.deepEqual(seen.refused, []);
      } finally {
        await session.browser.close();
      }
    });
  }
});
