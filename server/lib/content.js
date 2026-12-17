// The content the server test measures ADR 0005's budgets against: a site's demo content, the site
// repository's own where it has any, else the core's, as source files, as a local copy's seed starts
// with it (src/demo-source.js); and, at a release, beside it as many articles of the test's own as
// the budgets are set for, each with an image of its own, all made here by code: fiction made of the
// demo content's own words, by its authors and in its categories and topics, each image a picture
// of a low sun over hills, 1280 by 800 pixels, the site template's display width, as a WebP of a
// few kilobytes, named as the editor names an upload. The same articles at every run.

import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import sharp from 'sharp';

import { demoContentOf } from '../../src/demo-content.js';
import { demoSource } from '../../src/demo-source.js';
import { readSiteDescriptionWithoutTakenComponents } from '../../src/site-description.js';

const ADJECTIVES = ['careful', 'golden', 'quiet', 'patient', 'early', 'bright', 'northern', 'gentle', 'hidden', 'distant', 'open', 'small'];
const NOUNS = { river: 'rivers', orchard: 'orchards', garden: 'gardens', lantern: 'lanterns', harbour: 'harbours', workshop: 'workshops', library: 'libraries', bridge: 'bridges', island: 'islands', kitchen: 'kitchens', meadow: 'meadows' };
const VERBS = ['gathers', 'shapes', 'keeps', 'follows', 'changes', 'lights', 'mends', 'opens'];
const WIDTH = 1280;
const HEIGHT = 800;

const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
// A number from `seed` and `at`, the same at every run.
const pick = (list, seed, at = 0) => list[Number.parseInt(createHash('sha256').update(`${seed}/${at}`).digest('hex').slice(0, 8), 16) % list.length];
const sentence = (seed, at) => `The ${pick(ADJECTIVES, seed, at)} ${pick(Object.keys(NOUNS), seed, at + 1)} ${pick(VERBS, seed, at + 2)} the ${pick(ADJECTIVES, seed, at + 3)} ${pick(Object.keys(NOUNS), seed, at + 4)}.`;
const names = (folder) => readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length)).sort();

// The picture of the `n`th article: a sky in its own colours, a sun and two hills, as a WebP.
function picture(n) {
  const hue = (n * 47) % 360;
  const sun = { x: 200 + ((n * 131) % 880), y: 160 + ((n * 37) % 240) };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},70%,86%)"/></linearGradient></defs>
<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>
<circle cx="${sun.x}" cy="${sun.y}" r="${60 + (n % 5) * 12}" fill="hsl(${(hue + 180) % 360},80%,75%)"/>
<path d="M0 ${560 + (n % 7) * 10} Q ${320 + (n % 9) * 40} ${420 + (n % 4) * 30} 1280 ${600 - (n % 6) * 15} V 800 H 0 Z" fill="hsl(${(hue + 90) % 360},35%,38%)"/>
<path d="M0 ${680 - (n % 5) * 12} Q ${900 - (n % 8) * 50} ${560 + (n % 3) * 25} 1280 ${700} V 800 H 0 Z" fill="hsl(${(hue + 120) % 360},40%,28%)"/>
</svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 75 }).toBuffer();
}

// The titles of `count` articles none of which has a slug among `taken`: a title, its slug and its
// subject, each the same at every run.
function titles(count, taken) {
  const made = [];
  for (const adjective of ADJECTIVES) {
    for (const [noun, plural] of Object.entries(NOUNS)) {
      for (const other of Object.keys(NOUNS)) {
        if (made.length === count) return made;
        const title = `${capital(adjective)} ${plural} and the ${other}`;
        const slug = title.toLowerCase().replaceAll(' ', '-');
        if (!taken.has(slug)) made.push({ title, slug, adjective, noun });
      }
    }
  }
  if (made.length < count) throw new Error(`no more than ${made.length} titles of their own beside the demo content`);
  return made;
}

// Writes into the folder `into` the source files of the demo content of the site repository `site`,
// a folder, and `articles` articles of the test's own beside it, as they would be pushed to the
// site's source repository: { articles }, each source file of an article, { path, title, address },
// the test's own among them.
export async function budgetContent({ site, articles, into }) {
  const published = mkdtempSync(join(tmpdir(), 'konzilo-budget-published-'));
  try {
    cpSync(demoContentOf(site), published, { recursive: true });
    const authors = names(join(published, 'authors'));
    const categories = names(join(published, 'categories'));
    const topics = names(join(published, 'topics'));
    const taken = new Set(readdirSync(join(published, 'articles')).map((name) => name.replace(/\.md$/, '')));
    const made = titles(articles, taken);
    for (let at = 0; at < made.length; at += 1) {
      const { title, slug, adjective, noun } = made[at];
      const image = await picture(at);
      const media = `${slug}-${createHash('sha256').update(image).digest('hex').slice(0, 10)}.webp`;
      writeFileSync(join(published, 'media', media), image);
      const day = new Date(Date.UTC(2023, 0, 1 + at, 8)).toISOString().replace('.000Z', 'Z');
      const fields = [
        `title: ${JSON.stringify(title)}`,
        `date: ${day}`,
        `modified: ${day}`,
        `image: ${JSON.stringify({ src: `../media/${media}`, alt: `A ${adjective} ${noun} under a low sun, with hills below` })}`,
        `headline: ${JSON.stringify(title)}`,
        `standfirst: ${JSON.stringify(sentence(slug, 0))}`,
        `authors: ${JSON.stringify([pick(authors, slug, 1)])}`,
        `category: ${JSON.stringify([pick(categories, slug, 2)])}`,
        `topics: ${JSON.stringify([...new Set([pick(topics, slug, 3), pick(topics, slug, 4)])].sort())}`,
      ];
      const body = Array.from({ length: 5 }, (unused, paragraph) => Array.from({ length: 3 }, (alsoUnused, line) => sentence(slug, 10 + paragraph * 20 + line * 5)).join(' '));
      writeFileSync(join(published, 'articles', `${slug}.md`), `---\n${fields.join('\n')}\n---\n\n${body.join('\n\n')}\n`);
    }
    const description = readSiteDescriptionWithoutTakenComponents(join(site, 'site-description.json'));
    const files = demoSource(description, published);
    for (const { path, content } of files) {
      mkdirSync(dirname(join(into, path)), { recursive: true });
      writeFileSync(join(into, path), content);
    }
    const address = description.types.article?.address ?? '/{slug}/';
    return {
      articles: files.filter(({ path }) => path.startsWith(`${description.types.article?.collection ?? 'articles'}/`) && path.endsWith('.md')).map(({ path, content }) => ({
        path,
        title: JSON.parse(/^title: (.+)$/m.exec(content)[1]),
        address: address.replace('{slug}', /^slug: "?([^"\n]+)"?$/m.exec(content)[1]),
      })),
    };
  } finally {
    rmSync(published, { recursive: true, force: true });
  }
}
