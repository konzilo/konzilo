// Terms: each read once across the languages it has a file in, the page it has while a
// post names it, and its published file, written for each term a published post names and
// each term above it, with the master of its image where it has one. On a site in several
// languages a term is one term with a name and a slug in each language, and its page and its
// file in each language a post holds it in are at its slug there (ADR 0042).

import { MARKUP } from '../checks.js';
import { addressTemplate, madeSlug, termChain, termSlug } from '../format/addresses.js';
import { adminPathAt, adminPaths } from '../format/admin-path.js';
import { focalPointOf } from '../format/focal-point.js';
import { LONGEST_ADDRESS, LONGEST_SLUG } from '../format/slug.js';
import { climb, masterFor } from './hands.js';
import { imageGiven, readImage } from './post-file.js';
import { aboutEach, groupBy } from './run.js';
import { TRANSLATION_KEY, TRANSLATION_KEY_PATTERN } from '../site-description.js';
import { sha256 } from './source.js';
import { heldChange, heldReason } from './source-accounts.js';
import { named, say, undeclaredIn } from './words.js';

const TERM_SLUG = /^[a-z0-9_-]+$/;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// The keys a term's source file holds, `parent` in a hierarchical taxonomy alone; any other is
// one nothing declares, which is left out with a warning (ADR 0027).
// On a site in several languages a term's files may hold the key that ties them, which an
// editing tool or a seed wrote, as a post's may.
const termKeys = (taxonomy, several) => new Set(['name', 'slug', 'description', 'image', ...(taxonomy.hierarchical ? ['parent'] : []), ...(several ? [TRANSLATION_KEY] : [])]);

// A term's slug in a language, by its tag, the main language's on a site in one, and its path
// there, its parents' slugs from the top and its own.
export const slugIn = (term, tag) => term.slugs?.get(tag) ?? term.slug;
export const pathIn = (term, tag) => term.chain.map((one) => slugIn(one, tag)).join('/');

// A term's name in a language, by its tag, the main language's where it lacks one there.
export const nameIn = (term, tag) => {
  const own = term.byTag?.get(tag)?.name;
  return typeof own === 'string' && own.trim() !== '' ? own.trim() : term.name;
};

// The key of a term's page in a language, among `run.termPages`, by the term's key, and of its
// entry in the ledger, by the term: the term's key, or ID, on a site in one language, and with
// the language's tag on a site in several.
export const termPageKey = (key, tag) => (tag ? `${key}\n${tag}` : key);
export const termLedgerKey = (term, tag) => (tag ? `${tag}/${term.id}` : term.id);

// A term's name, slug, parent and file in each language it has, and on a site in several its
// description and its image's alt text in each (languagesOf()). A term with a problem refuses the
// posts that use it, naming the term.
export function readTerms(run) {
  const { site, source } = run;
  const groups = groupBy(source.terms, (term) => `${term.taxonomy.collection}/${term.id}`);
  run.terms = new Map();
  run.termsById = new Map();
  aboutEach(groups, ([, group]) => group.map(({ path }) => path), ([key, group]) => {
    const [first] = group;
    const mainTag = run.several ? site.languages[0].tag : null;
    const main = group.find((one) => one.tag === mainTag);
    const value = main?.value;
    const name = typeof value?.name === 'string' ? value.name.trim() : '';
    const term = { key, id: first.id, file: (main ?? first).path, taxonomy: first.taxonomy, name, value, byTag: new Map(group.map((one) => [one.tag, one.value])), files: group, problems: [], parent: null };
    term.label = name || first.id;
    // A term a Reviewer changed, or a data source's account, holds back the posts that use it (ADR 0008).
    const reviewer = group.find((one) => heldChange(run.changes?.[one.path]));
    if (reviewer) term.problems.push(heldReason(run.changes[reviewer.path], reviewer.path));
    if (group.some((one) => one.refusal)) term.problems.push(group.find((one) => one.refusal).refusal.reason);
    else if (!main && run.several) term.problems.push(say('refusal.term-main', { term: term.label, language: { language: mainTag } }));
    else if (name === '') term.problems.push(say('refusal.term-name', { term: first.id }));
    const description = textOf(value?.description);
    term.description = description;
    if (MARKUP.test(name) || (!run.several && MARKUP.test(description))) term.problems.push(say('refusal.term-markup', { term: term.label }));
    term.image = imageOf(run, term, value?.image);
    if (run.several) languagesOf(term, main);
    const slug = termSlug(value);
    term.slug = typeof slug === 'string' ? slug : '';
    const problem = slugProblem(term, slug);
    if (problem !== null && name !== '') term.problems.push(problem);
    if (run.several) slugsOf(run, term);
    if (first.taxonomy.hierarchical && typeof value?.parent === 'string' && value.parent !== '') term.parent = value.parent;
    for (const one of group) {
      if (!run.several || one === main || !one.value) continue;
      if (one.language === null) term.problems.push(say('refusal.term-language', { term: term.label, folder: one.tag ?? '' }));
      else if (textOf(one.value.parent) !== textOf(value?.parent)) term.problems.push(say('refusal.term-differs', { term: term.label, language: { language: one.tag } }));
    }
    run.terms.set(key, term);
    run.termsById.set(first.id, term);
  });
  slugsHeld(run);
  for (const term of run.terms.values()) {
    const { chain, missing, loop } = termChain(term.id, (id) => run.terms.get(`${term.taxonomy.collection}/${id}`));
    term.chain = chain;
    if (missing !== undefined) term.problems.push(say('refusal.term-parent', { term: term.label, parent: missing }));
    if (loop) term.problems.push(say('refusal.term-loop', { term: term.label }));
  }
  pagesHeld(run);
}

// What is wrong with a term's slug, or null: one that is no slug, or that is longer than a file's name may be (slug.js).
function slugProblem(term, slug) {
  if (typeof slug !== 'string' || !TERM_SLUG.test(slug)) return say('refusal.term-slug', { term: term.label, slug: String(slug) });
  return slug.length <= LONGEST_SLUG ? null : say('refusal.term-slug-long', { term: term.label, count: slug.length, most: LONGEST_SLUG });
}

// A term's slug in each of the site's languages, `term.slugs` by tag: the one its file in the
// language holds, which a term already saved keeps until an editor changes it, else one made from
// its name there, else, where its name lacks a translation, the main language's. A slug its file
// holds that is no slug refuses the posts that use the term, naming it. Its key, which ties its
// files, is the one its files hold, else one made from its ID, as a post's is.
function slugsOf(run, term) {
  term.slugs = new Map();
  for (const { tag } of run.site.languages) {
    const value = term.byTag.get(tag);
    const own = value?.slug;
    const name = typeof value?.name === 'string' ? value.name.trim() : '';
    if (own !== undefined && own !== null && own !== '') {
      const problem = String(own) === term.slug ? null : slugProblem(term, own);
      if (problem !== null) term.problems.push(problem);
      term.slugs.set(tag, String(own));
    } else term.slugs.set(tag, madeSlug(name) || term.slug);
  }
  const given = term.files.map((one) => one.value?.[TRANSLATION_KEY]).find((one) => typeof one === 'string' && TRANSLATION_KEY_PATTERN.test(one));
  term.translationKey = given ?? sha256(term.id).slice(0, 16);
}

// A slug is one term's alone in its taxonomy and its language: of two terms with one, the one
// whose page the ledger knows keeps it, else the first by its ID, and the other refuses the posts
// in that language that use it, naming both (problemsIn()).
function slugsHeld(run) {
  const languages = run.several ? run.site.languages.map(({ tag }) => tag) : [null];
  for (const term of run.terms.values()) term.slugProblems = new Map();
  const ordered = [...run.terms.values()].sort((a, b) => Number(knownTerm(run, b)) - Number(knownTerm(run, a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const tag of languages) {
    const holders = new Map();
    for (const term of ordered) {
      if (term.name === '') continue;
      const at = `${term.taxonomy.collection}\n${slugIn(term, tag)}`;
      const holder = holders.get(at);
      if (!holder) holders.set(at, term);
      else term.slugProblems.set(tag, say('refusal.term-slug-twice', { term: term.label, slug: slugIn(term, tag), holder: holder.label }));
    }
  }
}

// A term whose page would be at the site's admin path in a language refuses the posts in that
// language that use it, naming the address (ADR 0093), and so does one whose page's address there
// would be too long, but where the page is online at it.
function pagesHeld(run) {
  const paths = adminPaths(run.site);
  const languages = run.several ? run.site.languages : [null];
  for (const term of run.terms.values()) {
    if (!term.taxonomy.address || term.name === '') continue;
    for (const language of languages) {
      const tag = language?.tag ?? null;
      if (term.slugProblems.has(tag)) continue;
      const address = addressTemplate(term.taxonomy, language).replace('{slug}', slugIn(term, tag)).replace('{path}', pathIn(term, tag));
      if (adminPathAt(address, paths) !== null) term.slugProblems.set(tag, say('refusal.term-admin', { term: term.label, address }));
      else if (address.length > LONGEST_ADDRESS && run.ledger.terms?.[termLedgerKey(term, tag)]?.address !== address) {
        term.slugProblems.set(tag, say('refusal.term-address-long', { term: term.label, count: address.length, most: LONGEST_ADDRESS }));
      }
    }
  }
}

// A term's problems in a language, by its tag: its own, its slug's there, and its text's there.
export const problemsIn = (term, tag) => [
  ...term.problems,
  ...(term.slugProblems?.has(tag ?? null) ? [term.slugProblems.get(tag ?? null)] : []),
  ...(term.languages ? term.languages.get(tag)?.problems ?? term.withoutFile : []),
];

// A term's description and its image's alt text in each language it has a file in, on a site in
// several, `term.languages` by tag, each { description, alt, problems, warnings }: each language's
// own, which a page in that language shows. A description is optional, and a language without one
// has none, with nothing said (ADR 0042, *No fallback*). The image is one for every language,
// chosen in the main language's form: its master and its focal point are the main language's.
// Another language's file that holds another master, or an image where the main language's holds
// none, is published with the main language's image and alt text, since its own alt text was
// written for another picture, with a warning; one that holds another focal point is published
// with the main language's, with a warning; and one that lacks the alt text, or the image, takes
// the main language's alt text, with a warning. Markup in a language's
// description or alt text refuses the posts in that language that use the term, naming the term,
// and in the main language's alt text those in a language the term has no file in too, which
// takes it, `term.withoutFile`.
function languagesOf(term, main) {
  term.languages = new Map();
  term.withoutFile = MARKUP.test(term.image?.alt ?? '') ? [say('refusal.term-markup', { term: term.label })] : [];
  const first = imageGiven(main?.value?.image);
  for (const one of term.files) {
    if (!one.value) continue;
    const description = textOf(one.value.description);
    const own = imageGiven(one.value.image);
    const ownAlt = one === main ? term.image?.alt ?? '' : textOf(own.alt);
    // An alt text written for another picture does not describe the main language's.
    const another = Boolean(own.src) && sourceKey(own) !== sourceKey(first);
    const alt = term.image ? (another ? term.image.alt : ownAlt || term.image.alt) : '';
    const problems = [];
    const warnings = [];
    if (MARKUP.test(description) || MARKUP.test(alt)) problems.push(say('refusal.term-markup', { term: term.label }));
    if (one !== main) {
      const language = { language: one.tag };
      if (another) warnings.push(say('warning.term-image-differs', { term: term.label, language }));
      else {
        if (own.src && imageKey(own) !== imageKey(first)) warnings.push(say('warning.term-focal-point-differs', { term: term.label, language }));
        if (term.image && ownAlt === '') warnings.push(say('warning.term-alt-translation', { term: term.label, language }));
      }
    }
    term.languages.set(one.tag, { description, alt, problems, warnings, file: one.path });
  }
}

// A text a file holds, without spaces at its ends, or '' for none.
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

// Whether the ledger holds a term, by its key on a site in one language or in any of the site's.
const knownTerm = (run, term) => [null, ...(run.several ? run.site.languages.map(({ tag }) => tag) : [])].some((tag) => Object.hasOwn(run.ledger.terms ?? {}, termLedgerKey(term, tag)));

// A term's image as one language's file gives it, to tell whether two choose the same: its
// original and its focal point, or '' for none; and its original alone.
const imageKey = (image) => (image.src ? JSON.stringify([typeof image.src === 'string' ? image.src.trim() : image.src, focalPointOf(image.focalPoint)]) : '');
const sourceKey = (image) => (image.src ? JSON.stringify(typeof image.src === 'string' ? image.src.trim() : image.src) : '');

// A term's image, where its taxonomy offers one, read as a featured image is (readImage()):
// { master, contents, alt, focalPoint, warning }, its master's name and bytes, its alt text,
// its focal point where it has one and any warning of its original; or null for none, or for
// one with a problem, which refuses the posts that use the term, naming the term.
function imageOf(run, term, given) {
  if (!imageGiven(given).src) return null;
  const problem = (words) => {
    term.problems.push(words);
    return null;
  };
  if (!term.taxonomy.image) return problem(say('refusal.term-image-none', { term: term.label, plural: { label: term.taxonomy.plural } }));
  const image = readImage(given, (src) => masterFor(run, src, ''));
  if (image.withoutAlt) return problem(say('refusal.term-image-alt', { term: term.label }));
  if (image.reason) return problem(say('refusal.term-image', { term: term.label, reason: image.reason }));
  // On a site in several languages, each language's alt text is checked as that language's
  // (languagesOf()).
  if (!run.several && MARKUP.test(image.alt)) return problem(say('refusal.term-markup', { term: term.label }));
  const { master, contents, warning } = image.master;
  return { master, contents, alt: image.alt, ...(image.focalPoint ? { focalPoint: image.focalPoint } : {}), warning };
}

// A term's page in each language, where its taxonomy declares one: by termPageKey(),
// { term, tag, address }, while a post in that language on its way holds it, or a term below it,
// or a refused post's kept file names it. On a site in several languages a page stands under
// the language's prefix, at the taxonomy's address in that language, filled with the term's
// path there.
export function termPagesOf(run, candidates) {
  const pages = new Map();
  const used = new Map();
  const use = (key, tag) => used.set(termPageKey(key, tag), { key, tag });
  for (const post of candidates) for (const key of termIdsOf(post, run)) use(key, run.several ? post.tag : null);
  for (const post of run.source.posts) {
    if (!post.on || !run.refused.has(post.key) || post.keepsNothing) continue;
    const tag = run.several ? post.tag : null;
    for (const path of run.ledger.posts[post.key]?.names?.terms ?? []) {
      const term = [...run.terms.values()].find((one) => termFilePath(one, tag) === path);
      if (term) use(term.key, tag);
    }
  }
  for (const [at, { key, tag }] of used) {
    const term = run.terms.get(key);
    if (!term?.taxonomy.address) continue;
    const language = tag ? run.site.languages.find((one) => one.tag === tag) : null;
    if (run.several && !language) continue;
    const template = addressTemplate(term.taxonomy, language);
    pages.set(at, { term, tag, address: template.replace('{slug}', slugIn(term, tag)).replace('{path}', pathIn(term, tag)) });
  }
  return pages;
}

// A term's page, as termPagesOf() gives it, in the first of the languages `tags` (null on a
// site in one) it has one in, or undefined.
export const termPageIn = (run, term, tags) => tags.map((tag) => run.termPages?.get(termPageKey(term.key, tag))).find(Boolean);

// The source file of a term in a language, by its tag, its main language's where it has none
// there.
export const termSourceIn = (term, tag) => (tag ? term.files.find((one) => one.tag === tag)?.path : null) ?? term.file;

// The path of a term's content file in a language, by its slug there.
const termFilePath = (term, tag) => `${term.taxonomy.collection}/${tag ? `${tag}/` : ''}${slugIn(term, tag)}.json`;

// The terms a post's fields name, with those above them, by key.
function termIdsOf(post, run) {
  const found = new Set();
  for (const field of post.type.fields) {
    if (field.kind !== 'terms') continue;
    const value = post.fields[field.name];
    for (const id of value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : [value]) {
      for (const one of run.terms.get(`${field.taxonomy.collection}/${id}`)?.chain ?? []) found.add(one.key);
    }
  }
  return found;
}

// Each term's file, in each language a post names it in, named by its slug there. On a site in
// several languages, a term whose files the release writes in more than one language has in each
// its key, which ties them.
export function termFiles(run, files) {
  const wanted = new Map();
  for (const post of run.source.posts) {
    const written = post.written;
    if (!written || written.notFound) continue;
    for (const key of written.terms) {
      const at = `${key}\n${post.tag ?? ''}`;
      if (!wanted.has(at)) wanted.set(at, { term: run.terms.get(key), language: post.language, tag: post.tag });
    }
  }
  const inLanguages = new Map();
  for (const { term } of wanted.values()) inLanguages.set(term.key, (inLanguages.get(term.key) ?? 0) + 1);
  const warned = new Set();
  aboutEach(wanted.values(), ({ term }) => term.files.map(({ path }) => path), ({ term, language, tag }) => {
    // An original narrower than the site usually shows images at is warned of once a term, and
    // a key nothing declares once in each of its files, all of which are read.
    if (!warned.has(term.key)) {
      warned.add(term.key);
      if (term.image?.warning) run.warnings.push(named({ file: term.file, reason: term.image.warning }));
      for (const one of term.files) for (const warning of undeclaredIn(one.value, termKeys(term.taxonomy, run.several))) run.warnings.push(named({ file: one.path, ...warning }));
    }
    const folder = tag ? `${tag}/` : '';
    const inLanguage = term.byTag.get(tag);
    const own = typeof inLanguage?.name === 'string' && inLanguage.name.trim() !== '' ? inLanguage.name.trim() : null;
    if (tag && own === null) run.warnings.push(named({ file: `${term.taxonomy.collection}/${term.id}.json`, reason: say('warning.term-translation', { term: term.label, language: { language: language?.tag ?? tag } }) }));
    // On a site in several languages, the description and the alt text in the language.
    const there = tag ? term.languages?.get(tag) : null;
    for (const reason of there?.warnings ?? []) run.warnings.push(named({ file: there.file, reason }));
    const description = tag ? there?.description ?? '' : term.description;
    const parent = term.chain.length > 1 ? term.chain.at(-2) : null;
    const path = termFilePath(term, tag);
    const { image } = term;
    files.set(path, json({
      name: own ?? term.name,
      ...(description ? { description } : {}),
      ...(image ? { image: { src: `${climb(path)}media/${image.master}`, alt: there?.alt || image.alt, ...(image.focalPoint ? { focalPoint: image.focalPoint } : {}) } } : {}),
      ...(parent ? { parent: `${folder}${slugIn(parent, tag)}` } : {}),
      ...(run.several && inLanguages.get(term.key) > 1 ? { [TRANSLATION_KEY]: term.translationKey } : {}),
    }));
  });
}
