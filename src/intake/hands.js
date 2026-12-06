// What a post's fields and its body take of the site: a master for each image, terms by
// their IDs, and where a link leads.

import { keepsOrder } from '../format/built-in-types.js';
import { hashDigits, masterStem } from '../format/masters.js';
import { listChoices, postFieldValue } from './chosen-posts.js';
import { documentFieldValue } from './documents.js';
import { bodyHands } from './post-file.js';
import { problemsIn, slugIn } from './terms.js';
import { linkTarget } from './resolve.js';
import { fieldValued, say } from './words.js';

const fileFolders = (path) => path.split('/').length - 1;

// The address of a master from a file at `path`: climbing from its folder to the
// content folder's root.
export const climb = (path) => '../'.repeat(fileFolders(path));

// A master for an image a post or a setting names: { src, warning }, or { reason }. It is named
// by its original, one master per original whichever files name it, unless `stem` names it, as
// the logo's and the site icon's are, which a web manifest and the icon links name. `displayWidth`: an
// image's display width of its own, standing alone in a body, or null. Its size is chosen where
// its master is at least as wide, so it is not then warned of for being narrower than the width
// the site usually shows images at; one wider than its master is drawn at the master's width,
// and warned of as one with none.
export function masterFor(run, address, from, { icon = false, displayWidth = null, stem = null } = {}) {
  const name = mediaName(address);
  if (name === null) return { reason: say('refusal.image-outside', { address: String(address) }) };
  const facts = run.images(`media/${name}`);
  if (!facts) return { reason: say('refusal.image-gone', { name }) };
  if (facts.reason) return { reason: facts.reason };
  const { images: widths } = run.site;
  if (icon) {
    if (facts.width !== facts.height) return { reason: say('refusal.icon-square') };
    if (!facts.svg && facts.width < 512) return { reason: say('refusal.icon-small', { width: facts.width }) };
  } else if (!facts.svg && widths) {
    if (widths.smallestWidth !== null && facts.width < widths.smallestWidth) return { reason: say('refusal.image-small', { width: facts.width, smallest: widths.smallestWidth }) };
  }
  const sized = displayWidth !== null && displayWidth <= facts.width;
  const warning = !icon && !sized && !facts.svg && widths?.displayWidth && facts.width < widths.displayWidth ? say('warning.image-narrow', { name, width: facts.width, display: widths.displayWidth }) : undefined;
  const master = `${stem ?? masterStem(name)}-${hashDigits(facts.hash)}.${facts.extension}`;
  return { src: `${from}media/${master}`, warning, master, contents: facts.contents };
}

// An original's name below `media/`, from an address the source gives it by: as the
// editing tool stores it, `/media/<name>`, or as a content file names it. Anything else
// is no original of this site's.
function mediaName(address) {
  if (typeof address !== 'string') return null;
  const match = /^(?:\/|(?:\.\.\/)*)media\/([^?#]+)$/.exec(address.trim());
  if (!match) return null;
  try {
    return decodeURI(match[1]);
  } catch {
    return null;
  }
}

// What a post's fields take of the site. `from` is how its file climbs to the root. A post's
// documents, by slug, are what its fields name of the document library (documents.js).
export function contextFor(post, run, from) {
  post.masters = new Map();
  post.termIds = new Set();
  post.documents = new Map();
  return {
    images: (address) => {
      const master = masterFor(run, address, from);
      if (master.master) post.masters.set(`media/${master.master}`, master.contents);
      return master;
    },
    terms: (field, value) => termField(field, value, post, run),
    documents: (field, value) => documentFieldValue(field, value, post, run),
    posts: (field, value) => postFieldValue(field, value, post, run),
  };
}

// A terms field's slugs, each once: an article's authors in the order the source gives them,
// which says who wrote it first, and every other field's sorted.
function termField(field, value, post, run) {
  const given = value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : [value];
  if (given.length === 0 && field.required) return { reason: say('refusal.field-required', { field: fieldValued(post.type, field.name) }) };
  if (field.most !== null && new Set(given).size > field.most) return { reason: say('refusal.terms-most', { most: field.most, plural: { label: field.taxonomy.plural } }) };
  const slugs = [];
  const folder = run.several && post.tag ? `${post.tag}/` : '';
  for (const id of given) {
    const term = run.terms.get(`${field.taxonomy.collection}/${id}`);
    if (!term) return { reason: say('refusal.term-gone', { id: String(id), plural: { label: field.taxonomy.plural } }) };
    const [problem] = term.chain.flatMap((one) => problemsIn(one, run.several ? post.tag : null));
    if (problem) return { reason: problem };
    // A term's file and its image's master are written with the post, and kept with its file.
    for (const one of term.chain) {
      post.termIds.add(one.key);
      if (one.image) post.masters.set(`media/${one.image.master}`, one.image.contents);
    }
    slugs.push(`${folder}${slugIn(term, post.tag)}`);
  }
  const once = [...new Set(slugs)];
  return { yaml: JSON.stringify(keepsOrder(field.taxonomy) ? once : once.sort()) };
}

// A post list's terms, kept by ID in source and written as slugs, in the language of the post
// it is in. One no longer there is left out with a warning, and a group left without terms with
// it.
function listTermsOf(run, post) {
  return (value, warnings) => {
    if (typeof value !== 'string') return value;
    const groups = [];
    for (const group of value.split(' ').filter(Boolean)) {
      const [name, list] = group.split(':');
      const taxonomy = run.site.taxonomies[name];
      if (!taxonomy || list === undefined) {
        groups.push(group);
        continue;
      }
      const slugs = [];
      for (const given of list.split(',')) {
        const byId = run.terms.get(`${taxonomy.collection}/${given}`);
        const bySlug = [...run.terms.values()].find((term) => term.taxonomy === taxonomy && (slugIn(term, post.tag) === given || term.slug === given));
        if (byId || bySlug) slugs.push(slugIn(byId ?? bySlug, post.tag));
        else warnings.push(say('warning.list-term-gone', { term: given, taxonomy: { label: taxonomy.label } }));
      }
      if (slugs.length > 0) groups.push(`${name}:${slugs.join(',')}`);
    }
    return groups.join(' ');
  };
}

export function handsFor(post, run, from) {
  return bodyHands(run.site, post, {
    reader: run.reader,
    adminHost: run.adminHost,
    components: run.components,
    listTerms: listTermsOf(run, post),
    listChoices: (given) => listChoices(run, post, given),
    link: (id, fragment) => linkTarget(run, post, id, fragment),
    image: (address, { displayWidth = null } = {}) => {
      const master = masterFor(run, address, from, { displayWidth });
      if (master.master) post.masters.set(`media/${master.master}`, master.contents);
      return master;
    },
  });
}
