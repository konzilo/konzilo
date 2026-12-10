// The site in two languages the suites share: British English, `en_GB`, the main
// language, and Swedish, `sv_SE`, each type with an address in each language, its search page and
// the article's and the category's feeds too, and content in both, in tests/sites/two-languages/. Its site description is `site-description.json`, and its content
// `demo-content/`, published content files as a site repository's own demo content holds them
// (ADR 0025), which Compose's seed takes into the source repository as an editor's saves leave
// them, and which the intake gives back byte for byte (tests/two-languages.test.js).
//
// To extend it, add a file to `demo-content/` as the intake writes it, and its facts to POSTS or
// TERMS below where a test reads them; tests/two-languages.test.js holds every file to the intake. A third
// language is added within the one test that needs it, to the copy declared() gives, never here.

import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteDescription } from '../../src/site-description.js';

export const TWO_LANGUAGES = fileURLToPath(new URL('../sites/two-languages/', import.meta.url));
export const TWO_LANGUAGES_DEMO = join(TWO_LANGUAGES, 'demo-content');

// The site description as declared, a copy of its own each time, which a test may change.
export const declared = () => JSON.parse(readFileSync(join(TWO_LANGUAGES, 'site-description.json'), 'utf8'));

// The site description as siteDescription() reads it.
export const twoLanguages = () => siteDescription(declared());

// The site description as declared, in British English alone: each address by locale and each of
// the contact form's texts by locale its English one.
export function inEnglishAlone() {
  const one = declared();
  delete one.languages;
  one.language = 'en_GB';
  const english = (given) => {
    if (Array.isArray(given)) return given.map(english);
    if (given === null || typeof given !== 'object') return given;
    if (Object.hasOwn(given, 'en_GB') && Object.hasOwn(given, 'sv_SE')) return given.en_GB;
    return Object.fromEntries(Object.entries(given).map(([key, value]) => [key, english(value)]));
  };
  for (const name of ['types', 'taxonomies', 'forms', 'search']) if (one[name]) one[name] = english(one[name]);
  return one;
}

// Its title in each language, by locale.
export const TITLE = Object.freeze({ en_GB: 'The Quay Lamplighters', sv_SE: 'Kajens lykttändare' });

// Its posts, each by its type, `alone` the one with no translation: in each language it is in, by
// locale, its title, its address and its content file, and the article's other address, `other`,
// each translation's own. A post's translations share their ID in the source, which comes from the
// translation key their content files hold. The canvas in each language holds two lists of articles
// naming the topic by its slug in that language, one including it and one excluding it.
export const POSTS = Object.freeze({
  article: {
    en_GB: { title: 'Lamps on the quay', address: '/en/articles/lamps-on-the-quay/', file: 'articles/en-GB/lamps-on-the-quay.md', other: { address: '/lamps/', answer: 301 } },
    sv_SE: { title: 'Lyktorna på kajen', address: '/sv/artiklar/lyktorna-pa-kajen/', file: 'articles/sv-SE/lyktorna-pa-kajen.md', other: { address: '/lyktor/', answer: 'show' } },
  },
  page: {
    en_GB: { title: 'About us', address: '/en/pages/about-us/', file: 'pages/en-GB/about-us.md' },
    sv_SE: { title: 'Om oss', address: '/sv/sidor/om-oss/', file: 'pages/sv-SE/om-oss.md' },
  },
  child: {
    en_GB: { title: 'The guild', address: '/en/pages/about-us/the-guild/', file: 'pages/en-GB/about-us/the-guild.md' },
    sv_SE: { title: 'Gillet', address: '/sv/sidor/om-oss/gillet/', file: 'pages/sv-SE/om-oss/gillet.md' },
  },
  canvas: {
    en_GB: { title: 'Evening on the quay', address: '/en/landing/evening-on-the-quay/', file: 'canvases/en-GB/evening-on-the-quay.md' },
    sv_SE: { title: 'Kväll på kajen', address: '/sv/landning/kvall-pa-kajen/', file: 'canvases/sv-SE/kvall-pa-kajen.md' },
  },
  report: {
    en_GB: { title: 'The lamp count', address: '/en/reports/the-lamp-count/', file: 'reports/en-GB/the-lamp-count.md' },
    sv_SE: { title: 'Lykträkningen', address: '/sv/rapporter/lyktrakningen/', file: 'reports/sv-SE/lyktrakningen.md' },
  },
  alone: {
    en_GB: { title: 'The winter ferry', address: '/en/articles/the-winter-ferry/', file: 'articles/en-GB/the-winter-ferry.md' },
  },
});

// Its page for addresses not found in each language, by locale: its title and its content file,
// the main language's at the content folder's root and the other's in the folder `not-found`, each
// with a link to the about page in its language.
export const NOT_FOUND = Object.freeze({
  en_GB: { title: 'No lamp lit here', file: 'not-found.md' },
  sv_SE: { title: 'Ingen lykta tänd här', file: 'not-found/sv-SE.md' },
});

// Its terms with pages, each by its taxonomy, `alone` the one held in English alone: in each
// language it has a page in, by locale, its name, its page's address and its content file, and its
// description and its image's alt text there where it has them, each language's own: the author
// has a biography and a portrait in both, the category a description in English alone. The
// category has an address in each language, the topics and the authors one in both, below their
// prefixes; a term's files share their translation key, from which the seed gives them one ID.
export const TERMS = Object.freeze({
  category: {
    en_GB: { name: 'Harbours', address: '/en/category/harbours/', file: 'categories/en-GB/harbours.json', description: 'The harbours along the coast, and the lamps that light them.' },
    sv_SE: { name: 'Hamnar', address: '/sv/kategori/hamnar/', file: 'categories/sv-SE/hamnar.json' },
  },
  topic: {
    en_GB: { name: 'Lamps', address: '/en/topic/lamps/', file: 'topics/en-GB/lamps.json' },
    sv_SE: { name: 'Lyktor', address: '/sv/topic/lyktor/', file: 'topics/sv-SE/lyktor.json' },
  },
  author: {
    en_GB: { name: 'Mira Lund', address: '/en/author/mira-lund/', file: 'authors/en-GB/mira-lund.json', description: 'Lights the lamps on the quay each winter evening, and writes down what she sees.', alt: 'Mira Lund’s lamps along the quay at dusk' },
    sv_SE: { name: 'Mira Lund', address: '/sv/author/mira-lund/', file: 'authors/sv-SE/mira-lund.json', description: 'Tänder lyktorna på kajen varje vinterkväll och skriver ner vad hon ser.', alt: 'Mira Lunds lyktor längs kajen i skymningen' },
  },
  alone: {
    en_GB: { name: 'Ferries', address: '/en/topic/ferries/', file: 'topics/en-GB/ferries.json' },
  },
});

// Its search page and its feeds in each language, by locale, each at that language's words after
// its prefix: the article's feed, and the category's feed of the term the posts hold, beside the
// term's page; the topics' feed has one address in both. The site's own rule leads the Swedish
// feed's address in English words, as a site that moved it would keep it, to its own.
export const SEARCH = Object.freeze({ en_GB: '/en/search/', sv_SE: '/sv/sok/' });
export const FEEDS = Object.freeze({
  article: { en_GB: '/en/feed/', sv_SE: '/sv/flode/' },
  category: { en_GB: '/en/category/harbours/feed/', sv_SE: '/sv/kategori/hamnar/flode/' },
  topic: { en_GB: '/en/topic/lamps/feed/', sv_SE: '/sv/topic/lyktor/feed/' },
});
export const MOVED_FEED = Object.freeze({ from: '/sv/feed/', to: FEEDS.article.sv_SE });

// Its publisher, in each language's settings, by locale: its name, street and country, by its code,
// the same in each, and its place and register in each language's words; its supervisory authority is given in
// English alone, so the Swedish pages have none (ADR 0052).
export const PUBLISHER = Object.freeze({
  en_GB: { name: 'The Quay Lamplighters\' Guild', street: 'Kajen 1', postalCode: '411 04', locality: 'Gothenburg', country: 'SE', tradeRegister: 'the Swedish Companies Registration Office’s trade register', supervisoryAuthority: 'The Harbour Authority of Gothenburg' },
  sv_SE: { name: 'The Quay Lamplighters\' Guild', street: 'Kajen 1', postalCode: '411 04', locality: 'Göteborg', country: 'SE', tradeRegister: 'Bolagsverkets handelsregister' },
});

// Its contact form, which its page (POSTS.page) places in each language: in each language, by
// locale, the form's name, each field's label as the form draws it, without its links, the topic's
// options, and the link in the acceptance's label, a page in that language. The email field's
// label and the option `Other` are one text for every language.
export const FORM = Object.freeze({
  name: 'contact',
  en_GB: { label: 'Write to the guild', fields: ['Name', 'Email', 'Topic', 'Message', 'I have read about the guild'], help: 'We answer within a day.', options: ['Lamps', 'Ferries', 'Other'], link: '/en/pages/about-us/' },
  sv_SE: { label: 'Skriv till gillet', fields: ['Namn', 'Email', 'Ämne', 'Meddelande', 'Jag har läst om gillet'], help: 'Vi svarar inom en dag.', options: ['Lyktor', 'Färjor', 'Other'], link: '/sv/sidor/om-oss/' },
});

// Each translated post, as [type, { en_GB, sv_SE }].
export const translated = () => Object.entries(POSTS).filter(([, languages]) => Object.keys(languages).length === 2);

// Writes the site into a site repository made by `new-site`, at `directory`: its site description,
// `declared` where given, and its content as the repository's own demo content.
export function writeTwoLanguages(directory, { description = declared() } = {}) {
  writeFileSync(join(directory, 'site-description.json'), `${JSON.stringify(description, null, 2)}\n`);
  cpSync(TWO_LANGUAGES_DEMO, join(directory, 'demo-content'), { recursive: true });
}
