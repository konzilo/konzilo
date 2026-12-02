// Terms: each read once across the languages it has a file in, the page it has while a
// post names it, and its published file, written for each term a published post names and
// each term above it, with the master of its image where it has one.

import { MARKUP } from '../checks.js';
import { termChain, termSlug } from '../format/addresses.js';
import { focalPointOf } from '../format/focal-point.js';
import { climb, masterFor } from './hands.js';
import { imageGiven, readImage } from './post-file.js';
import { groupBy } from './run.js';
import { named, say, undeclaredIn } from './words.js';

const TERM_SLUG = /^[a-z0-9_-]+$/;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// The keys a term's source file holds, `parent` in a hierarchical taxonomy alone; any other is
// one nothing declares, which is left out with a warning (ADR 0027).
const termKeys = (taxonomy) => new Set(['name', 'slug', 'description', 'image', ...(taxonomy.hierarchical ? ['parent'] : [])]);

// A term's name, slug, parent and file in each language it has. A term with a problem
// refuses the posts that use it, naming the term.
export function readTerms(run) {
  const { site, source } = run;
  const groups = groupBy(source.terms, (term) => `${term.taxonomy.collection}/${term.id}`);
  run.terms = new Map();
  run.termsById = new Map();
  for (const [key, group] of groups) {
    const [first] = group;
    const mainTag = run.several ? site.languages[0].tag : null;
    const main = group.find((one) => one.tag === mainTag);
    const value = main?.value;
    const name = typeof value?.name === 'string' ? value.name.trim() : '';
    const term = { key, id: first.id, file: (main ?? first).path, taxonomy: first.taxonomy, name, value, byTag: new Map(group.map((one) => [one.tag, one.value])), files: group, problems: [], parent: null };
    term.label = name || first.id;
    // A term a Reviewer changed holds back the posts that use it (ADR 0008).
    const reviewer = group.find((one) => run.changes?.[one.path]?.reviewer === true);
    if (reviewer) term.problems.push(say('refusal.reviewer', { by: run.changes[reviewer.path].by ?? say('about.someone'), file: reviewer.path }));
    if (group.some((one) => one.refusal)) term.problems.push(group.find((one) => one.refusal).refusal.reason);
    else if (!main && run.several) term.problems.push(say('refusal.term-main', { term: term.label, language: mainTag }));
    else if (name === '') term.problems.push(say('refusal.term-name', { term: first.id }));
    const description = typeof value?.description === 'string' ? value.description.trim() : '';
    term.description = description;
    if (MARKUP.test(name) || MARKUP.test(description)) term.problems.push(say('refusal.term-markup', { term: term.label }));
    term.image = imageOf(run, term, value?.image);
    const slug = termSlug(value);
    term.slug = typeof slug === 'string' ? slug : '';
    if (!TERM_SLUG.test(term.slug) && name !== '') term.problems.push(say('refusal.term-slug', { term: term.label, slug: String(slug) }));
    if (first.taxonomy.hierarchical && typeof value?.parent === 'string' && value.parent !== '') term.parent = value.parent;
    for (const one of group) {
      if (!run.several || one === main || !one.value) continue;
      const differs = (field) => (typeof one.value[field] === 'string' ? one.value[field].trim() : '') !== (typeof value?.[field] === 'string' ? value[field].trim() : '');
      if (one.language === null) term.problems.push(say('refusal.term-language', { term: term.label, folder: one.tag ?? '' }));
      else if (differs('description') || differs('parent') || imageKey(one.value.image) !== imageKey(value?.image)) term.problems.push(say('refusal.term-differs', { term: term.label, language: one.tag }));
    }
    run.terms.set(key, term);
    run.termsById.set(first.id, term);
  }
  for (const term of run.terms.values()) {
    const { chain, missing, loop } = termChain(term.id, (id) => run.terms.get(`${term.taxonomy.collection}/${id}`));
    term.chain = chain;
    if (missing !== undefined) term.problems.push(say('refusal.term-parent', { term: term.label, parent: missing }));
    if (loop) term.problems.push(say('refusal.term-loop', { term: term.label }));
  }
}

// A term's image as one language's file gives it, to tell whether two give the same: its
// original, its alt text and its focal point, or '' for none.
const imageKey = (value) => {
  const image = imageGiven(value);
  return image.src ? JSON.stringify([typeof image.src === 'string' ? image.src.trim() : image.src, typeof image.alt === 'string' ? image.alt.trim() : '', focalPointOf(image.focalPoint)]) : '';
};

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
  if (MARKUP.test(image.alt)) return problem(say('refusal.term-markup', { term: term.label }));
  const { master, contents, warning } = image.master;
  return { master, contents, alt: image.alt, ...(image.focalPoint ? { focalPoint: image.focalPoint } : {}), warning };
}

// A term's page, where its taxonomy declares one. On a site in several languages the
// term's files are in the languages' folders, and only a file at its collection's root
// has a page.
export function termPagesOf(run, candidates) {
  const pages = new Map();
  if (run.several) return pages;
  const used = new Set();
  for (const post of candidates) for (const key of termIdsOf(post, run)) used.add(key);
  for (const post of run.source.posts) {
    if (!post.on || !run.refused.has(post.key) || post.keepsNothing) continue;
    for (const path of run.ledger.posts[post.key]?.names?.terms ?? []) {
      const term = [...run.terms.values()].find((one) => `${one.taxonomy.collection}/${one.slug}.json` === path);
      if (term) used.add(term.key);
    }
  }
  for (const key of used) {
    const term = run.terms.get(key);
    if (term?.taxonomy.address) {
      pages.set(key, term.taxonomy.address.replace('{slug}', term.slug).replace('{path}', term.chain.map((one) => one.slug).join('/')));
    }
  }
  return pages;
}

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

// Each term's file, in each language a post names it in.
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
  const warned = new Set();
  for (const { term, language, tag } of wanted.values()) {
    // An original narrower than the site usually shows images at is warned of once a term, and
    // a key nothing declares once in each of its files, all of which are read.
    if (!warned.has(term.key)) {
      warned.add(term.key);
      if (term.image?.warning) run.warnings.push(named({ file: term.file, reason: term.image.warning }));
      for (const one of term.files) for (const warning of undeclaredIn(one.value, termKeys(term.taxonomy))) run.warnings.push(named({ file: one.path, ...warning }));
    }
    const folder = tag ? `${tag}/` : '';
    const inLanguage = term.byTag.get(tag);
    const own = typeof inLanguage?.name === 'string' && inLanguage.name.trim() !== '' ? inLanguage.name.trim() : null;
    if (tag && own === null) run.warnings.push(named({ file: `${term.taxonomy.collection}/${term.id}.json`, reason: say('warning.term-translation', { term: term.label, language: language?.tag ?? tag }) }));
    const parent = term.chain.length > 1 ? term.chain.at(-2) : null;
    const path = `${term.taxonomy.collection}/${folder}${term.slug}.json`;
    const { image } = term;
    files.set(path, json({
      name: own ?? term.name,
      ...(term.description ? { description: term.description } : {}),
      ...(image ? { image: { src: `${climb(path)}media/${image.master}`, alt: image.alt, ...(image.focalPoint ? { focalPoint: image.focalPoint } : {}) } } : {}),
      ...(parent ? { parent: `${folder}${parent.slug}` } : {}),
    }));
  }
}
