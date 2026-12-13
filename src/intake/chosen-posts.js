// What a post's field of the type `post` takes of the site (ADR 0088): other posts, held in the
// source file by their IDs, and written in the content file as each one's title, its current address
// where its type has one, and its content file, by which a template reads its entry. A post list's
// condition on such a field names a post the same way (post-lists.js), so that the two find the
// same file. A choice without a page in the post's language is left out with a warning, and the
// post is published, so that a post going off the site refuses no other (ADR 0035).

import { valueShown } from '../refusals.js';
import { fieldValued, say } from './words.js';

// What a source file names a post by: the ID its file is named by.
export const POST_ID = /^[A-Za-z0-9_-]+$/;

// An ID as a source file gives it: a text, or a number where YAML read one of digits alone; null
// for anything else.
export function givenId(value) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return typeof value === 'string' && POST_ID.test(value) ? value : null;
}

// The post `id` names, chosen by the field `field` in `language`, the language of what chooses it, or
// null on a site in one: { title, url?, file }, where the site publishes it, `file` its content file,
// with `other` where it chooses it in another language; or { out, title, id }, where it is left out,
// `out` naming why, `gone`, `type`, `language`, `no-page` or `unpublished`, and `title` the post's,
// where there is one. A post of a type with an address is chosen in that language alone, since a link
// leads to a page in the reader's language; one without an address is chosen there, else as it is in
// another, as an insert setting chooses one. A refused post that keeps the file it was last published
// with is chosen there, under the title it was published with.
export function chosenPost(run, id, { field, language }) {
  const posts = run.postsById.get(id) ?? [];
  const term = run.termsById?.get(id);
  const document = run.source.documents.has(id);
  if (posts.length === 0 && !term && !document) return { out: 'gone', id };
  const [any] = posts;
  if (!any || !field.postTypes.includes(any.type.name)) return { out: 'type', id, title: any?.title ?? term?.label ?? id };
  // A site in one language keeps its posts in no language's folder, whatever its language.
  const tag = run.several ? language?.tag ?? null : null;
  const own = posts.find((post) => post.tag === tag);
  const addressed = any.type.address !== null;
  if (addressed && run.several && !own) return { out: 'language', id, title: any.title ?? id };
  for (const post of own ? [own] : posts) {
    const shown = shownOf(post, run);
    if (!shown) continue;
    return { title: shown.title, ...(addressed ? { url: shown.address } : {}), file: shown.file, ...(post === own ? {} : { other: true }) };
  }
  return { out: addressed ? 'no-page' : 'unpublished', id, title: (own ?? any).title ?? id };
}

// Why a field leaves out a choice, by chosenPost()'s `out`, its words in the catalogues.
const LEFT_OUT = { gone: 'warning.field-post-gone', type: 'warning.field-post-type', language: 'warning.field-post-language', 'no-page': 'warning.field-post-no-page', unpublished: 'warning.field-post-unpublished' };

// Where a post is published now: { title, address, file }, where it is live this build, or, for a
// refused post that keeps its file, where that file is, under the title it was published with; null
// where it is not.
function shownOf(post, run) {
  const live = run.live?.get(post.key);
  if (live) return { title: post.title, address: live.address, file: live.file };
  if (!run.refused.has(post.key) || post.keepsNothing || post.notFound) return null;
  const previous = run.ledger.posts[post.key];
  return previous?.path ? { title: previous.title, address: previous.address ?? null, file: previous.path } : null;
}

// A field of the type `post` of `post`: { yaml, warnings }, its choices, each once, in the order the
// source gives them, a list, or the one where the field takes one at most; { warnings } where none
// is published; or { reason }, for a value that is no ID, more posts than the field takes, or none
// where it is required.
export function postFieldValue(field, value, post, run) {
  const named = { field: fieldValued(post.type, field.name) };
  const given = value === undefined || value === null || value === '' ? [] : Array.isArray(value) ? value : [value];
  const ids = [];
  for (const one of given) {
    const id = givenId(one);
    if (id === null) return { reason: say('refusal.field-post-id', { ...named, value: valueShown(one) }) };
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length === 0) return field.required ? { reason: say('refusal.field-required', named) } : {};
  if (field.most !== null && ids.length > field.most) return { reason: say('refusal.field-post-most', { ...named, most: field.most }) };
  const choices = [];
  const warnings = [];
  const language = { language: post.language?.tag ?? null };
  for (const id of ids) {
    const { out, other, id: _id, ...choice } = chosenPost(run, id, { field, language: post.language });
    if (out) {
      const values = out === 'gone' ? { id } : out === 'language' ? { title: choice.title, language } : { title: choice.title };
      warnings.push({ reason: say(LEFT_OUT[out], { ...named, ...values }) });
      continue;
    }
    if (other) warnings.push({ reason: say('warning.field-post-translation', { ...named, title: choice.title, language }) });
    choices.push(choice);
  }
  if (choices.length === 0) return { warnings };
  return { yaml: JSON.stringify(field.most === 1 ? choices[0] : choices), warnings };
}

// A post list's conditions on the fields of the type `post` of the type it lists, as the body of
// `post` gives them, `where`: each that names a post by its ID named by the post's content file in
// the post's language, as the field writes it, so that the build finds the posts whose field chooses
// it; and `this`, the post the list sits in, as it is, which the build resolves. A post the field
// could not choose now keeps its ID, which no field holds, with a warning in `warnings`. Gives
// { where, problems }, where unchanged but for those, and a problem for a value that is neither.
export function listChoices(run, post, { type, where }) {
  const listed = typeof type === 'string' && Object.hasOwn(run.site.types, type) ? run.site.types[type] : null;
  if (!listed || typeof where !== 'string') return { where, problems: [], warnings: [] };
  const problems = [];
  const warnings = [];
  const conditions = where.split(';').map((written) => {
    const parts = /^([a-zA-Z][a-zA-Z0-9_]*)(!=|=)(.*)$/s.exec(written);
    const field = parts && listed.fields.find((one) => one.name === parts[1] && one.kind === 'post');
    if (!field || parts[3] === 'this') return written;
    const id = givenId(parts[3]);
    if (id === null) {
      problems.push({ ...say('refusal.list-where-post', { field: field.name, value: parts[3] }), attribute: 'where' });
      return written;
    }
    const chosen = chosenPost(run, id, { field, language: post.language });
    if (!chosen.out) return `${parts[1]}${parts[2]}${chosen.file}`;
    warnings.push(say('warning.list-post-none', { field: fieldValued(listed, field.name), title: chosen.title ?? id }));
    return written;
  });
  return { where: conditions.join(';'), problems, warnings };
}
