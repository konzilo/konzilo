// What is checked in each installed browser (scripts/browsers.js, ADR 0014), as an editor goes
// through it: sign-in from the public site's admin path through Forgejo, with both factors; a draft
// changed and saved, which reaches the source repository as the person's own and stays off the
// site; and the draft published, which a visitor meets within a minute, in the same browser.
//
// Each browser has a draft of its own, made for it as Forgejo sees a save, so that the check stands
// on no post of the site's, whichever the site holds.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { sourcePost } from '../../tests/lib/intake.js';
import { signIn } from '../lib/editor.js';
import { saveSeen } from '../lib/saved.js';
import { until, waits } from '../lib/waits.js';

const PERSON = 'anna';

// The source repository of `site`, a site as makeSite() gives one, as its operator reaches it.
export function sourceOf(site) {
  const token = site.state('instance-token');
  const repository = `${site.origin.git}/api/v1/repos/${site.name}/source`;
  const ask = async (path, init = {}) => {
    const answer = await fetch(`${repository}${path}`, { ...init, headers: { authorization: `token ${token}`, 'content-type': 'application/json' } });
    assert.ok(answer.ok, `${init.method ?? 'GET'} ${path}: ${answer.status}`);
    return answer.json();
  };
  return {
    // A draft for `browser`, by its name: { file, id, slug }.
    async draft(browser) {
      const [{ name }] = await ask('/contents/categories');
      const id = randomBytes(6).toString('hex');
      const slug = `written-in-${browser}-${id}`;
      const title = `A draft for ${browser}`;
      const file = `articles/${id}.md`;
      const text = sourcePost({ title, slug, status: 'draft', headline: title, category: name.replace(/\.json$/, '') }, 'Plain words.');
      await ask(`/contents/${file}?sudo=${PERSON}`, { method: 'POST', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), message: 'A draft' }) });
      return { file, id, slug };
    },
    // What the file holds, and who saved it last.
    async held(file) {
      const { content } = await ask(`/contents/${file}`);
      const [commit] = await ask(`/commits?path=${file}&limit=1`);
      return { text: Buffer.from(content, 'base64').toString(), by: commit.author?.login ?? commit.commit.author.name };
    },
  };
}

// Goes through it all in `session`, a browser at the public site's admin path of `site`, as
// openEditor() gives one, with `post`, a draft `source`, as sourceOf() gives it, made for it.
// `signsIn`: how it signs in, through Forgejo's form where nothing else is given.
export async function checkIn(session, { site, source, post, signsIn = signIn }) {
  const { page, seen } = session;
  const title = `Published in this browser, ${post.id}`;
  const address = `${site.origin.site}/${post.slug}/`;

  await signsIn(session, site);
  await page.getByText('Articles').first().waitFor({ timeout: 60_000 });

  // "Entry saved." on screen is no proof, so the repository is asked too.
  const saved = async (holds, what) => {
    await saveSeen(page, { timeout: 60_000 });
    const { by } = await until(`the source file to hold ${what}`, async () => {
      const held = await source.held(post.file);
      return holds.every((one) => one.test(held.text)) && held;
    });
    assert.equal(by, PERSON, `${what}, saved as the person signed in`);
  };

  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/collections/articles/entries/${post.id}`);
  // The form is read-only until the service has answered for its lock, and a key pressed before that
  // changes nothing (ADR 0073). No person types so soon after a form opens, but a driven browser does
  // on the line to a server, whose answer takes longer than a copy's on this computer.
  await until('the form to take what is typed, its lock answered for', () => page.evaluate(() => {
    const field = document.querySelector('[data-mode="edit"] input[aria-label="Main headline"]');
    return field !== null && field.getAttribute('aria-readonly') !== 'true';
  }));
  // Key by key, as a person types: Playwright's fill() in an installed Firefox sets a field's value by
  // a script, which React, whose field this is, takes for no change.
  const headline = page.getByRole('textbox', { name: 'Main headline' });
  await headline.fill('');
  await headline.pressSequentially(title, { delay: 30 });
  const words = new RegExp(`^headline: "?${title}"?$`, 'm');
  await saved([words, /^status: "?draft"?$/m], 'the new headline, a draft still');
  assert.equal((await fetch(address)).status, 404, 'a draft is not on the site');

  await page.getByRole('radio', { name: 'Published', exact: true }).click();
  await saved([words, /^status: "?published"?$/m], 'the status Published');
  const from = Date.now();
  await until(`a visitor to meet the post at ${address}`, async () => {
    const answer = await fetch(address);
    return (await answer.text()).includes(title) && answer.ok;
  }, { within: 60_000, every: 250 });
  // A minute on a live copy too, where every wait is longer, since that is what is promised.
  assert.ok(Date.now() - from <= 60_000, `a visitor met it after ${((Date.now() - from) / 1000).toFixed(0)} s, more than the minute a publish may take`);
  await page.goto(address);
  await page.getByRole('heading', { name: title }).first().waitFor({ timeout: waits(30_000) });

  // What the browser reported, where what drives it tells.
  if (seen) assert.deepEqual({ outside: seen.outside, refused: seen.refused, errors: seen.errors }, { outside: [], refused: [], errors: [] }, 'nothing asked outside the site, refused or logged as an error');
}
