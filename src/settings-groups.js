// Konzilo's own settings groups: settings the core declares, the same on every
// site, such as search and sharing or feeds, beside the settings a site
// description declares of its own. The core's declaration is
// format/settings-groups.json.
//
// settingsGroups() checks a declaration and gives it in the form the readers
// use; groupsFor() picks the groups that apply to a site, each per-type part
// made one part per post type. settings.json holds a group's values under its
// name.
//
// What an editor reads of a group is the catalogues' (catalogues.js, ADR 0066), each text
// by a name made from where the declaration has it: a group's `settings.<group>.label` and
// `settings.<group>.description`; a setting's or a part's `settings.<group>.<name>.label`,
// a setting's `….help` and a part's `….description` where the catalogue has one; a
// setting of a part's `settings.<group>.<part>.<setting>.label`, and of the part per post
// type `settings.<group>.types.<setting>.label`; and a select's option's
// `settings.<…setting>.options.<option>`, the option's value in lower camelCase,
// `theSummary` for `The summary`. A new setting needs nothing but those texts.

import { CATALOGUES, inCatalogue, INTERFACE_LANGUAGES, isCatalogueText, SOURCE_LANGUAGE } from './catalogues.js';
import { freeze, isObject, onlyKeys as checkedKeys, text } from './checks.js';
import { ownValue } from './format/frontmatter.js';
import { british } from './refusals.js';
import declaration from './format/settings-groups.json' with { type: 'json' };
import { metaLineProblems, metaLineVariables } from './meta-line.js';
import { templateProblems, variablesOf } from './metadata-templates.js';
import { ARTICLE, BUILT_IN_TYPES, CANVAS, followsParts, isArticle, PAGE } from './format/built-in-types.js';
import { POST } from './format/field-kinds.js';
import { fieldName, IDENTITY, IMAGE, ownField, SCHEMA_TYPES, translatedOf } from './site-description.js';

// The kinds of post type a per-type part may be limited to: those with an
// address, whose posts have a page, and those with a date.
const limits = {
  address: (type) => type.address !== null,
  date: (type) => type.fields.some((field) => field.kind === 'date'),
};

// The kinds of post type a setting of a part per post type may have a
// default for: those a part may be limited to, the built-in page, the
// built-in article and a hierarchical type.
const kinds = {
  ...limits,
  page: (type) => type.builtIn === PAGE,
  article: isArticle,
  hierarchical: (type) => type.hierarchical === true,
};

// The kinds of post type a setting of a part per post type may be left out
// for, as it would say nothing for them: the built-in canvas, which is its
// body alone, and a type with a teaser, whose head follows its parts
// (followsParts()).
const exceptions = {
  canvas: (type) => type.builtIn === CANVAS,
  teaser: followsParts,
};

// The key a group's per-type part is kept and written under, which no
// setting of a group may take.
export const TYPES = 'types';

// The default of a text that is the site's title, as settings.json holds it:
// the setting takes it while it has no value of its own, and is left out while
// the site has no title.
export const SITE_TITLE = Object.freeze({ identity: 'title' });

// Whether a setting's default is the site's title.
export function isSiteTitle(value) {
  return isObject(value) && value.identity === SITE_TITLE.identity;
}

// What a group may be repeated for, as `each` names it: each form the site
// description declares, by the form's name and label.
const EACH = ['forms'];

const checked = new WeakSet();
let core;

// The core's own groups, as declared in format/settings-groups.json.
export function coreSettingsGroups() {
  core ??= settingsGroups(declaration);
  return core;
}

// A declaration as declared (the parsed JSON, group name to group) to the
// form the readers use, the groups in the order declared:
//
//   [ { name, label, description, when, unless, settings, parts: [ { name, label, description, settings } ],
//       types: { only, settings } or null, table, each } ]
//
// `label` and `description` are texts by interface language, as a site's own
// label by language is, `{ en, sv }`, from the catalogues, and so is each
// part's and setting's `label`, a part's `description` and a setting's `help`,
// and a select's `optionLabels`, the label of each of its `options` by the
// option. `settings` are the group's settings in the form of a site's own, each with its `default` as settings.json holds it when one is
// declared. `each` names what the group's
// settings are repeated for, `forms`, or is null: such a group has no
// settings, parts or table of its own, but a part with its settings for
// each form the site declares, by the form's name, and applies to every
// site that declares one. `parts` are the group's named parts, each a set of
// settings kept and written under its name, in the order declared, such as
// the start page's templates, with the text the page shows under its label,
// `description`, or null. `types` is the part repeated for each post
// type, limited by `only` to the types with an address or with a date, or
// for every type. `table` lists the named parts the page shows as the first
// rows of one table with the part per post type, a column per setting; null
// when the page shows each part on its own.
// `when` lists the paths into the site description of which one must lead
// to a value for the group to apply to a site; null when the group applies
// to every site. `unless` lists those of which none may, such as `languages`
// for a group a site in several languages is not offered; null for none.
// Throws an Error naming every problem. What it returns it takes back as it
// is.
export function settingsGroups(declared) {
  if (checked.has(declared)) return declared;
  const problems = [];
  const groups = [];
  if (!isObject(declared)) problems.push('the settings groups must be a JSON object of groups by name');
  else for (const [name, group] of Object.entries(declared)) groups.push(groupOf(name, group, name, problems));
  if (problems.length > 0) {
    throw new Error(`the core's settings groups are not valid:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  }
  const result = freeze(groups);
  checked.add(result);
  return result;
}

// The groups that apply to a site: `declared` is its site description as
// declared, which each group's `when` reads, `types` its post types as
// checked and `language` its language, a locale or null. Each
// group's named parts are as declared. Each group's per-type part becomes
// `types`, one part for each post type it is repeated for, in the order the
// site declares them: [ { type, label, settings } ], `label` the type's
// plural, each setting with the default for the kind of type it is
// (`defaultFor`), but one left out for the kind of type it is (`except`), and
// a structured data type with the options and the default of the type's own
// (forType()); a type whose every setting is left out has no part. A default that is a text of the catalogues, `{ text }`,
// which visitors read, is the one in the site's language (ADR 0066), never
// the interface language's; a translated setting's keeps the text's name
// beside it, as `defaults`, from which each of a site's languages takes its
// own (groupsIn()).
//
// A group repeated for each form has no settings of its own (`settings` is
// empty) and `each`, one part for each form the site declares, in its order:
// [ { name, label, settings } ], `name` and `label` the form's, `forms` as
// siteDescription() reads them. Any other group's `each` is null.
export function groupsFor(declared, types, groups, language = null, forms = {}) {
  const inSite = (settings) => settings.map((setting) => (isCatalogueText(setting.default)
    ? { ...setting, default: inCatalogue(setting.default, language), ...(setting.translated ? { defaults: setting.default } : {}) }
    : setting));
  const each = { forms: Object.values(forms).filter((form) => form !== null) };
  const applies = (group) => (group.each === null
    ? (group.when === null || group.when.some((path) => reaches(declared, path.split('.')))) && !(group.unless ?? []).some((path) => reaches(declared, path.split('.')))
    : each[group.each].length > 0);
  return groups.filter(applies).map((group) => ({
    name: group.name,
    label: group.label,
    description: group.description,
    settings: group.each === null ? inSite(group.settings) : [],
    parts: group.parts.map((part) => ({ name: part.name, label: part.label, description: part.description, settings: inSite(part.settings) })),
    types: group.types === null ? null : Object.values(types)
      .filter((type) => type !== null && (group.types.only === null || limits[group.types.only](type)))
      .map((type) => ({ type: type.name, label: type.plural, settings: inSite(forType(group.types.settings, type)) }))
      .filter((part) => part.settings.length > 0),
    table: group.table,
    each: group.each === null ? null : each[group.each].map((item) => ({ name: item.name, label: item.label, settings: inSite(group.settings) })),
  }));
}

// The groups that apply to a site, as groupsFor() gives them, for one of
// the site's languages other than its main one, `locale`: a
// translated setting's default of the catalogues is the one in that
// language, and a setting that is not translated, whose value is the same in
// every language, has the site's title as its default as `title`, the title
// as the main language's settings file holds it, or no default when that has
// none.
export function groupsIn(groups, locale, title) {
  const inLanguageOf = (settings) => settings.map((setting) => {
    if (setting.translated) return setting.defaults ? { ...setting, default: inCatalogue(setting.defaults, locale) } : setting;
    if (!isSiteTitle(setting.default)) return setting;
    const { default: _, ...rest } = setting;
    return title === undefined ? rest : { ...rest, default: title };
  });
  return groups.map((group) => ({
    ...group,
    settings: inLanguageOf(group.settings),
    parts: group.parts.map((part) => ({ ...part, settings: inLanguageOf(part.settings) })),
    types: group.types === null ? null : group.types.map((part) => ({ ...part, settings: inLanguageOf(part.settings) })),
    each: group.each === null ? null : group.each.map((item) => ({ ...item, settings: inLanguageOf(item.settings) })),
  }));
}

// A part per post type's settings for one type: those left out for the kind
// of type it is (`except`) are not there; each with a default for the kind of
// type it is, by the order its `defaultFor` gives them, takes it in place of
// its `default`; and a structured data type offers the type's own, its
// default the first of them.
function forType(settings, type) {
  return settings.filter((setting) => setting.except === undefined || !exceptions[setting.except](type)).map(({ defaultFor, except: _except, ...setting }) => {
    if (setting.structuredDataTypes) return { ...setting, options: [...type.structuredDataTypes], default: type.structuredDataTypes[0] };
    if (defaultFor === undefined) return setting;
    const { default: _, ...rest } = setting;
    const given = defaultForType({ ...setting, defaultFor }, type);
    return given === undefined ? rest : { ...rest, default: given };
  });
}

// A setting's default for a post type, as declared or read: the one for the
// kind of type it is, by the order its `defaultFor` gives them, else its
// `default`, or none.
function defaultForType(setting, type) {
  const kind = Object.keys(setting.defaultFor ?? {}).find((found) => kinds[found](type));
  return kind === undefined ? setting.default : setting.defaultFor[kind];
}

// Whether a path leads to a value in the description as declared: `*`
// stands for every key, a name in a list for that item of it, and false and
// null are no value.
function reaches(value, [first, ...rest]) {
  if (first === undefined) return value !== undefined && value !== null && value !== false;
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value) && first !== '*') return value.includes(first) && reaches(first, rest);
  const inner = first === '*' ? Object.values(value) : Object.hasOwn(value, first) ? [value[first]] : [];
  return inner.some((found) => reaches(found, rest));
}

// What names the declaration in a problem with its keys.
const WHOLE = 'the core\'s settings groups';

function groupOf(name, group, path, problems) {
  if (!/^[a-z][a-zA-Z0-9]*$/.test(name)) {
    problems.push(`${path}: a group's name must be letters and digits in lowercase camelCase, starting with a lowercase letter`);
  } else if (IDENTITY.includes(name)) {
    problems.push(`${path}: ${name} is where the site settings hold the site's ${name}; give the group another name`);
  }
  if (!isObject(group)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  const named = `${TEXTS}.${name}`;
  onlyKeys(withoutTexts(group, ['label', 'description'], path, named, problems), ['when', 'unless', 'table', 'settings', 'parts', 'types', 'each'], path, problems);
  const each = group.each === undefined ? null : group.each;
  if (each !== null && !EACH.includes(each)) {
    problems.push(`${path}.each: must be ${EACH.join(' or ')}, the declarations the group is repeated for`);
  }
  const repeated = each !== null && EACH.includes(each);
  if (repeated) {
    for (const key of ['when', 'unless']) {
      if (group[key] !== undefined) problems.push(`${path}.${key}: a group repeated for each form applies to every site that declares one`);
    }
    for (const key of ['parts', 'types', 'table']) {
      if (group[key] !== undefined) problems.push(`${path}.${key}: a group repeated for each form has its settings alone`);
    }
  }
  const result = {
    name,
    label: textsOf(`${named}.label`, path, problems),
    description: textsOf(`${named}.description`, path, problems),
    when: repeated ? null : whenOf(group.when, `${path}.when`, problems),
    unless: repeated ? null : whenOf(group.unless, `${path}.unless`, problems),
    settings: group.settings === undefined ? [] : settingsOf(group.settings, `${path}.settings`, problems, repeated ? 'each' : 'group', named),
    each: repeated ? each : null,
  };
  result.parts = group.parts === undefined || repeated ? [] : partsOf(group.parts, result.settings, `${path}.parts`, problems, named);
  result.types = group.types === undefined || repeated ? null : typesOf(group.types, `${path}.types`, problems, named);
  result.table = group.table === undefined || repeated ? null : tableOf(group.table, result, `${path}.table`, problems);
  if (group.settings === undefined && group.parts === undefined && group.types === undefined) {
    problems.push(`${path}: must declare settings, parts, a part per post type or more than one of them`);
  }
  return result;
}

// The paths into the site description of which one must lead to a value
// for the group to apply, or null for a group that applies to every site.
function whenOf(when, path, problems) {
  if (when === undefined) return null;
  const pattern = /^([A-Za-z0-9_/-]+|\*)(\.([A-Za-z0-9_/-]+|\*))*$/;
  if (!Array.isArray(when) || when.length === 0 || !when.every((found) => typeof found === 'string' && pattern.test(found))) {
    problems.push(`${path}: must list paths into the site description, each of names or * joined by dots, such as "types.*.feed"`);
    return null;
  }
  return [...when];
}

// The named parts the page shows as the first rows of one table with the
// part per post type, a row per part and per type and a column per setting:
// each part declares the same yes-or-no settings as the part per post type,
// in the same order.
function tableOf(table, group, path, problems) {
  if (!Array.isArray(table) || !table.every((name) => typeof name === 'string') || new Set(table).size !== table.length) {
    problems.push(`${path}: must list the names of the group's parts that are rows of the table, each once`);
    return null;
  }
  if (group.types === null) {
    problems.push(`${path}: a table is the part per post type's, so the group must declare one`);
    return null;
  }
  const columns = group.types.settings.map((setting) => setting.name).join();
  if (group.types.settings.some((setting) => setting.type !== 'boolean')) {
    problems.push(`${path}: a table shows only yes-or-no settings, which the part per post type's must all be`);
  }
  for (const name of table) {
    const part = group.parts.find((found) => found.name === name);
    if (!part) problems.push(`${path}: ${name} is not one of the group's parts`);
    else if (part.settings.map((setting) => setting.name).join() !== columns || part.settings.some((setting) => setting.type !== 'boolean')) {
      problems.push(`${path}: ${name} must declare the settings of the part per post type, in its order, to be a row of its table`);
    }
  }
  return [...table];
}

// A group's named parts, each a set of settings kept and written under its
// name beside the group's own settings, which no part's name may take, and
// optionally a description, which the page shows under the part's label.
// `named` is where the group's texts are in the catalogues.
function partsOf(parts, settings, path, problems, named) {
  if (!isObject(parts)) {
    problems.push(`${path}: must be an object`);
    return [];
  }
  const result = [];
  for (const [name, part] of Object.entries(parts)) {
    const at = `${path}.${name}`;
    if (!fieldName(name, at, problems)) continue;
    if (name === TYPES) {
      problems.push(`${at}: is where a group keeps its part per post type; give the part another name`);
      continue;
    }
    if (settings.some((setting) => setting.name === name)) {
      problems.push(`${at}: is also the name of one of the group's settings; give the part another name`);
      continue;
    }
    if (!isObject(part)) {
      problems.push(`${at}: must be an object`);
      continue;
    }
    const own = `${named}.${name}`;
    onlyKeys(withoutTexts(part, ['label', 'description'], at, own, problems), ['settings'], at, problems);
    result.push({
      name,
      label: textsOf(`${own}.label`, at, problems),
      description: textsOf(`${own}.description`, at, problems, false),
      settings: settingsOf(part.settings, `${at}.settings`, problems, 'part', own),
    });
  }
  return result;
}

// A group's part per post type: the settings each type gets, and the kind
// of type it is limited to, or null for every type.
function typesOf(types, path, problems, named) {
  if (!isObject(types)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  onlyKeys(types, ['only', 'settings'], path, problems);
  if (types.only !== undefined && !Object.hasOwn(limits, types.only)) {
    problems.push(`${path}.only: must be ${Object.keys(limits).join(' or ')}, the post types the part is limited to`);
  }
  return { only: types.only ?? null, settings: settingsOf(types.settings, `${path}.settings`, problems, 'types', `${named}.${TYPES}`) };
}

// A group's settings, `where` it declares them: among its own (`group`),
// in a named part (`part`), in its part per post type (`types`) or in a
// group repeated for each form (`each`); a part must declare at least one.
// `named` is where they are declared, as their texts' names in the catalogues
// begin, such as `settings.search.home`.
function settingsOf(settings, path, problems, where, named) {
  const inPart = where !== 'group';
  if (!isObject(settings) || (inPart && Object.keys(settings).length === 0)) {
    problems.push(`${path}: must be an object${inPart ? ' that declares at least one' : ''}`);
    return [];
  }
  const result = [];
  for (const [name, setting] of Object.entries(settings)) {
    const read = settingOf(name, setting, `${path}.${name}`, problems, where, `${named}.${name}`);
    if (!read) continue;
    if (read.requires !== undefined) requiredBy(read, result, `${path}.${name}.requires`, problems);
    result.push(read);
  }
  return result;
}

// A yes-or-no setting that requires another, declared before it among the
// same settings, which is off wherever that one is off.
function requiredBy(read, before, path, problems) {
  const required = before.find((setting) => setting.name === read.requires);
  if (typeof read.requires !== 'string' || !required) {
    problems.push(`${path}: must name a setting declared before it, among the same settings`);
    delete read.requires;
  } else if (read.type !== 'boolean' || required.type !== 'boolean') {
    problems.push(`${path}: only a yes-or-no setting requires another, which must be one too`);
    delete read.requires;
  }
}

// A group's setting: in the form of a site's own, with its default, which
// must be a value of its type that the site publishes as it is declared; and in
// a part per post type, the default for the types with an address or a
// date, for the built-in page or article, or for a hierarchical type, `defaultFor`, which such a type takes
// in place of `default`, a setting without `default` having none for the others. A text
// may be a metadata template (`template`,
// metadata-templates.js), whose default names only the variables every site
// knows, and in a part per post type every type; a text of a part per post type may be a
// meta line's format (`metaLine`, meta-line.js), whose defaults name only the variables
// every type of their kind has; a text shown as a text area
// may hold regular expressions, one per line (`patterns`, ai-visibility.js), a setting of a
// part per post type may be left out for a kind of type, for which it would say nothing
// (`except`, the built-in `canvas` or a type with a `teaser`),
// and a text shown as text may declare its form (`format`, formatOf()). A select
// of a part per post type of every structured data type the core knows may be
// its type's (`structuredDataTypes`), which offers each type those it offers,
// its default the first of them, and declares no default of its own.
// A text whose default has changed may list the defaults it once had
// (`formerDefaults`), which a value kept that is one of them is taken as no
// value, so that the default it has now reaches a site that saved one it
// had then. A number may have a least value (`min`) and a greatest (`max`),
// which its default and every value kept must keep within. A yes-or-no setting may require another
// (`requires`, checked by settingsOf()), any setting may have a help text
// the page shows with its control (`help`, from the catalogues, as its label
// and its options' labels are, below `named`). A text a visitor reads
// is `translated`, as a site's own setting may be
// (translatedOf()): on a site in several languages it has a value in each.
function settingOf(name, setting, path, problems, where, named) {
  if (!fieldName(name, path, problems)) return null;
  if (name === TYPES) {
    problems.push(`${path}: is where a group keeps its part per post type; give the setting another name`);
    return null;
  }
  if (!isObject(setting)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  const { default: given, formerDefaults, defaultFor, except, template, metaLine, requires, patterns, format, translated, min, max, structuredDataTypes, ...declared } = setting;
  // A label the catalogues lack is a problem already, so the field is read with its name.
  const label = textsOf(`${named}.label`, path, problems);
  const read = ownField(name, { ...withoutTexts(declared, ['label', 'help'], path, named, problems), label: label ?? name }, path, problems, WHOLE);
  if (read.options) read.optionLabels = optionLabelsOf(read.options, `${path}.options`, `${named}.options`, problems);
  for (const [key, bound, what] of [['min', min, 'a least value'], ['max', max, 'a greatest value']]) {
    if (bound === undefined) continue;
    if (read.type !== 'integer' && read.type !== 'number') problems.push(`${path}.${key}: only a number has ${what}`);
    else if (read.type === 'integer' ? !Number.isSafeInteger(bound) : typeof bound !== 'number' || !Number.isFinite(bound)) problems.push(`${path}.${key}: must be ${expected[read.type]}`);
    else read[key] = bound;
  }
  if (read.min !== undefined && read.max !== undefined && read.min > read.max) problems.push(`${path}.max: must not be below its least value, ${read.min}`);
  if (translatedOf(translated, read, path, problems)) read.translated = true;
  const help = textsOf(`${named}.help`, path, problems, false);
  if (help !== null) read.help = help;
  if (requires !== undefined) read.requires = requires;
  if (patterns !== undefined) {
    if (patterns !== true) problems.push(`${path}.patterns: must be true, or left out`);
    else if (read.type !== 'string' || read.control !== 'textarea') problems.push(`${path}.patterns: only a text shown as a text area holds patterns, one per line`);
    else read.patterns = true;
  }
  if (format !== undefined) {
    const form = formatOf(format, `${path}.format`, problems);
    if (read.type !== 'string' || read.control !== 'text' || read.patterns || template !== undefined) problems.push(`${path}.format: only a text shown as text, which is neither a template nor patterns, has a form`);
    else if (form) read.format = form;
  }
  if (template !== undefined) {
    if (template !== true) problems.push(`${path}.template: must be true, or left out`);
    else if (read.type !== 'string' || !textControls.includes(read.control)) problems.push(`${path}.template: only a text shown as text or a text area is a template`);
    else read.template = true;
  }
  if (metaLine !== undefined) {
    if (metaLine !== true) problems.push(`${path}.metaLine: must be true, or left out`);
    else if (where !== 'types') problems.push(`${path}.metaLine: only a setting of a part per post type is a meta line's format`);
    else if (read.type !== 'string' || !textControls.includes(read.control) || read.template) problems.push(`${path}.metaLine: only a text shown as text or a text area, which is no template, is a meta line's format`);
    else read.metaLine = true;
  }
  if (except !== undefined) {
    if (where !== 'types') problems.push(`${path}.except: only a setting of a part per post type is left out for a kind of type`);
    else if (!Object.hasOwn(exceptions, except)) problems.push(`${path}.except: must be ${Object.keys(exceptions).join(' or ')}, the post types the setting is left out for`);
    else read.except = except;
  }
  if (structuredDataTypes !== undefined) {
    if (structuredDataTypes !== true) problems.push(`${path}.structuredDataTypes: must be true, or left out`);
    else if (where !== 'types') problems.push(`${path}.structuredDataTypes: only a setting of a part per post type is its type's structured data type`);
    else if (read.control !== 'select' || [...(read.options ?? [])].sort().join() !== [...SCHEMA_TYPES].sort().join()) problems.push(`${path}.structuredDataTypes: only a select of every structured data type the core knows is a type's structured data type`);
    else if (given !== undefined || defaultFor !== undefined) problems.push(`${path}.structuredDataTypes: a type's structured data type has its type's default, the first it offers, and declares none`);
    else read.structuredDataTypes = true;
  }
  defaultsOf(read, given, path, problems);
  if (formerDefaults !== undefined) {
    if (read.type !== 'string') problems.push(`${path}.formerDefaults: only a text has former defaults`);
    else if (!Array.isArray(formerDefaults) || !formerDefaults.every((text) => typeof text === 'string' && text.trim() !== '')) problems.push(`${path}.formerDefaults: must be a list of the texts the setting once had as its default`);
    else read.formerDefaults = formerDefaults.map((text) => text.trim());
  }
  if (defaultFor !== undefined) read.defaultFor = defaultsFor(read, defaultFor, where, path, problems);
  if (read.template && read.default !== undefined) {
    const variables = variablesOf(where === 'types' ? ANY_TYPE : null);
    for (const [language, text] of Object.entries(textsByLanguage(read.default))) {
      for (const problem of templateProblems(text, variables)) problems.push(`${path}.default${language ? `.${language}` : ''}: ${british(problem)}`);
    }
  }
  if (read.metaLine) {
    const defaults = [['default', read.default, ANY_TYPE], ...Object.entries(read.defaultFor ?? {}).map(([kind, value]) => [`defaultFor.${kind}`, value, KIND_TYPES[kind] ?? ANY_TYPE])];
    for (const [at, value, type] of defaults.filter(([, value]) => value !== undefined)) {
      for (const [language, text] of Object.entries(textsByLanguage(value))) {
        for (const problem of metaLineProblems(text, metaLineVariables(type))) problems.push(`${path}.${at}${language ? `.${language}` : ''}: ${british(problem)}`);
      }
    }
  }
  return read;
}

// A default's texts by language: one text by no language, a text of the catalogues in
// each of their languages, and none for the site's title.
function textsByLanguage(value) {
  if (typeof value === 'string') return { '': value };
  return isSiteTitle(value) ? {} : inEachCatalogue(value);
}

// A post type of each kind a default may be for, as the site description reads one, whose
// meta line's variables every type of the kind has: a type with a date its date, and the
// built-in page and article their fields'.
const builtInLike = (name) => Object.freeze({ builtIn: name, fields: Object.keys(BUILT_IN_TYPES[name].fields).map((kind) => ({ kind })) });
const KIND_TYPES = Object.freeze({ date: Object.freeze({ fields: [{ kind: 'date' }] }), page: builtInLike(PAGE), article: builtInLike(ARTICLE) });

// Where the catalogues hold the settings groups' texts, as their names begin.
const TEXTS = 'settings';

// A text of the settings groups in each interface language, as the catalogues give
// it by its name, `{ en, sv }`, or null where the source has no text by that name,
// a problem when the text is `required`. A settings text has nothing to fill in: a
// word in braces in one, such as {service}, is what an Admin writes, so each is
// read as written.
function textsOf(name, path, problems, required = true) {
  if (!Object.hasOwn(CATALOGUES[SOURCE_LANGUAGE], name)) {
    if (required) problems.push(`${path}: the core's catalogues have no text ${name}, which each must give`);
    return null;
  }
  return Object.fromEntries(INTERFACE_LANGUAGES.map((language) => [language, CATALOGUES[language][name] ?? CATALOGUES[SOURCE_LANGUAGE][name]]));
}

// A part of the declaration without the texts an editor reads, `keys`, which
// the catalogues hold instead: each one given here is a problem naming its
// place there, below `named`.
function withoutTexts(declared, keys, path, named, problems) {
  const rest = { ...declared };
  for (const key of keys) {
    if (rest[key] !== undefined) problems.push(`${path}.${key}: is a text an editor reads, which the core's catalogues hold, as ${named}.${key}`);
    delete rest[key];
  }
  return rest;
}

// A select's label of each option, by the option, from the catalogues, where
// each is named after the option's value in lower camelCase, below `named`.
function optionLabelsOf(options, path, named, problems) {
  const labels = {};
  const names = new Set();
  for (const option of options) {
    const words = option.split(/[^A-Za-z0-9]+/).filter(Boolean);
    const name = words.map((word, i) => (i === 0 ? word[0].toLowerCase() : word[0].toUpperCase()) + word.slice(1)).join('');
    if (!/^[a-z][a-zA-Z0-9]*$/.test(name) || names.has(name)) {
      problems.push(`${path}: ${JSON.stringify(option)} gives no name of its own for its label in the catalogues, which must be its words in lower camelCase, starting with a letter`);
      continue;
    }
    names.add(name);
    labels[option] = textsOf(`${named}.${name}`, path, problems);
  }
  return labels;
}

// The form a text must have, `{ pattern, refusal }`: a regular expression
// of the whole value, from ^ to $, read with the u flag, and the name in the
// catalogues of the refusal of a value without that form, which names the
// setting, such as `refusal.format-matomo-container`. The value is matched
// with its ends trimmed; an empty value has no form to check.
function formatOf(format, path, problems) {
  if (!isObject(format)) {
    problems.push(`${path}: must be { "pattern": …, "refusal": … }`);
    return null;
  }
  onlyKeys(format, ['pattern', 'refusal'], path, problems);
  const { pattern, refusal } = format;
  let compiled = null;
  if (typeof pattern !== 'string' || !pattern.startsWith('^') || !pattern.endsWith('$') || pattern.includes('\x01')) {
    problems.push(`${path}.pattern: must be a regular expression of the whole value, from ^ to $`);
  } else {
    try {
      compiled = new RegExp(pattern, 'u');
    } catch (error) {
      problems.push(`${path}.pattern: is not a regular expression: ${error.message}`);
    }
  }
  if (typeof refusal !== 'string' || !/^refusal\.[a-z][a-z0-9-]*$/.test(refusal)) problems.push(`${path}.refusal: must name a refusal in the catalogues, refusal.…`);
  return compiled && typeof refusal === 'string' ? Object.freeze({ pattern, refusal }) : null;
}

// A post type that declares no field, whose variables every type knows.
const ANY_TYPE = Object.freeze({ label: 'its label', fields: [] });

// A text of the catalogues, `{ text }`, in each of their languages, by language.
const inEachCatalogue = (value) => Object.fromEntries(INTERFACE_LANGUAGES.map((language) => [language, inCatalogue(value, language)]));

// A setting's default into `read`, as declared: one value, or a text of the
// catalogues by its name, `{ "text": "site.…" }`, which visitors read in the
// content's language (ADR 0066).
function defaultsOf(read, given, path, problems) {
  if (given !== undefined && read.type === POST) {
    problems.push(`${path}.default: a choice of a post has no default, since no post is on every site`);
    return;
  }
  if (given !== undefined && read.type === IMAGE) {
    problems.push(`${path}.default: an image has no default, since no image is on every site`);
    return;
  }
  if (given === undefined || !Object.hasOwn(defaultTexts, read.type)) return;
  if (read.type === 'string' && isObject(given) && Object.hasOwn(given, 'identity')) {
    if (!textControls.includes(read.control)) {
      problems.push(`${path}.default: only a text shown as text or a text area has the site's title as its default`);
    } else if (!isSiteTitle(given) || Object.keys(given).length !== 1) {
      problems.push(`${path}.default: the only part of the site's identity a default can be is its title, { "identity": "title" }`);
    } else {
      read.default = SITE_TITLE;
    }
    return;
  }
  const value = read.type === 'string' && isObject(given) ? catalogueDefault(given, read, `${path}.default`, problems) : defaultOf(given, read, `${path}.default`, problems);
  if (value !== undefined) read.default = value;
}

// A text's default that is a text of the catalogues, `{ "text": "site.…" }`, which each of
// their languages gives; undefined, with the problem, where it is not one.
function catalogueDefault(given, read, path, problems) {
  if (!textControls.includes(read.control)) {
    problems.push(`${path}: only a text shown as text or a text area has a text of the catalogues as its default`);
  } else if (!isCatalogueText(given) || Object.keys(given).length !== 1) {
    problems.push(`${path}: must name a text of the catalogues, as { "text": "site.…" }`);
  } else if (!Object.hasOwn(CATALOGUES[SOURCE_LANGUAGE], given.text)) {
    problems.push(`${path}: names ${given.text}, which is no text of the catalogues`);
  } else {
    const each = Object.entries(inEachCatalogue(given)).map(([language, value]) => defaultOf(value, read, `${path} (${given.text} in ${language})`, problems));
    if (!each.includes(undefined)) return Object.freeze({ text: given.text });
  }
  return undefined;
}

// The defaults of a setting of a part per post type for the types of a kind,
// by that kind, each a value or, for a text, a text of the catalogues; the others take its
// `default`, or have none.
function defaultsFor(read, defaultFor, where, path, problems) {
  const at = `${path}.defaultFor`;
  if (where !== 'types') {
    problems.push(`${at}: only a setting of a part per post type has a default for some types`);
    return undefined;
  }
  if (!isObject(defaultFor)) {
    problems.push(`${at}: must be an object of a default by the types it is for, ${listed(kinds)}`);
    return undefined;
  }
  const result = {};
  for (const [kind, value] of Object.entries(defaultFor)) {
    if (!Object.hasOwn(kinds, kind)) {
      problems.push(`${at}.${kind}: must be ${listed(kinds)}, the types the default is for`);
      continue;
    }
    const typed = read.type === 'string' && isObject(value) ? catalogueDefault(value, read, `${at}.${kind}`, problems) : defaultOf(value, read, `${at}.${kind}`, problems);
    if (typed !== undefined) result[kind] = typed;
  }
  return result;
}

// The controls a text with a default in each language may be shown with.
const textControls = ['text', 'textarea'];

// A default of a setting as read, which must be a value of its type that the
// site publishes as it is declared; undefined, with the problem, when it is
// not.
function defaultOf(given, read, path, problems) {
  const stored = defaultTexts[read.type](given);
  if (stored === undefined) {
    problems.push(`${path}: must be ${expected[read.type]}`);
    return undefined;
  }
  const published = ownValue(stored, read);
  if (published.reason) {
    problems.push(`${path}: ${british(published.reason)}`);
    return undefined;
  }
  if (published.value === undefined) {
    problems.push(`${path}: must not be empty`);
    return undefined;
  }
  const value = published.value instanceof Date ? published.yaml : published.value;
  const outside = rangeProblem(value, read);
  if (outside !== null) {
    problems.push(`${path}: ${british(outside)}`);
    return undefined;
  }
  if (value === given) return value;
  problems.push(`${path}: must be what the site publishes of it, ${JSON.stringify(value)}`);
  return undefined;
}

// Why a number is outside the values its setting takes, below its least (`min`) or above its
// greatest (`max`), or null when it is within them, or the setting takes any.
export function rangeProblem(value, { type, min, max }) {
  if (typeof value !== 'number') return null;
  const kind = { name: type === 'integer' ? 'about.kind-integer' : 'about.kind-number' };
  if (min !== undefined && value < min) return { name: 'refusal.value-least', values: { value, kind, min } };
  if (max !== undefined && value > max) return { name: 'refusal.value-most', values: { value, kind, max } };
  return null;
}

// A default as text, read as a kept value is; undefined when it is not of its setting's
// type.
const defaultTexts = {
  string: (value) => (typeof value === 'string' ? value : undefined),
  number: (value) => (typeof value === 'number' ? String(value) : undefined),
  integer: (value) => (Number.isSafeInteger(value) ? String(value) : undefined),
  boolean: (value) => (typeof value === 'boolean' ? (value ? '1' : '') : undefined),
  date: (value) => (typeof value === 'string' ? value : undefined),
};

const expected = {
  string: 'a string',
  number: 'a number',
  integer: 'a whole number',
  boolean: 'true or false',
  date: 'a day, "YYYY-MM-DD"',
};

// The keys of an object, as words: `a`, `a or b`, `a, b or c`.
function listed(object) {
  const keys = Object.keys(object);
  return keys.length === 1 ? keys[0] : `${keys.slice(0, -1).join(', ')} or ${keys.at(-1)}`;
}

function onlyKeys(object, allowed, path, problems) {
  checkedKeys(object, allowed, path, problems, WHOLE);
}
