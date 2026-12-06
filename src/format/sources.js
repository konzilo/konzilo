// A data source: a module of a site's own, declared under `sources` in its site description, which
// the core runs on a schedule and whose answer it writes, under the source's own machine account,
// through the intake. What the site description's checker and the service share: the
// declaration, the machine account a source saves with, and the one check of the contract every
// source's answer is held to before anything of it is written. It reads values and nothing else.

import { filled, isObject, label, onlyKeys } from '../checks.js';
import { isSiteFile } from '../site-repository.js';
import { hasLineBreak, invalidValue } from './column-types.js';
import { DATASET_NAME } from './datasets.js';
import { documentTypeOf } from './documents.js';
import { momentOf } from './moment.js';
import { sourceAccount } from './source-post.js';

// A source's name: lowercase letters and digits, with single hyphens inside, starting with a
// letter, as a dataset's is.
export const SOURCE_NAME = DATASET_NAME;

// The machine account a source saves with, which names it in the History (source-post.js).
export { sourceAccount };

// The longest login Forgejo takes, and so the longest name a source may have.
const MOST_LOGIN = 40;
const MOST_NAME = MOST_LOGIN - sourceAccount('').length;

// The minutes between a source's runs, at least and at most.
export const LEAST_EVERY = 1;
export const MOST_EVERY = 1440;

// A setting's name, by which the module reads its value: letters, digits and underscores, starting
// with a lowercase letter, as a field's is.
const SETTING_NAME = /^[a-z][a-zA-Z0-9_]*$/;

// The data sources a site description declares, `declared` its `sources`, as the checker reads
// them, `types` and `datasets` the checked description's:
//
//   { <name>: { name, label, module, types: [ <type> ], datasets: [ <dataset> ], every, staleAfter,
//               settings: [ { name, label, secret } ] } }
//
// `label` one text or one by interface language, as a type's is; `module` a path in the site
// repository or a package specifier, as `componentChecks` names its module; `types` and `datasets`
// what it may write, each by name, none where left out; `every` and `staleAfter` minutes; `settings`
// in the order declared, `secret` false where left out. Each dataset a source lists names it as its
// `source`, and each dataset that names a source is listed by it. Each problem is pushed to
// `problems` by its path.
export function sourcesOf(declared, { types, datasets }, problems = []) {
  const sources = {};
  if (declared !== undefined && !isObject(declared)) problems.push('sources: must be an object');
  else for (const [name, source] of Object.entries(declared ?? {})) sources[name] = sourceOf(name, source, `sources.${name}`, types, datasets, problems);
  for (const dataset of Object.values(datasets)) {
    if (!dataset?.source || !isObject(sources[dataset.source])) continue;
    if (!sources[dataset.source].datasets.includes(dataset.name)) problems.push(`datasets.${dataset.name}.source: the source ${dataset.source} does not list the dataset under its datasets`);
  }
  return sources;
}

function sourceOf(name, source, path, types, datasets, problems) {
  if (!SOURCE_NAME.test(name)) problems.push(`${path}: a source's name must be lowercase letters and digits, with single hyphens inside, starting with a letter`);
  else if (name.length > MOST_NAME) problems.push(`${path}: a source's name is at most ${MOST_NAME} characters, so that its machine account, ${sourceAccount(name)}, is a Forgejo login`);
  if (!isObject(source)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(source, ['label', 'module', 'types', 'datasets', 'every', 'staleAfter', 'settings'], path, problems, 'the site description');
  const written = {
    types: namesOf(source.types, `${path}.types`, 'post type', types, problems),
    datasets: namesOf(source.datasets, `${path}.datasets`, 'dataset', datasets, problems),
  };
  const listed = [source.types ?? [], source.datasets ?? []];
  if (listed.every((list) => Array.isArray(list) && list.length === 0)) {
    problems.push(`${path}: must write a post type or a dataset, under types or datasets`);
  }
  for (const type of written.types) {
    if (types[type]?.fields.some((field) => field.kind === 'image' && field.required)) {
      problems.push(`${path}.types: the post type ${type} requires a featured image, and a source brings no image`);
    }
  }
  for (const dataset of written.datasets) {
    const writer = datasets[dataset]?.source;
    if (writer === undefined || writer === name) continue;
    if (writer === null) problems.push(`${path}.datasets: the dataset ${dataset} is written by editors, and names no source; give it "source": "${name}", or take it out here`);
    else problems.push(`${path}.datasets: the dataset ${dataset} names the source ${writer} as the one that writes it`);
  }
  const every = minutesOf(source.every, LEAST_EVERY, MOST_EVERY);
  if (every === null) problems.push(`${path}.every: must be a whole number of minutes from ${LEAST_EVERY} to ${MOST_EVERY}`);
  const staleAfter = minutesOf(source.staleAfter, every ?? LEAST_EVERY, Infinity);
  if (staleAfter === null) problems.push(`${path}.staleAfter: must be a whole number of minutes no less than every${every === null ? '' : `, ${every}`}`);
  return {
    name,
    label: label(source.label, `${path}.label`, problems),
    module: moduleOf(source.module, `${path}.module`, problems),
    ...written,
    every,
    staleAfter,
    settings: settingsOf(source.settings, `${path}.settings`, problems),
  };
}

// The names a source lists of what it writes, each one `declared` holds, `what` naming its kind.
function namesOf(given, path, what, declared, problems) {
  if (given === undefined) return [];
  if (!Array.isArray(given) || !given.every((one) => typeof one === 'string')) {
    problems.push(`${path}: must list the ${what}s the source writes, by name`);
    return [];
  }
  given.forEach((name, index) => {
    if (given.indexOf(name) !== index) problems.push(`${path}: names the ${what} ${name} twice`);
    else if (!Object.hasOwn(declared, name)) problems.push(`${path}: the site declares no ${what} ${name}`);
  });
  return [...new Set(given)].filter((name) => Object.hasOwn(declared, name));
}

// A whole number of minutes from `least` to `most`, or null.
const minutesOf = (value, least, most) => (Number.isInteger(value) && value >= least && value <= most ? value : null);

// The module, found as the module `componentChecks` names is (site-repository.js).
function moduleOf(given, path, problems) {
  if (isSiteFile(given, ['.js', '.mjs'])) return given;
  problems.push(`${path}: must be the path of a JavaScript module in the site repository, from its root, such as sources/exchange.js, or a package specifier, a scoped package's name and the path of a file it exports, such as @example/sources/exchange`);
  return null;
}

function settingsOf(given, path, problems) {
  if (given === undefined) return [];
  if (!isObject(given)) {
    problems.push(`${path}: must be an object`);
    return [];
  }
  const settings = [];
  for (const [name, setting] of Object.entries(given)) {
    const at = `${path}.${name}`;
    if (!SETTING_NAME.test(name)) problems.push(`${at}: a setting's name must be letters, digits and underscores, starting with a lowercase letter`);
    if (!isObject(setting)) {
      problems.push(`${at}: must be an object of its label and whether it is secret`);
      continue;
    }
    onlyKeys(setting, ['label', 'secret'], at, problems, 'the site description');
    if (setting.secret !== undefined && typeof setting.secret !== 'boolean') problems.push(`${at}.secret: must be true or false`);
    settings.push({ name, label: label(setting.label, `${at}.label`, problems), secret: setting.secret === true });
  }
  return settings;
}

// The largest answer a run may give, and the largest state a source may keep, each counted as the
// bytes of its JSON, in thousands, as every size the site writes is counted.
export const MOST_ANSWER_BYTES = 10_000_000;
export const MOST_STATE_BYTES = 64_000;

// The kinds of failure the check gives.
export const ANSWER_FAILURES = Object.freeze({ INVALID: 'invalid', TOO_LARGE: 'too-large' });

// The contract. A source's module exports `read({ state, settings, now, fetch })`, which returns,
// or resolves to, `answer`:
//
//   { posts: [ { key, type, title, date, fields, body } or { key, withdrawn: true } ],
//     rows: { <dataset>: { put: [ { <column>: <value> } ], remove: [ { <key column>: <value> } ] } },
//     state: <any JSON value> }
//
// checkAnswer() holds `answer` to it, for `source`, a declaration as sourcesOf() gives it, on
// `site`, the checked site description, and gives { answer }, the answer as JSON carries it, its
// posts and rows none and its state null where it leaves them out; or { failure, reasons }, where
// `failure` is `too-large`, the answer or its state over its limit, or `invalid`, and each reason
// is { at, reason }: `at` where in the answer it lies, as JavaScript reaches it,
// `posts[3].fields.price` or `rows["share-price"].put[0].close`, `answer` for the whole, and
// `reason` by its name in the core's catalogues with the values that fill it (refusals.js). What
// only the intake can know, such as a body's Markdown against its type's rules or a term's ID, is
// the build's to refuse.
export function checkAnswer(source, site, answer) {
  const json = answerJson(answer);
  if (json.failure) return json;
  const given = JSON.parse(json.text);
  if (!isObject(given)) return invalid([{ at: ROOT, reason: not('sourceAnswer.invalidObject') }]);
  const state = given.state ?? null;
  const stateBytes = byteLength(JSON.stringify(state));
  if (stateBytes > MOST_STATE_BYTES) return tooLarge('state', 'sourceAnswer.tooLargeState', stateBytes, MOST_STATE_BYTES, KILO);
  const reasons = [];
  const say = (at, name, values) => reasons.push({ at, reason: not(name, values) });
  unknownKeys(given, ['posts', 'rows', 'state'], [], say);
  const posts = given.posts ?? [];
  const rows = given.rows ?? {};
  postsOf(posts, { source, site }, say);
  rowsOf(rows, { source, site }, say);
  return reasons.length > 0 ? invalid(reasons) : { answer: { posts, rows, state } };
}

// The answer as JSON carries it, { text }, as the container that runs a source hands it on; or,
// where JSON cannot carry it or it is over its limit, { failure, reasons }, as checkAnswer() gives
// them.
export function answerJson(answer) {
  let text;
  try {
    text = JSON.stringify(answer);
  } catch {
    return invalid([{ at: ROOT, reason: not('sourceAnswer.invalidJson') }]);
  }
  if (text === undefined) return invalid([{ at: ROOT, reason: not('sourceAnswer.invalidObject') }]);
  const bytes = byteLength(text);
  if (bytes > MOST_ANSWER_BYTES) return tooLarge(ROOT, 'sourceAnswer.tooLargeAnswer', bytes, MOST_ANSWER_BYTES, MEGA);
  return { text };
}

// The failure of a run whose fetches' answers held more than `most` bytes together, the most an
// answer may hold, since each counts towards it.
export const tooLargeFetched = (most = MOST_ANSWER_BYTES) => ({ failure: ANSWER_FAILURES.TOO_LARGE, reasons: [{ at: 'fetch', reason: not('sourceAnswer.tooLargeFetched', { most: { number: most / MEGA } }) }] });

const ROOT = 'answer';

const not = (name, values = {}) => ({ name, values });
const invalid = (reasons) => ({ failure: ANSWER_FAILURES.INVALID, reasons });
// A size over its limit, `most`, each said in the unit its catalogue text names, `unit` bytes, as
// content-format.md says the limit, `10 MB`: the size to a tenth of the unit, rounded up, so that a
// size over the limit never reads as the limit.
const KILO = 1_000;
const MEGA = 1_000_000;
const inUnit = (bytes, unit) => Math.ceil((bytes * 10) / unit) / 10;
const tooLarge = (at, name, bytes, most, unit) => ({ failure: ANSWER_FAILURES.TOO_LARGE, reasons: [{ at, reason: not(name, { size: { number: inUnit(bytes, unit) }, most: { number: most / unit } }) }] });
const byteLength = (text) => new TextEncoder().encode(text).length;

// A place in the answer as JavaScript reaches it, from its steps: a name as `.name`, or as
// `["name"]` where it is no identifier, and an index as `[3]`; `answer` for the whole.
function placeOf(steps) {
  const place = steps.map((step, index) => {
    if (typeof step === 'number') return `[${step}]`;
    if (/^[A-Za-z_$][\w$]*$/.test(step)) return index === 0 ? step : `.${step}`;
    return `[${JSON.stringify(step)}]`;
  }).join('');
  return place === '' ? ROOT : place;
}

// A value as a reason shows it.
const shown = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const quotedOf = (value) => ({ name: 'about.quoted', values: { value: shown(value) } });
const anyOf = (values) => ({ or: values.map(quotedOf) });

// A reason for each key of `object` that `allowed` does not hold.
function unknownKeys(object, allowed, steps, say) {
  for (const key of Object.keys(object)) if (!allowed.includes(key)) say(placeOf([...steps, key]), 'sourceAnswer.invalidKey');
}

function postsOf(posts, { source, site }, say) {
  if (!Array.isArray(posts)) {
    say('posts', 'sourceAnswer.invalidList');
    return;
  }
  const keys = new Map();
  posts.forEach((post, index) => {
    const steps = ['posts', index];
    const at = (...more) => placeOf([...steps, ...more]);
    if (!isObject(post)) {
      say(at(), 'sourceAnswer.invalidObject');
      return;
    }
    const withdrawal = Object.hasOwn(post, 'withdrawn');
    unknownKeys(post, withdrawal ? ['key', 'withdrawn'] : ['key', 'type', 'title', 'date', 'fields', 'body'], steps, say);
    if (!filled(post.key)) say(at('key'), 'sourceAnswer.invalidText');
    else if (keys.has(post.key)) say(at('key'), 'sourceAnswer.invalidKeyTwice', { key: post.key, at: keys.get(post.key) });
    else keys.set(post.key, at());
    if (withdrawal) {
      if (post.withdrawn !== true) say(at('withdrawn'), 'sourceAnswer.invalidWithdrawn');
      return;
    }
    const type = source.types.includes(post.type) ? site.types[post.type] : null;
    if (type === null) {
      if (source.types.length === 0) say(at('type'), 'sourceAnswer.invalidTypeNone', { type: shown(post.type) });
      else say(at('type'), 'sourceAnswer.invalidType', { type: shown(post.type), types: anyOf(source.types) });
    }
    if (!filled(post.title)) say(at('title'), 'sourceAnswer.invalidText');
    if (momentOf(post.date) === null) say(at('date'), 'sourceAnswer.invalidMoment', { value: shown(post.date ?? '') });
    if (post.body !== undefined && typeof post.body !== 'string') say(at('body'), 'sourceAnswer.invalidString');
    if (post.fields !== undefined && !isObject(post.fields)) say(at('fields'), 'sourceAnswer.invalidObject');
    else if (type !== null) {
      fieldsOf(post.fields ?? {}, type, [...steps, 'fields'], say);
      requiredOf(post.fields ?? {}, type, [...steps, 'fields'], say);
    }
  });
}

// The kinds of field a source gives no value of, whatever its type requires: the core writes the
// dates and the search and sharing fields have no value of their own, and a type whose posts need an
// image is one no source writes (sourceOf()).
const UNGIVEN_KINDS = Object.freeze(['date', 'modified', 'seo', 'image']);

// A value that is none, as the intake reads one: left out, null, a text of spaces or an empty list.
const isUnset = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);

// A reason for each field the post's type requires that its fields leave without a value.
function requiredOf(fields, type, steps, say) {
  for (const field of type.fields) {
    if (field.required && !UNGIVEN_KINDS.includes(field.kind) && isUnset(fields[field.name])) say(placeOf([...steps, field.name]), 'sourceAnswer.invalidFieldRequired', { type: type.name });
  }
}

// The keys a source file holds the search and sharing fields under, beside the post's fields.
const SEO_GROUPS = Object.freeze({
  search: { title: 'string', description: 'string', canonical: 'string', noindex: 'boolean', nofollow: 'boolean' },
  sharing: { title: 'string', description: 'string', image: 'image' },
  structured: { schema: 'string' },
});

// The core's fields that hold a text.
const TEXT_KINDS = Object.freeze(['excerpt', 'breadcrumb', 'eyebrow', 'headline', 'subheadline', 'standfirst']);

// A post's fields, as a source file holds them: each by the name its type declares it by, the
// search and sharing fields by their three groups.
function fieldsOf(fields, type, steps, say) {
  const seo = type.fields.some((field) => field.kind === 'seo');
  for (const [name, value] of Object.entries(fields)) {
    const at = [...steps, name];
    const field = type.fields.find((one) => one.name === name && one.kind !== 'seo');
    if (seo && Object.hasOwn(SEO_GROUPS, name)) {
      if (value !== null) shapedOf(value, SEO_GROUPS[name], at, say);
    } else if (!field) say(placeOf(at), 'sourceAnswer.invalidField', { type: type.name });
    else if (value !== null) fieldOf(field, value, at, say);
  }
}

// An object of fixed keys, each of a kind: a text, true or false, or an image, which a source
// brings none of.
function shapedOf(value, keys, steps, say) {
  if (!isObject(value)) {
    say(placeOf(steps), 'sourceAnswer.invalidObject');
    return;
  }
  unknownKeys(value, Object.keys(keys), steps, say);
  for (const [key, kind] of Object.entries(keys)) {
    const one = value[key];
    const at = placeOf([...steps, key]);
    if (one === undefined || one === null) continue;
    if (kind === 'image') say(at, 'sourceAnswer.invalidImage');
    else if (kind === 'boolean' && typeof one !== 'boolean') say(at, 'sourceAnswer.invalidBoolean', { value: shown(one) });
    else if (kind === 'string' && typeof one !== 'string') say(at, 'sourceAnswer.invalidString');
  }
}

function fieldOf(field, value, steps, say) {
  const at = placeOf(steps);
  if (TEXT_KINDS.includes(field.kind)) {
    if (typeof value !== 'string') say(at, 'sourceAnswer.invalidString');
    return;
  }
  switch (field.kind) {
    case 'date':
      return say(at, 'sourceAnswer.invalidFieldDate');
    case 'modified':
      return say(at, 'sourceAnswer.invalidFieldModified');
    case 'image':
      return say(at, 'sourceAnswer.invalidImage');
    case 'teaser':
      return shapedOf(value, { image: 'image', headline: 'string', text: 'string' }, steps, say);
    case 'terms':
      return idsOf(field, value, steps, say);
    case 'document':
      return documentsOf(field, value, steps, say);
    case 'post':
      return idsOf(field, value, steps, say, 'sourceAnswer.invalidPosts');
    case 'meta':
      return metaOf(field, value, at, say);
    default:
      return undefined;
  }
}

// The IDs a field of terms or of the type `post` holds: one, or a list of them, as many as its
// `most`; `shape` the reason a value of another shape is refused with.
function idsOf(field, value, steps, say, shape = 'sourceAnswer.invalidTerms') {
  const ids = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(ids)) {
    say(placeOf(steps), shape);
    return;
  }
  if (Array.isArray(value)) value.forEach((id, index) => filled(id) || say(placeOf([...steps, index]), 'sourceAnswer.invalidText'));
  else if (!filled(value)) say(placeOf(steps), 'sourceAnswer.invalidText');
  if (field.most && ids.length > field.most) say(placeOf(steps), 'sourceAnswer.invalidMost', { count: { number: ids.length }, most: { number: field.most } });
}

// A value of a field of the site's own, of its type, as a column's is (column-types.js).
function metaOf(field, value, at, say) {
  const reason = invalidValue(field.type, value);
  if (reason) say(at, reason, { value: shown(value) });
  else if (field.options && !field.options.includes(value)) say(at, 'sourceAnswer.invalidChoice', { value: shown(value), options: anyOf(field.options) });
}

// Bytes in base64, padded (RFC 4648), as JSON carries a file: some, in whole groups of four
// characters, the last ending in at most two `=`. Checked by its length and one class of
// characters, which a file of any size passes without a regular expression that backtracks.
const isBase64 = (value) => typeof value === 'string' && value !== '' && value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value);

// The first bytes of a file in base64.
const headOf = (base64) => Uint8Array.from(atob(base64.slice(0, 64)), (char) => char.charCodeAt(0));

// A file's name alone, which names no folder and steps out of none: no `/`, no `\` and no `..`.
// The original is named by its bytes' type whatever the name ends in (documentOriginalName()).
const isFileName = (name) => !/[/\\]/.test(name) && !name.includes('..');

// The documents a post's field of kind `document` holds: a list, each { name, title, bytes }.
function documentsOf(field, value, steps, say) {
  if (!Array.isArray(value)) {
    say(placeOf(steps), 'sourceAnswer.invalidList');
    return;
  }
  if (field.most && value.length > field.most) say(placeOf(steps), 'sourceAnswer.invalidMost', { count: { number: value.length }, most: { number: field.most } });
  // A document is the same document while its post gives a file of its name in its field, so each
  // file of a field has a name of its own.
  const names = new Map();
  value.forEach((document, index) => {
    const at = [...steps, index];
    if (!isObject(document)) {
      say(placeOf(at), 'sourceAnswer.invalidObject');
      return;
    }
    unknownKeys(document, ['name', 'title', 'bytes'], at, say);
    if (!filled(document.name)) say(placeOf([...at, 'name']), 'sourceAnswer.invalidText');
    else if (!isFileName(document.name)) say(placeOf([...at, 'name']), 'sourceAnswer.invalidDocumentName');
    else if (names.has(document.name)) say(placeOf([...at, 'name']), 'sourceAnswer.invalidDocumentNameTwice', { name: document.name, at: names.get(document.name) });
    else names.set(document.name, placeOf(at));
    if (!filled(document.title)) say(placeOf([...at, 'title']), 'sourceAnswer.invalidText');
    if (!isBase64(document.bytes)) say(placeOf([...at, 'bytes']), 'sourceAnswer.invalidBase64');
    else if (documentTypeOf(headOf(document.bytes)) === null) say(placeOf([...at, 'bytes']), 'sourceAnswer.invalidDocumentKind');
  });
}

function rowsOf(rows, { source, site }, say) {
  if (!isObject(rows)) {
    say('rows', 'sourceAnswer.invalidObject');
    return;
  }
  for (const [name, change] of Object.entries(rows)) {
    const steps = ['rows', name];
    if (!source.datasets.includes(name)) {
      if (source.datasets.length === 0) say(placeOf(steps), 'sourceAnswer.invalidDatasetNone', { dataset: name });
      else say(placeOf(steps), 'sourceAnswer.invalidDataset', { dataset: name, datasets: anyOf(source.datasets) });
      continue;
    }
    if (!isObject(change)) {
      say(placeOf(steps), 'sourceAnswer.invalidObject');
      continue;
    }
    unknownKeys(change, ['put', 'remove'], steps, say);
    const dataset = site.datasets[name];
    const keys = new Map();
    for (const kind of ['put', 'remove']) {
      const list = change[kind] ?? [];
      if (!Array.isArray(list)) {
        say(placeOf([...steps, kind]), 'sourceAnswer.invalidList');
        continue;
      }
      list.forEach((row, index) => {
        const at = [...steps, kind, index];
        if (!isObject(row)) {
          say(placeOf(at), 'sourceAnswer.invalidObject');
          return;
        }
        const key = kind === 'put' ? rowPut(row, dataset, site.languages, at, say) : rowRemoved(row, dataset, at, say);
        if (key === null) return;
        const before = keys.get(key);
        if (before === undefined) keys.set(key, { kind, at: placeOf(at) });
        else say(placeOf(at), before.kind === kind ? 'sourceAnswer.invalidRowTwice' : 'sourceAnswer.invalidRowBoth', { at: before.at });
      });
    }
  }
}

// A value as a dataset's file reads its cell: a text trimmed, so that a value of spaces is empty and
// two keys that differ in spaces alone are one (readDataset()).
const trimmed = (value) => (typeof value === 'string' ? value.trim() : value);

// A row put, by column name: its key, as text, or null where a value of it does not fit.
function rowPut(row, dataset, languages, steps, say) {
  unknownKeys(row, dataset.columns.map(({ name }) => name), steps, say);
  let fits = true;
  for (const column of dataset.columns) {
    const at = [...steps, column.name];
    const value = trimmed(row[column.name] ?? null);
    if (column.translated && languages.length > 1) {
      if (value === null) {
        if (column.required) languages.forEach(({ locale, tag }) => say(placeOf([...at, locale]), 'sourceAnswer.invalidTranslation', { language: { language: tag } }));
        continue;
      }
      if (!isObject(value)) {
        say(placeOf(at), 'sourceAnswer.invalidObject');
        continue;
      }
      const locales = languages.map(({ locale }) => locale);
      for (const locale of Object.keys(value)) if (!locales.includes(locale)) say(placeOf([...at, locale]), 'sourceAnswer.invalidLocale', { locale });
      for (const { locale, tag } of languages) {
        const one = trimmed(value[locale] ?? null);
        if (one === null || one === '') {
          if (column.required) say(placeOf([...at, locale]), 'sourceAnswer.invalidTranslation', { language: { language: tag } });
        } else cellReason(column, one, [...at, locale], say);
      }
      continue;
    }
    if (value === null || value === '') {
      if (column.required) {
        say(placeOf(at), 'sourceAnswer.invalidRequired');
        if (dataset.key.includes(column.name)) fits = false;
      }
      continue;
    }
    if (!cellReason(column, value, at, say) && dataset.key.includes(column.name)) fits = false;
  }
  return fits ? keyOf(row, dataset) : null;
}

// A row removed, by the values of its key: its key, as text, or null where a value does not fit.
function rowRemoved(row, dataset, steps, say) {
  unknownKeys(row, dataset.key, steps, say);
  let fits = true;
  for (const name of dataset.key) {
    const column = dataset.columns.find((one) => one.name === name);
    const value = trimmed(row[name] ?? null);
    if (value === null || value === '') {
      say(placeOf([...steps, name]), 'sourceAnswer.invalidRequired');
      fits = false;
    } else if (!cellReason(column, value, [...steps, name], say)) fits = false;
  }
  return fits ? keyOf(row, dataset) : null;
}

// Whether a value, trimmed, fits its column, with a reason where it does not: a text on one line,
// as a dataset's file holds it.
function cellReason(column, value, steps, say) {
  const reason = invalidValue(column.type, value);
  if (reason) say(placeOf(steps), reason, { value: shown(value) });
  else if (column.type === 'string' && hasLineBreak(value)) say(placeOf(steps), 'sourceAnswer.invalidLineBreak');
  else return true;
  return false;
}

// A row's key as text, its texts trimmed and its moments as the format writes them, so that one
// moment in two forms is one key, as one text with spaces round it is.
const keyOf = (row, dataset) => JSON.stringify(dataset.key.map((name) => {
  const column = dataset.columns.find((one) => one.name === name);
  return column.type === 'moment' ? momentOf(row[name]) : trimmed(row[name]);
}));
