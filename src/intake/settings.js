// The site settings' published file: every setting that applies, typed, each with its
// value or default, since the source holds only what differs from a default and the
// published side says what the site does. A site's own settings in the order declared,
// and each of the core's groups. Refused whole, naming each setting by its path, and
// the last file stays.

import { isObject } from '../checks.js';
import { ownValue } from '../format/frontmatter.js';
import { START_PAGE } from '../format/start-page.js';
import { metaLineProblems, metaLineVariables } from '../meta-line.js';
import { templateProblems, variablesOf } from '../metadata-templates.js';
import { groupsIn, isSiteTitle, rangeProblem, TYPES } from '../settings-groups.js';
import { POST } from '../format/field-kinds.js';
import { IDENTITY, IMAGE, INSERT, SCHEMA_TYPES } from '../site-description.js';
import { notOffered, say, undeclaredIn } from './words.js';

const NOT_FOUND = 'notFound';
const LEGAL_PAGES = 'legalPages';

// The groups chosenIn() reads a choice of a post from, on every site.
const CHOSEN = [LEGAL_PAGES, NOT_FOUND, START_PAGE];

// What a value of a text setting must also hold to. `variables`: those a metadata
// template and a meta line's format may name where the setting is.
function textProblem(setting, value, variables) {
  if (setting.format && !new RegExp(setting.format.pattern, 'u').test(value.trim())) return say(setting.format.refusal, { setting: setting.name });
  if (setting.patterns) {
    for (const line of value.split(/\r\n|\r|\n/).map((one) => one.trim()).filter(Boolean)) {
      try {
        new RegExp(line, 'iu');
      } catch {
        return say('refusal.setting-pattern', { line });
      }
    }
  }
  if (setting.template) {
    const [problem] = templateProblems(value, variables.template);
    if (problem) return problem;
  }
  if (setting.metaLine) {
    const [problem] = metaLineProblems(value, variables.metaLine);
    if (problem) return problem;
  }
  return null;
}

// One value of a plain type: { value } or { reason }; {} for none.
function plainValue(setting, stored, variables) {
  if (typeof stored === 'object' && stored !== null) return { reason: say('refusal.setting-shape') };
  const read = ownValue(stored === undefined || stored === null ? '' : String(stored), setting);
  if (read.reason) return { reason: read.reason };
  if (read.value === undefined) return {};
  const value = read.value instanceof Date ? read.yaml : read.value;
  const outside = rangeProblem(value, setting);
  if (outside) return { reason: outside };
  if (typeof value === 'string') {
    const problem = textProblem(setting, value, variables);
    if (problem) return { reason: problem };
  }
  return { value };
}

// The settings of `declared` from `stored`, into `into`. Each problem and warning names
// the setting's path, `search.types.post.title`.
function readSettings(declared, stored, path, into, context) {
  const given = isObject(stored) ? stored : {};
  for (const setting of declared) {
    const at = `${path}${setting.name}`;
    const raw = localised(given[setting.name], setting, context);
    const read = settingValue(setting, raw, at, context);
    if (read.reason) context.problems.push({ setting: at, reason: read.reason });
    else if (read.value !== undefined) into[setting.name] = read.value;
    if (read.warning) context.warnings.push({ setting: at, reason: read.warning });
  }
  for (const setting of declared) {
    if (setting.requires && into[setting.requires] === false && into[setting.name] === true) into[setting.name] = false;
  }
}

// A translated setting's value in the language at hand: a site in several keeps one
// value per locale.
function localised(value, setting, { language, several }) {
  return several && setting.translated && isObject(value) ? value[language.locale] : value;
}

function settingValue(setting, raw, at, context) {
  const empty = raw === undefined || raw === null || raw === '';
  if (setting.type === POST) {
    if (empty) return {};
    return context.choice(raw, at);
  }
  if (setting.type === INSERT) {
    if (empty) return {};
    return context.insert(raw, at, setting);
  }
  if (setting.type === IMAGE) {
    if (empty) return setting.required ? { reason: say('refusal.setting-required') } : {};
    return context.image(raw);
  }
  // An empty yes-or-no is a no, which a default must not turn into a yes. A text that is
  // a default the setting once had is none, so that the default it has now reaches it.
  const unset = raw === undefined || raw === null || (setting.type !== 'boolean' && typeof raw === 'string' && (raw.trim() === '' || (setting.formerDefaults ?? []).includes(raw.trim())));
  if (unset) {
    if (setting.default !== undefined) {
      if (isSiteTitle(setting.default)) return context.title === undefined ? {} : { value: context.title };
      return { value: setting.default };
    }
    if (setting.required) return { reason: say('refusal.setting-required') };
    return setting.type === 'boolean' ? { value: false } : {};
  }
  if (setting.structuredDataTypes) {
    const named = typeof raw === 'string' ? raw.trim() : raw;
    if (SCHEMA_TYPES.includes(named) && !setting.options.includes(named)) return { value: setting.default, warning: notOffered(named, context.type) };
  }
  return plainValue(setting, raw, context.variables);
}

// A site's identity: its title, logo, logo for a dark background and icon, each only when set. The
// two logos are one mark, of which a page shows one at a time, so the second has the first's alt text.
function identity(source, into, context) {
  const { title, logo, logoDark, icon } = source;
  const own = isObject(title) ? title[context.language?.locale] : title;
  if (own !== undefined && own !== null && own !== '') {
    if (typeof own !== 'string') context.problems.push({ setting: 'title', reason: say('refusal.setting-shape') });
    else into.title = own.trim();
  }
  if (logo) {
    const read = context.image(logo, { stem: 'logo' });
    if (read.reason) context.problems.push({ setting: 'logo', reason: read.reason });
    else into.logo = read.value;
    if (read.warning) context.warnings.push({ setting: 'logo', reason: read.warning });
  }
  if (logoDark) {
    const read = context.image(logoDark, { stem: 'logo-dark' });
    if (read.reason) context.problems.push({ setting: 'logoDark', reason: read.reason });
    else into.logoDark = { src: read.value.src };
    if (read.warning) context.warnings.push({ setting: 'logoDark', reason: read.warning });
  }
  if (icon) {
    const read = context.image(icon, { stem: 'site-icon', icon: true });
    if (read.reason) context.problems.push({ setting: 'icon', reason: read.reason });
    else into.icon = { src: read.value.src };
  }
}

// One language's settings: { values, problems, warnings }. `hands`: `choice(id, path)`,
// `insert(id, path, setting)` and `image(value, { stem, icon })`, each { value, warning } or
// { reason }, and
// `title`, the main language's title, for a language without its own.
export function settingsFor(site, source, language, hands) {
  const main = language === null || language.main;
  const context = { ...hands, language, several: site.languages.length > 1, problems: [], warnings: [], variables: { template: variablesOf(null), metaLine: [] } };
  const values = {};
  identity(source, values, context);
  context.title = values.title ?? hands.title;
  readSettings(site.settings, source, '', values, context);
  const applied = main ? site.groups : groupsIn(site.groups, language.locale, hands.title);
  for (const group of applied) {
    if (group.name === NOT_FOUND || group.name === START_PAGE) continue;
    const stored = isObject(source[group.name]) ? source[group.name] : {};
    const into = {};
    const path = `${group.name}.`;
    readSettings(group.settings, stored, path, into, context);
    for (const part of group.parts) {
      into[part.name] = {};
      readSettings(part.settings, stored[part.name], `${path}${part.name}.`, into[part.name], context);
    }
    for (const item of group.each ?? []) {
      into[item.name] = {};
      readSettings(item.settings, stored[item.name], `${path}${item.name}.`, into[item.name], context);
    }
    if (group.types !== null) {
      into[TYPES] = {};
      for (const part of group.types) {
        into[TYPES][part.type] = {};
        const type = site.types[part.type];
        const variables = { template: variablesOf(type), metaLine: metaLineVariables(type) };
        readSettings(part.settings, stored[TYPES]?.[part.type], `${path}${TYPES}.${part.type}.`, into[TYPES][part.type], { ...context, variables, type });
      }
    }
    values[group.name] = into;
  }
  return { values, problems: context.problems, warnings: context.warnings };
}

// A warning for each key of the settings' source `source` that no setting declares, each
// { setting, reason }, the setting the path of the group or part it is in, none at the file's top:
// the site's identity and its own settings, each group of the core's that applies, its settings,
// its parts, its part per type and the types in it, and its part for each form (ADR 0027), and the
// groups whose choices of a post chosenIn() reads whether or not they apply, which say so
// themselves where they do not. A setting's value, such as an image or a translated text by
// locale, is the setting's to read.
export function undeclaredSettings(site, source) {
  const names = (settings) => settings.map((setting) => setting.name);
  const warnings = [];
  const check = (given, keys, setting) => {
    for (const warning of undeclaredIn(given, new Set(keys), setting === undefined ? {} : { setting })) warnings.push(warning);
  };
  check(source, [...IDENTITY, ...names(site.settings), ...site.groups.map((group) => group.name), ...CHOSEN]);
  for (const group of site.groups) {
    const stored = source?.[group.name];
    const inside = (part) => (isObject(stored) ? stored[part] : undefined);
    check(stored, [...names(group.settings), ...group.parts.map((part) => part.name), ...(group.types === null ? [] : [TYPES]), ...(group.each ?? []).map((item) => item.name)], group.name);
    for (const part of [...group.parts, ...(group.each ?? [])]) check(inside(part.name), names(part.settings), `${group.name}.${part.name}`);
    if (group.types === null) continue;
    check(inside(TYPES), group.types.map((part) => part.type), `${group.name}.${TYPES}`);
    for (const part of group.types) check(inside(TYPES)?.[part.type], names(part.settings), `${group.name}.${TYPES}.${part.type}`);
  }
  return warnings;
}

// The IDs a settings file chooses as legal pages, as the page for addresses not found, and
// as the start page.
export function chosenIn(source) {
  const legal = source?.[LEGAL_PAGES];
  const ids = isObject(legal) ? ['privacyPolicy', 'cookiePolicy', 'accessibilityStatement'].map((name) => legal[name]).filter((id) => typeof id === 'string' && id !== '') : [];
  const chosen = (group) => {
    const page = source?.[group]?.page;
    return typeof page === 'string' && page !== '' ? page : null;
  };
  return { legalPages: [...new Set(ids)].sort(), notFound: chosen(NOT_FOUND), startPage: chosen(START_PAGE) };
}
