// The content the server test measures ADR 0005's budgets against: a site's demo content, the site
// repository's own where it has any, else the core's, as source files, as a local copy's seed starts
// with it (src/demo-source.js); and, at a release, beside it as many articles of the test's own as
// the budgets are set for, each with a photograph of its own, all made here by code: fiction made of
// the demo content's own words, by its authors and in its categories and topics, each photograph of
// hills and a meadow under a sky, 1600 by 1067 pixels, with detail at every scale, as a landscape
// has, and a camera's noise, so that it compresses as a photograph does, as the lossy WebP at
// quality 90 the editor's browser makes of an upload by default, of 180 to 280 kB, named as the
// editor names an upload, its alternative text saying what it shows. The same articles at every run.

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
// A photograph's size, of three to two, as a camera's, and the quality the editor's browser
// converts an upload at by default, the site settings' `imageUpload.quality` (ADR 0022).
const WIDTH = 1600;
const HEIGHT = 1067;
const QUALITY = 90;

const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
// An item of `list`, chosen by `seed` and `at`, the same at every run.
const pick = (list, seed, at = 0) => list[Number.parseInt(createHash('sha256').update(`${seed}/${at}`).digest('hex').slice(0, 8), 16) % list.length];
const sentence = (seed, at) => `The ${pick(ADJECTIVES, seed, at)} ${pick(Object.keys(NOUNS), seed, at + 1)} ${pick(VERBS, seed, at + 2)} the ${pick(ADJECTIVES, seed, at + 3)} ${pick(Object.keys(NOUNS), seed, at + 4)}.`;
const names = (folder) => readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length)).sort();

// Numbers from 0 to 1, from `seed`, the same at every run: mulberry32.
function numbers(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Values about 0 along `length`, or over `length` by `height` row by row, by `next`: one at every
// `coarsest`th place, then at every place between at each halving of the distance, each the mean of
// its neighbours above it and a change of its own, `persistence` the size of the changes at a scale
// to those at the one above, so that there is detail at every scale, more the higher it is.
function detail(next, persistence, coarsest, length, height = 1) {
  let step = coarsest;
  let size = [Math.ceil(length / step) + 1, Math.ceil(height / step) + 1];
  let values = Float32Array.from({ length: size[0] * size[1] }, () => next() * 2 - 1);
  for (let amplitude = persistence; step > 1; amplitude *= persistence) {
    step /= 2;
    const finer = [Math.ceil(length / step) + 1, Math.ceil(height / step) + 1];
    const made = new Float32Array(finer[0] * finer[1]);
    for (let y = 0; y < finer[1]; y += 1) {
      const y0 = Math.min(y >> 1, size[1] - 1);
      const y1 = Math.min(y0 + (y & 1), size[1] - 1);
      for (let x = 0; x < finer[0]; x += 1) {
        const x0 = x >> 1;
        const x1 = Math.min(x0 + (x & 1), size[0] - 1);
        const mean = (values[y0 * size[0] + x0] + values[y0 * size[0] + x1] + values[y1 * size[0] + x0] + values[y1 * size[0] + x1]) / 4;
        made[y * finer[0] + x] = mean + amplitude * (next() * 2 - 1);
      }
    }
    values = made;
    size = finer;
  }
  const out = new Float32Array(length * height);
  for (let y = 0; y < height; y += 1) out.set(values.subarray(y * size[0], y * size[0] + length), y * length);
  return out;
}

// The skies and the grounds a photograph shows, each in the words its alternative text says it by,
// as sRGB: a sky's colour at its top, at the horizon and of its clouds, and how much of it they
// cover; a ground's colour of the far hills, the near hills and the meadow before them.
const SKIES = [
  { words: 'a blue sky with clouds', top: [52, 98, 170], horizon: [178, 206, 232], cloud: [246, 247, 250], cover: 0.15 },
  { words: 'an evening sky with clouds', top: [60, 62, 112], horizon: [238, 166, 104], cloud: [232, 190, 170], cover: 0.1 },
  { words: 'an overcast sky', top: [128, 136, 148], horizon: [204, 210, 216], cloud: [222, 224, 228], cover: 0.45 },
];
const GROUNDS = [
  { words: 'Green hills', far: [92, 118, 120], near: [72, 100, 44], meadow: [104, 138, 58] },
  { words: 'Brown autumn hills', far: [110, 108, 112], near: [112, 82, 44], meadow: [150, 118, 62] },
  { words: 'Dry hills', far: [120, 122, 118], near: [128, 116, 74], meadow: [170, 152, 96] },
];

const mix = (from, to, share) => from + (to - from) * share;
const byte = (value) => (value < 0 ? 0 : value > 255 ? 255 : Math.round(value));

// The photograph of the `n`th article, made by code: far hills, near hills and a meadow under a sky,
// each with detail at every scale, the sky's clouds too, and a camera's noise over all, as the
// pixels of a photograph: { words, pixels }, `words` what it shows, and `pixels` its sRGB values,
// three bytes each, row by row.
function photograph(n) {
  const next = numbers(n * 7919 + 17);
  const sky = SKIES[Math.floor(next() * SKIES.length)];
  const ground = GROUNDS[Math.floor(next() * GROUNDS.length)];
  const clouds = detail(next, 0.55, 64, WIDTH, HEIGHT);
  const grain = detail(next, 0.68, 64, WIDTH, HEIGHT);
  const horizon = HEIGHT * (0.42 + next() * 0.1);
  const [far, near, meadow] = [[horizon, 0.07], [HEIGHT * (0.58 + next() * 0.08), 0.07], [HEIGHT * (0.76 + next() * 0.06), 0.03]]
    .map(([at, rise]) => Array.from(detail(next, 0.45, 512, WIDTH), (value) => at + value * HEIGHT * rise));
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let x = 0; x < WIDTH; x += 1) {
    for (let y = 0; y < HEIGHT; y += 1) {
      const at = y * WIDTH + x;
      let colour;
      if (y < far[x]) {
        const down = Math.min(1, y / horizon);
        const cloud = Math.min(1, Math.max(0, (clouds[at] + sky.cover) * 1.6)) * (1 - down / 2);
        const shade = 0.86 + 0.14 * grain[at];
        colour = sky.top.map((top, c) => mix(mix(top, sky.horizon[c], down), sky.cloud[c] * shade, cloud));
      } else if (y < near[x]) {
        const lit = 1 + 0.1 * grain[at] + 0.06 * clouds[at];
        colour = ground.far.map((value, c) => mix(value, sky.horizon[c], 0.3) * lit);
      } else if (y < meadow[x]) {
        const lit = (1 + 0.3 * grain[at] + 0.12 * clouds[at]) * (0.8 + 0.2 * ((y - near[x]) / (meadow[x] - near[x])));
        colour = ground.near.map((value) => value * lit);
      } else {
        const lit = (1 + 0.38 * grain[at] + 0.1 * clouds[at]) * (0.9 + 0.2 * ((y - meadow[x]) / (HEIGHT - meadow[x])));
        colour = ground.meadow.map((value) => value * lit);
      }
      const noise = (next() - 0.5) * 5;
      for (let c = 0; c < 3; c += 1) pixels[at * 3 + c] = byte(colour[c] + noise);
    }
  }
  return { words: `${ground.words} and a meadow under ${sky.words}`, pixels };
}

// The `n`th article's photograph as the editor's browser uploads one: a lossy WebP at its quality,
// with no metadata: { words, image }.
async function upload(n) {
  const { words, pixels } = photograph(n);
  return { words, image: await sharp(pixels, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } }).webp({ quality: QUALITY }).toBuffer() };
}

// The titles of `count` articles none of which has a slug among `taken`: a title and its slug, each
// the same at every run.
function titles(count, taken) {
  const made = [];
  for (const adjective of ADJECTIVES) {
    for (const plural of Object.values(NOUNS)) {
      for (const other of Object.keys(NOUNS)) {
        if (made.length === count) return made;
        const title = `${capital(adjective)} ${plural} and the ${other}`;
        const slug = title.toLowerCase().replaceAll(' ', '-');
        if (!taken.has(slug)) made.push({ title, slug });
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
    // Each article's photograph is encoded while the next one's pixels are made, four at most.
    const writing = [];
    const write = async (at) => {
      const { title, slug } = made[at];
      const { words, image } = await upload(at);
      const media = `${slug}-${createHash('sha256').update(image).digest('hex').slice(0, 10)}.webp`;
      writeFileSync(join(published, 'media', media), image);
      const day = new Date(Date.UTC(2023, 0, 1 + at, 8)).toISOString().replace('.000Z', 'Z');
      const fields = [
        `title: ${JSON.stringify(title)}`,
        `date: ${day}`,
        `modified: ${day}`,
        `image: ${JSON.stringify({ src: `../media/${media}`, alt: words })}`,
        `headline: ${JSON.stringify(title)}`,
        `standfirst: ${JSON.stringify(sentence(slug, 0))}`,
        `authors: ${JSON.stringify([pick(authors, slug, 1)])}`,
        `category: ${JSON.stringify([pick(categories, slug, 2)])}`,
        `topics: ${JSON.stringify([...new Set([pick(topics, slug, 3), pick(topics, slug, 4)])].sort())}`,
      ];
      const body = Array.from({ length: 5 }, (unused, paragraph) => Array.from({ length: 3 }, (alsoUnused, line) => sentence(slug, 10 + paragraph * 20 + line * 5)).join(' '));
      writeFileSync(join(published, 'articles', `${slug}.md`), `---\n${fields.join('\n')}\n---\n\n${body.join('\n\n')}\n`);
    };
    const done = async (one) => {
      const failed = await one;
      if (failed) throw failed;
    };
    for (let at = 0; at < made.length; at += 1) {
      writing.push(write(at).then(() => null, (error) => error));
      if (writing.length >= 4) await done(writing.shift());
    }
    for (const one of writing) await done(one);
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
