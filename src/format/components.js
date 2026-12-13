// A site's own components: the directives its site description declares under
// `components`, beside the core's own, the post list, the form and the right to
// object. Each is read against the shape the rule data gives a directive, and the
// rule data with them added is what a site's bodies are read against, by the
// intake, the site's reader and the editor alike. It imports nothing, so that the
// editor runs it in the browser.
//
// A component as declared:
//
//   { label, form, body, attributes: { <attribute>: { type, label, values, default,
//     pattern, refusal, required } }, questions, reasons: { <reason>: { short, what, how } } }
//
// An attribute's `type` is `string`, `integer`, `boolean` or `dataset`: the last takes as its
// values the datasets the site declares, by name, and so has no values, pattern, default or
// refusal of its own; the rule data holds it as a text that names what the site declares under
// `datasets`, as the form's `name` names a form, and the core's refusal for any other.
//
// `form` is `leaf`, a directive on a line of its own, or `container`, around blocks;
// `body` is a leaf's `none` or `text`, its label, or a container's `blocks`.
// `questions`, true or left out, says that a container holds questions and answers, which the
// page's structured data then names (format/questions.js, ADR 0090).
//
// `reasons` holds the texts of the reasons the site's check of the component gives by name
// (intake/component-checks.js), each by the reason's name: its `short` name of a few words, `what`
// is wrong and `how` to put it right, each as a label is, one text for every language or one by
// interface language, with `{key}` where a value of the reason's goes, as the catalogues' texts
// have it.

const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ATTRIBUTE = /^[a-z][a-zA-Z0-9]*$/;
// What an attribute may not be called: the names the reader gives `#x` and `.x`, the prop that
// holds a component's body as a tree, and the prop that holds the place it is rendered in.
const RESERVED = new Set(['id', 'class', 'content', 'place']);
const BODIES = Object.freeze({ leaf: Object.freeze(['none', 'text']), container: Object.freeze(['blocks']) });
const TYPES = Object.freeze(['string', 'integer', 'boolean', 'dataset']);
// The type of an attribute that names one of the datasets the site declares.
export const DATASET_ATTRIBUTE = 'dataset';
// What such an attribute takes of its own: no more than its label and whether it is required.
const DATASET_KEYS = Object.freeze(['type', 'label', 'required']);
const COMPONENT_KEYS = Object.freeze(['label', 'form', 'body', 'attributes', 'questions', 'reasons']);
// The texts a reason is told in: a short name, what is wrong, and what to do (refusals.js, PARTS).
export const REASON_TEXTS = Object.freeze(['short', 'what', 'how']);
const ATTRIBUTE_KEYS = Object.freeze(['type', 'label', 'values', 'default', 'pattern', 'refusal', 'required']);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The element a component is in the rule data: its own name, or `<name>-directive`
// where the core has an element of that name that is no directive, as Markdown's list
// is `list`. The directive keeps the component's name.
export function componentElement(name, rules) {
  const core = rules.elements[name];
  return core && !core.directive ? `${name}-directive` : name;
}

const fitsType = (type, value) => (type === 'string' || type === DATASET_ATTRIBUTE ? typeof value === 'string' : type === 'integer' ? Number.isInteger(value) : typeof value === 'boolean');

function readAttribute(name, setting, path, problems, readLabel) {
  if (!ATTRIBUTE.test(name) || RESERVED.has(name)) problems.push(`${path}: an attribute's name is in camelCase, and not id, class, content or place`);
  if (!isObject(setting)) {
    problems.push(`${path}: must be an object`);
    return null;
  }
  for (const key of Object.keys(setting)) if (!ATTRIBUTE_KEYS.includes(key)) problems.push(`${path}.${key}: is no key of an attribute; it takes ${ATTRIBUTE_KEYS.join(', ')}`);
  const read = {};
  if (!TYPES.includes(setting.type)) problems.push(`${path}.type: must be ${TYPES.join(', ')}`);
  else read.type = setting.type;
  if (setting.type === DATASET_ATTRIBUTE) {
    for (const key of Object.keys(setting)) {
      if (ATTRIBUTE_KEYS.includes(key) && !DATASET_KEYS.includes(key)) problems.push(`${path}.${key}: an attribute of the type dataset takes the datasets the site declares as its values, and has no ${key} of its own`);
    }
  }
  if (setting.label !== undefined) {
    const before = problems.length;
    const label = readLabel(setting.label, `${path}.label`, problems);
    if (problems.length === before) read.label = label;
  }
  if (setting.values !== undefined) {
    if (!Array.isArray(setting.values) || setting.values.length === 0 || !setting.values.every((value) => fitsType(setting.type, value))) problems.push(`${path}.values: must list the values of its type`);
    else if (new Set(setting.values).size !== setting.values.length) problems.push(`${path}.values: names a value twice`);
    else read.values = [...setting.values];
  }
  if (setting.pattern !== undefined) {
    let valid = typeof setting.pattern === 'string';
    if (valid) {
      try {
        new RegExp(setting.pattern, 'u');
      } catch {
        valid = false;
      }
    }
    if (!valid) problems.push(`${path}.pattern: must be a regular expression`);
    else read.pattern = setting.pattern;
  }
  if (setting.refusal !== undefined) {
    if (typeof setting.refusal !== 'string' || setting.refusal.trim() === '') problems.push(`${path}.refusal: must be a text`);
    else read.refusal = setting.refusal;
  }
  if (setting.required !== undefined) {
    if (typeof setting.required !== 'boolean') problems.push(`${path}.required: must be true or false`);
    else if (setting.required) read.required = true;
  }
  if (Object.hasOwn(setting, 'default')) {
    if (read.required) problems.push(`${path}: is required, or has a default, not both`);
    else if (!fitsType(setting.type, setting.default)) problems.push(`${path}.default: must be of its type`);
    else if (read.values && !read.values.includes(setting.default)) problems.push(`${path}.default: must be one of its values`);
    else if (read.pattern && setting.default !== '' && !new RegExp(read.pattern, 'u').test(String(setting.default))) problems.push(`${path}.default: must match its pattern`);
    else read.default = setting.default;
  }
  return read;
}

// Whether a text names a reason of a component's check: a name as a component's own is, so that
// none is taken for a name of the core's catalogues, which has a `.` in it.
export const isReasonName = (name) => typeof name === 'string' && NAME.test(name);

// The texts of a component's reasons as declared, at `path`: { <reason>: { short, what, how } },
// each text checked as a label is, by `readLabel`.
function readReasons(declared, path, problems, readLabel) {
  if (declared === undefined) return {};
  if (!isObject(declared)) {
    problems.push(`${path}: must be an object of the texts of the component's reasons, by each reason's name`);
    return {};
  }
  const read = {};
  for (const [name, texts] of Object.entries(declared)) {
    const at = `${path}.${name}`;
    if (!isReasonName(name)) {
      problems.push(`${at}: a reason's name is lowercase letters, digits and hyphens, starting with a letter`);
      continue;
    }
    if (!isObject(texts)) {
      problems.push(`${at}: must be an object of the reason's texts, ${REASON_TEXTS.join(', ')}`);
      continue;
    }
    for (const key of Object.keys(texts)) if (!REASON_TEXTS.includes(key)) problems.push(`${at}.${key}: is no text of a reason; it takes ${REASON_TEXTS.join(', ')}`);
    read[name] = Object.fromEntries(REASON_TEXTS.map((part) => [part, readLabel(texts[part], `${at}.${part}`, problems)]));
  }
  return read;
}

// The components a site declares, as read: { <name>: { name, element, label, form, body,
// attributes, questions, reasons } } in the order declared, each attribute as declared, its keys
// checked, `questions` true where a container holds questions and answers and left out otherwise,
// and `reasons` the texts of the reasons its check gives by name, none where it declares none.
// `rules` is the core's rule data, whose directives no component may be named as. `path` names
// where they are declared, each problem's path beginning with it, or with the component's name
// where it is empty.
// `readLabel` checks a label, a component's and an attribute's, as the site
// description's checker checks every label of the site's own (checks.js, label()):
// one text for every language, or one by interface language.
export function readComponents(declared, rules, path, problems, readLabel) {
  if (declared === undefined) return {};
  if (!isObject(declared)) {
    problems.push(`${path}: must be an object of the site's components, by name`);
    return {};
  }
  const read = {};
  for (const [name, component] of Object.entries(declared)) {
    const at = path === '' ? name : `${path}.${name}`;
    if (!NAME.test(name)) {
      problems.push(`${at}: a component's name is lowercase letters, digits and hyphens, starting with a letter`);
      continue;
    }
    if (Object.values(rules.elements).some((rule) => rule.directive?.name === name)) {
      problems.push(`${at}: ${name} is the core's own directive`);
      continue;
    }
    if (!isObject(component)) {
      problems.push(`${at}: must be an object`);
      continue;
    }
    for (const key of Object.keys(component)) if (!COMPONENT_KEYS.includes(key)) problems.push(`${at}.${key}: is no key of a component; it takes ${COMPONENT_KEYS.join(', ')}`);
    readLabel(component.label, `${at}.label`, problems);
    const form = Object.hasOwn(BODIES, component.form) ? component.form : null;
    if (form === null) problems.push(`${at}.form: must be leaf or container`);
    else if (!BODIES[form].includes(component.body)) problems.push(`${at}.body: a ${form}'s body is ${BODIES[form].join(' or ')}`);
    const attributes = {};
    if (component.attributes !== undefined && !isObject(component.attributes)) problems.push(`${at}.attributes: must be an object of attributes, by name`);
    else {
      for (const [attribute, setting] of Object.entries(component.attributes ?? {})) {
        const one = readAttribute(attribute, setting, `${at}.attributes.${attribute}`, problems, readLabel);
        if (one) attributes[attribute] = one;
      }
    }
    let questions = false;
    if (component.questions !== undefined) {
      if (typeof component.questions !== 'boolean') problems.push(`${at}.questions: must be true or false`);
      else if (component.questions && form === 'leaf') problems.push(`${at}.questions: only a container holds questions and answers`);
      else questions = component.questions;
    }
    const reasons = readReasons(component.reasons, `${at}.reasons`, problems, readLabel);
    read[name] = { name, element: componentElement(name, rules), label: component.label, form, body: component.body, attributes, ...(questions ? { questions: true } : {}), reasons };
  }
  return read;
}

// An attribute as the rule data holds it: one of the type `dataset` as a text that names one of
// the datasets the site declares, with the core's refusal for any other, as the form's `name` is;
// the editor's values and their labels for it left out (config.js), since they are no rule.
function ruleOf(setting) {
  if (setting.type !== DATASET_ATTRIBUTE) return setting;
  return { type: 'string', ...(setting.required ? { required: true } : {}), declared: 'datasets', refusal: { name: 'refusal.dataset-name' } };
}

// The rule data with a site's components added, each as an element whose rule has its
// directive: a container may hold any block a body may, the site's components among
// them, and a leaf's text takes what a heading's does. `components` as readComponents()
// gives them. The core's rule data is left as it is.
export function withComponents(rules, components) {
  const list = Object.values(components ?? {});
  if (list.length === 0) return rules;
  const blocks = [...new Set([
    ...Object.keys(rules.elements).filter((name) => !rules.elements[name].directive),
    ...Object.keys(rules.elements).filter((name) => rules.elements[name].directive),
    ...list.map((component) => component.element),
  ])];
  const elements = { ...rules.elements };
  for (const component of list) {
    const attributes = Object.fromEntries(Object.entries(component.attributes).map(([name, { label, ...setting }]) => [name, ruleOf(setting)]));
    elements[component.element] = {
      // As a reason names it, in the language it is shown in (refusals.js).
      label: component.label,
      ...(component.form === 'container' ? { inner: blocks } : {}),
      ...(component.body === 'text' ? { inline: [...rules.elements.heading.inline] } : {}),
      directive: { name: component.name, form: component.form, body: component.body, attributes },
    };
  }
  return { ...rules, elements };
}
