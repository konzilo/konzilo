// Demo content that holds coming versions of its posts, in Compose (ADR 0025, ADR 0098). A site
// starts first with demo content of its own that holds a coming version of a post it does not
// hold: the seed stops, and the start fails, with a line that names both. The site's own demo
// content is then taken away, and the next start seeds the copy from the core's, which holds two
// coming versions, a draft and a scheduled one: each is a source file beside the pages, naming its
// post by the post's ID, and the public site shows each post as published. No browser is opened:
// everything is read from the source repository and the public site.

import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { writeOwnDemoContent } from '../tests/lib/demo-content.js';
import { makeSite, runUnder } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

describe('demo content with coming versions, in Compose', () => {
  let site;
  let token;
  // What the first start said, whose demo content held a coming version of no post.
  let stopped;

  const api = async (path) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { headers: { authorization: `token ${token}` } });
    assert.equal(answer.status, 200, path);
    return answer.json();
  };
  const folder = (name) => api(`/repos/${site.name}/source/contents/${name}`);
  const text = async (path) => Buffer.from((await api(`/repos/${site.name}/source/contents/${path}`)).content, 'base64').toString();
  // The source file in `name` whose title is `title`: { id, text }.
  const titled = async (name, title) => {
    for (const { path } of await folder(name)) {
      const held = await text(path);
      if (held.includes(`title: "${title}"`)) return { id: /([0-9a-f]{12})\.md$/.exec(path)[1], text: held };
    }
    return assert.fail(`no file of ${name}/ is titled ${title}`);
  };

  before(async () => {
    site = await makeSite({ name: `accept-coming-${process.pid}` });
    const own = join(site.directory, 'demo-content');
    await writeOwnDemoContent(own);
    mkdirSync(join(own, 'pages-coming'));
    writeFileSync(join(own, 'pages-coming/the-winter-rota.md'), '---\ntitle: "The winter rota"\nstatus: draft\nversionOf: pages/no-such-page.md\n---\n\nWho lights which lamp in winter.\n');
    try {
      site.up('--build');
      stopped = { started: true, said: '' };
    } catch {
      stopped = { started: false, said: site.compose('logs', '--no-log-prefix', 'seed') };
    }
    // Put right, here by taking the site's own demo content away, the next start seeds the copy.
    rmSync(own, { recursive: true });
    site.up();
    token = site.state('instance-token');
  }, { timeout: 900_000 });

  after(() => site?.remove());

  test('stops the seed at a coming version of a post the demo content does not hold, and the start fails, with a line that names both', () => {
    assert.equal(stopped.started, false, 'the start fails');
    assert.match(stopped.said, /^seed: the demo content cannot be seeded: pages-coming\/the-winter-rota\.md: versionOf names "pages\/no-such-page\.md", which is no post of the demo content$/m);
    assert.doesNotMatch(stopped.said, /^seed: done$/m);
  });

  test('seeds the copy at the next start, once that is put right, with nothing of what stopped it', async () => {
    assert.match(site.compose('logs', '--no-log-prefix', 'seed'), /^seed: done$/m);
    for (const { path } of await folder('pages-coming')) assert.doesNotMatch(await text(path), /The winter rota/);
  });

  test('holds the core\'s two coming versions beside the pages, each under an ID of its own, naming its post by the post\'s ID', async () => {
    const versions = await folder('pages-coming');
    assert.equal(versions.length, 2);
    for (const { name } of versions) assert.match(name, /^[0-9a-f]{12}\.md$/);
    const pages = (await folder('pages')).map(({ name }) => name);
    for (const { name } of versions) assert.equal(pages.includes(name), false, 'no page\'s ID');
    const draft = await titled('pages-coming', 'Patient harbours and the lantern');
    assert.match(draft.text, /^status: "draft"$/m);
    assert.match(draft.text, new RegExp(`^versionOf: "${(await titled('pages', 'Patient harbours and the lantern')).id}"$`, 'm'));
    assert.match(draft.text, /^Still to be written/m);
    const scheduled = await titled('pages-coming', 'Early lanterns and the library');
    assert.match(scheduled.text, /^status: "scheduled"$/m);
    assert.match(scheduled.text, new RegExp(`^versionOf: "${(await titled('pages', 'Early lanterns and the library')).id}"$`, 'm'));
    assert.match(scheduled.text, /on Saturdays from ten to two/);
    assert.notEqual(draft.id, scheduled.id);
  });

  test('holds the scheduled one\'s moment, which its form reads, at a whole minute thirty days after the seeding, to within an hour', async () => {
    const { text: held } = await titled('pages-coming', 'Early lanterns and the library');
    const written = /^moment: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z)$/m.exec(held)?.[1];
    assert.ok(written, held);
    const moment = new Date(written).getTime();
    // The seed notes when it was done, after it had written the demo content it read in.
    const seeded = new Date(site.state('seeded')).getTime();
    const DAY = 86_400_000;
    const HOUR = 3_600_000;
    assert.ok(moment <= seeded + 30 * DAY && moment > seeded + 30 * DAY - HOUR, `${written}, seeded ${new Date(seeded).toISOString()}`);
    // The post keeps its date when the version goes out.
    assert.match(held, /^date: 2025-12-15T08:00:00Z$/m);
    assert.doesNotMatch(held, /^dateByMoment:/m);
  });

  test('shows each post as published on the public site, and nothing of its coming version', async () => {
    const library = await fetch(`${site.origin.site}/pages/early-lanterns-and-the-library/`);
    assert.equal(library.status, 200);
    const hours = await library.text();
    assert.match(hours, /open on weekdays from ten to four/);
    assert.doesNotMatch(hours, /on Saturdays/);
    const harbours = await fetch(`${site.origin.site}/pages/patient-harbours-and-the-lantern/`);
    assert.equal(harbours.status, 200);
    const page = await harbours.text();
    assert.match(page, /The bright meadow follows the northern harbour/);
    assert.doesNotMatch(page, /Still to be written/);
  });
});
