// What a test of every collection's saves asks (acceptance/collections.test.js), as values, of any
// site's description and any site's source: which forms the editor has, which entries each holds,
// which of an entry's values stay once its optional fields are cleared, what a new entry's required
// fields may hold, whether a saved file still says what it said, as the intake reads it, which
// field a refusal is about, and what became of an entry on the site. Nothing here names a
// collection or a field of one site's, so that a collection the site declares is covered by being
// declared, and a site's own checks can hold its own collections by the same. What needs the
// editor's page is in collections-editor.js.

import { isDeepStrictEqual } from 'node:util';
import { stringify } from 'yaml';

import { AUTHORS_WIDGET } from '../../src/cms/authors/widget.js';
import { VERSION_OF_WIDGET } from '../../src/cms/coming-version/widget.js';
import { cmsConfig } from '../../src/cms/config.js';
import { DOCUMENT_FILE_WIDGET } from '../../src/cms/document/widget.js';
import { GROUP_WIDGET } from '../../src/cms/groups/widget.js';
import { IMAGE_WIDGET } from '../../src/cms/image/widget.js';
import { TEXT_WIDGET } from '../../src/cms/parts/widgets.js';
import { POSTS_WIDGET } from '../../src/cms/posts/widget.js';
import { STATUS_WIDGET } from '../../src/cms/post-status/widget.js';
import { isComingFolder, NO_POST, VERSION_MOMENT } from '../../src/format/coming-version.js';
import { DOCUMENT_LIBRARY_FOLDER } from '../../src/format/documents.js';
import { IMAGE_LIBRARY_FOLDER } from '../../src/format/masters.js';
import { DRAFT, postHead, PUBLISHED, SCHEDULED } from '../../src/format/post-status.js';
import { TRIGGERS } from '../../src/format/triggers.js';
import { POST_IDS_FILE } from '../../src/format/write.js';
import { intake } from '../../src/intake/index.js';
import { postParts } from '../../src/intake/source.js';
import { namedImages } from '../../tests/lib/intake.js';

// Where the copy of a site is says nothing of its forms, so any addresses do.
const ANYWHERE = { forgejo: 'http://git.invalid', site: 'http://site.invalid', repository: 'any/source', clientId: 'any' };

// The forms the editor has for a site's content, by its description as siteDescription() gives it,
// in the editor's order: one for each collection of entries, `name` the collection's, and one for
// each file of a collection of files, `<collection>/<file>`; each with its `fields` as the editor's
// configuration declares them, and with how an entry of it is begun, `begun`: `itself`, by
// Sveltia's own button; `from-post`, a coming version, by its post's in the collection `posts`; or
// `file`, by the first save of a file the source lacks. `collectionOf` gives the collection of a
// type's posts by the type's name, which a field that chooses among posts names it by.
export function formsOf(description) {
  const collectionOf = (type) => description.types[type].collection;
  return cmsConfig(description, ANYWHERE).collections.flatMap(({ name, folder, extension, create, fields, files }) => {
    if (files) return files.map((one) => ({ name: `${name}/${one.name}`, collection: name, file: one.name, path: one.file, begun: 'file', collectionOf, fields: one.fields }));
    const posts = fields.find(({ widget }) => widget === VERSION_OF_WIDGET)?.collection;
    return [{ name, collection: name, file: null, folder, extension, begun: create === false && posts ? 'from-post' : 'itself', ...(posts ? { posts } : {}), collectionOf, fields }];
  });
}

// The entries the source files at `paths` are, in the forms' order and by their IDs, each { form,
// id, files }: an entry's files are one for each language it is written in.
export function entriesIn(forms, paths) {
  return forms.flatMap((form) => {
    if (form.file) return paths.includes(form.path) ? [{ form, id: form.file, files: [form.path] }] : [];
    const byId = new Map();
    for (const path of [...paths].sort()) {
      const name = path.split('/').at(-1);
      if (!path.startsWith(`${form.folder}/`) || name.startsWith('.') || !name.endsWith(`.${form.extension}`)) continue;
      const id = name.slice(0, -form.extension.length - 1);
      byId.set(id, [...(byId.get(id) ?? []), path]);
    }
    return [...byId].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, files]) => ({ form, id, files }));
  });
}

// Of a form's values, flat, those at the key path `path` and below it.
const heldAt = (values, path) => Object.entries(values).filter(([key]) => key === path || key.startsWith(`${path}.`));

// Every field of a form, those in a group and in an object among them, each { field, path, beside },
// `path` the key path Sveltia holds its value by and `beside` the fields it stands with. A group of
// one field, `field`, holds that field's value as its own.
export function fieldsIn(fields, before = '') {
  return fields.flatMap((field) => {
    if (field.widget === GROUP_WIDGET && field.field) return fieldsIn([field.field], before);
    const path = `${before}${field.name}`;
    if (field.widget === GROUP_WIDGET || (field.widget === 'object' && field.fields)) return fieldsIn(field.fields, `${path}.`);
    return [{ field, path, beside: fields.map(({ name }) => name) }];
  });
}

// What an entry of `form` that holds `values`, flat, in one language, keeps once its optional
// fields are cleared, each part flat: `again`, what a person fills in again after *Clear All*, its
// required fields and, for a scheduled one, what says when it goes out, without which it is not
// scheduled; and `still`, what the form itself must keep, since it offers nobody to fill it in
// again: a field that is read-only, and the status of a post that stands published (ADR 0098).
export function keptOf(form, values) {
  const kept = { again: {}, still: {} };
  const fields = fieldsIn(form.fields);
  const status = fields.find(({ field }) => field.widget === STATUS_WIDGET);
  const when = status && values[status.path] === SCHEDULED ? [status.beside.includes(VERSION_MOMENT) ? VERSION_MOMENT : 'date', TRIGGERS] : [];
  for (const { field, path } of fields) {
    const stands = field.readonly === true || (path === status?.path && values[path] === PUBLISHED && form.begun !== 'from-post');
    const waits = when.includes(field.name) && path === status.path.replace(/[^.]+$/, field.name);
    if (stands || waits || field.required !== false) Object.assign(stands ? kept.still : kept.again, Object.fromEntries(heldAt(values, path)));
  }
  return kept;
}

// A text a field's pattern takes, from the words of a new entry: the words, or as a slug, a path,
// an address or a country is written.
const textsOf = (words) => {
  const slug = words.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return [words, slug, `/${slug}/`, `https://example.com/${slug}/`, 'SE'];
};

// What a new entry of `form` holds in its required fields and in no other, as { values, uploads }:
// `values` flat, and `uploads` each { path, kind }, `image` or `document`, a file only an upload in
// the form gives. A post is published, so that its page shows it; a coming version is the draft its
// form begins it as, which leaves its post as it stands.
// `words`: what each text holds. `entries`: the entries a field may choose among, each { form, id },
// the first of a collection taken. `image`: an image of the library, { src, alt }. `given`: the
// value of a field no value is known for here, such as one of a site's own field types, by
// `<form>.<key path>`.
export function requiredOf(form, { words, entries, image = null, given = {} }) {
  const made = { values: {}, uploads: [] };
  const lacking = (field, path, why) => new Error(`a new entry of ${form.name}, the field ${path}: ${why} (${field.widget ?? 'string'})`);
  const chosen = (field, path, collection) => {
    const first = entries.find((one) => one.form.collection === collection);
    if (!first) throw lacking(field, path, `${collection} holds no entry to choose`);
    return first.id;
  };
  const held = (field, path) => {
    switch (field.widget ?? 'string') {
      case STATUS_WIDGET: return { [path]: form.begun === 'from-post' ? DRAFT : PUBLISHED };
      case 'string':
      case 'text':
      case TEXT_WIDGET: {
        const text = textsOf(words).find((one) => new RegExp(field.pattern?.[0] ?? '').test(one));
        if (text === undefined) throw lacking(field, path, `no text is known that ${field.pattern[0]} takes`);
        return { [path]: text };
      }
      case 'number': return { [path]: field.min ?? 1 };
      case 'boolean': return { [path]: true };
      case 'datetime': return { [path]: field.time_format === false ? '2026-01-14' : '2026-01-14T08:00:00Z' };
      case 'select': {
        const [first] = field.options;
        return { [field.multiple ? `${path}.0` : path]: first?.value ?? first };
      }
      case 'relation': return { [field.multiple ? `${path}.0` : path]: chosen(field, path, field.collection) };
      case AUTHORS_WIDGET: return { [`${path}.0`]: chosen(field, path, field.folder.split('/')[0]) };
      case POSTS_WIDGET: return { [field.multiple === false ? path : `${path}.0`]: chosen(field, path, form.collectionOf(field.types[0].name)) };
      case IMAGE_WIDGET:
        if (!image) throw lacking(field, path, 'the image library holds no image to choose');
        return { [`${path}.src`]: image.src, [`${path}.alt`]: image.alt };
      default: throw lacking(field, path, 'no value is known for a field of this type; give one');
    }
  };
  for (const { field, path } of fieldsIn(form.fields)) {
    if (field.required === false) continue;
    const own = given[`${form.name}.${path}`];
    if (own !== undefined) made.values[path] = own;
    else if (field.upload || field.widget === DOCUMENT_FILE_WIDGET) made.uploads.push({ path, kind: field.upload ? 'image' : 'document' });
    else Object.assign(made.values, held(field, path));
  }
  return made;
}

// The libraries' folders, whose entries the intake reads only where a post names one, if at all.
const LIBRARIES = [IMAGE_LIBRARY_FOLDER, DOCUMENT_LIBRARY_FOLDER];

// An original of the document library as the intake takes one, by its path alone.
const originalOf = (path) => ({ hash: Buffer.from(path).toString('hex').padEnd(64, '0').slice(0, 64), size: 1, head: () => Buffer.from('%PDF-1.7'), contents: () => Buffer.from('%PDF-1.7') });

const isPost = (path) => path.endsWith('.md');
const isVersion = (path) => isComingFolder(path.split('/')[0]);

// The intake's run over the source files `files`, by their paths, with every post read as the site
// shows it, a draft too, and the coming version at `coming`, where given, as its post.
const runOver = (files, { site, now, coming = null }) => intake({
  files: Object.entries(files).map(([path, contents]) => ({ path, contents })),
  site,
  now,
  images: namedImages(),
  documents: originalOf,
  changes: {},
  preview: Object.keys(files).filter(isPost),
  ...(coming ? { coming } : {}),
});

// What the intake reads the source files `files` as, by their paths, at the moment `now`: a flat
// map from what is read to what it says. Every post is read as the site shows it, a draft too, and
// each coming version once more as its post, so that nothing a file says is left out for not being
// out; and a library's entry by its values. What tells a build whether a file has changed at all,
// and not what it says, stays out.
export function readAs(files, { site, now }) {
  const read = (label, run) => {
    const said = {};
    for (const { path, contents } of run.files) if (path !== POST_IDS_FILE) said[`${label}${path}`] = String(contents);
    for (const [what, all] of [['post', run.posts], ['term page', run.termPages], ['refusal', run.refusals], ['warning', run.warnings]]) {
      for (const one of all) said[`${label}${what} ${one.file ?? ''} ${one.field ?? ''} ${one.name ?? ''}`] = JSON.stringify(one);
    }
    return said;
  };
  const paths = Object.keys(files);
  return Object.assign(
    read('', runOver(files, { site, now })),
    ...paths.filter((path) => isPost(path) && isVersion(path)).map((path) => read(`as its post, ${path}: `, runOver(files, { site, now, coming: path }))),
    ...paths.filter((path) => LIBRARIES.includes(path.split('/')[0])).map((path) => ({ [path]: JSON.stringify(filled(JSON.parse(files[path]))) })),
  );
}

// A value without what is empty in it, its keys in one order.
function filled(value) {
  if (Array.isArray(value)) return value.map(filled);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, filled(one)]).filter(([, one]) => one !== '' && one !== null && !(typeof one === 'object' && Object.keys(one).length === 0)).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// How the first thing read otherwise in `after` than in `before` differs: by its first line that
// does, or null where nothing is.
function difference(before, after) {
  const what = [...new Set([...Object.keys(before), ...Object.keys(after)])].find((one) => before[one] !== after[one]);
  if (what === undefined) return null;
  const [was, is] = [before[what], after[what]].map((text) => text?.split('\n') ?? ['nothing']);
  const at = was.findIndex((line, index) => line !== is[index]);
  const line = at === -1 ? was.length : at;
  return `${what} says ‘${is[line] ?? ''}’ where it said ‘${was[line] ?? ''}’`;
}

// Which source files of `before`, by their paths, say something else as they stand in `after`, as
// the intake reads the two: [{ path, how }], none where every file says what it said, however it
// is written now. Read all at once first, and one file at a time only where something differs, to
// name the file.
export function readOtherwise(before, after, { site, now }) {
  const given = { site, now };
  const was = readAs(before, given);
  if (isDeepStrictEqual(readAs({ ...before, ...after }, given), was) && Object.keys(before).every((path) => path in after)) return [];
  return Object.keys(before).filter((path) => before[path] !== after[path]).flatMap((path) => {
    const { [path]: _was, ...rest } = before;
    const how = difference(was, readAs(path in after ? { ...rest, [path]: after[path] } : rest, given));
    return how === null ? [] : [{ path, how }];
  });
}

// What the intake refuses of the source files `files`, for refusedFor(), [{ file, field, reason }],
// with the file `path` read as its post where it is a coming version's.
export const refusalsBy = ({ site, now }) => (files, path) => runOver(files, { site, now, coming: isVersion(path) ? path : null }).refusals;

// The name of the field a refusal is about, a setting's by its path, or null.
const fieldOf = ({ field, setting }) => field?.name ?? setting ?? null;
const listed = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);

// What a source file says by its keys, a post's text as `body`, and a file that says so.
const saidIn = (path, contents) => {
  if (!isPost(path)) return JSON.parse(contents);
  const { fields, body } = postParts(contents);
  return { ...fields, body: body.trim() };
};
const saying = (path, said) => {
  if (!isPost(path)) return JSON.stringify(said);
  const { body = '', ...fields } = said;
  return `---\n${stringify(fields)}---\n\n${body}\n`;
};

// Which of the optional fields of the source file `path`, that `before` holds and that are cleared
// in `after`, the site refuses to be without, by `refusals(files, path)`, as refusalsBy() gives it: by
// the field each refusal names; where one names none, by the file as it stood with one field
// cleared at a time, which costs no save; and where no single one is refused, all of them.
export function refusedFor({ before, after, path, refusals }) {
  const told = (files) => refusals(files, path).filter(({ file }) => file === path);
  const found = told({ ...before, ...after });
  const names = found.map(fieldOf);
  if (!names.includes(null)) return [...new Set(names)];
  const [was, is] = [saidIn(path, before[path]), saidIn(path, after[path])];
  const cleared = Object.keys(was).filter((key) => !isDeepStrictEqual(was[key], is[key]));
  const alone = cleared.filter((key) => {
    const { [key]: _was, ...rest } = was;
    return told({ ...before, [path]: saying(path, key in is ? { ...rest, [key]: is[key] } : rest) }).length > 0;
  });
  return [...new Set([...names.filter(Boolean), ...(alone.length > 0 ? alone : [`${listed(cleared)} together`])])];
}

// The status a post's source file, or a coming version's, gives it.
export const statusOf = (contents) => postHead(postParts(contents).fields ?? {}).status;

// The state each status leaves a post in on the site, a scheduled one's until its moment.
const STATES = { [DRAFT]: ['off'], [SCHEDULED]: ['waiting'], [PUBLISHED]: ['live'] };
const passed = (moment) => typeof moment === 'string' && Date.parse(moment) <= Date.now();

const plainText = (html) => html.replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, (one) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' })[one] ?? "'");

// What is wrong with what became of `entry`, { form, id, files }, on the site, each in words, none
// where all is as it should be: a published post's page is public and shows its words, a draft is
// off, a scheduled one waits, a coming version still names its post, a term's page shows it where
// it has one, and nothing of the entry is refused.
// `source`: the source files as saved. `record`: the builder's record of the build of them.
// `get(address)`: a public page, { status, text }. `texts`: the entry's own words, one of which its
// page shows.
export async function faultsOf({ entry, source, record, get, texts }) {
  const faults = [];
  const refused = (all) => all.map((one) => `the build refused it${fieldOf(one) ? `, for the field ${fieldOf(one)}` : ''}: ${one.reason}`);
  const shown = async (address) => {
    const { status, text } = await get(address);
    if (status !== 200) return [`its page ${address} answers ${status}`];
    const said = plainText(text);
    return texts.some((one) => said.includes(one)) ? [] : [`its page ${address} shows none of its words: ${texts.join(' | ')}`];
  };
  for (const file of entry.files) {
    faults.push(...refused(record.refusals.filter((one) => one.file === file)));
    if (record.terms[file]) faults.push(...await shown(record.terms[file]));
    if (!isPost(file)) continue;
    const post = record.posts[file];
    if (!post) {
      faults.push('the build tells nothing of it');
      continue;
    }
    const { fields } = postParts(source[file]);
    const status = statusOf(source[file]);
    const states = [...STATES[status], ...(status === SCHEDULED && passed(fields[VERSION_MOMENT] ?? fields.date) ? ['live'] : [])];
    if (post.state === 'refused') faults.push(...refused(post.refusals));
    else if (!states.includes(post.state)) faults.push(`it is ${post.state}, where its status ${status} leaves it ${listed(states)}`);
    if (post.why === NO_POST) faults.push(`it is ${post.state}, ${NO_POST}: it names no post it is a coming version of`);
    if (post.state === 'live' && post.address) faults.push(...await shown(post.address));
  }
  return faults;
}
