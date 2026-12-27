// The core's demo content as a site takes it (ADR 0025). It is written to the built-in site
// description, so a site whose templates are its own, and whose description declares less, would start
// with settings its schemas refuse and posts its intake does. What the description does not declare is
// left out of it: a setting, a menu, the posts of a type, and a component, whose words stay in the post.
// Whoever fills a local copy says so in one line. A site's own demo content is its developer's, and is
// taken as it is.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUILT_IN_DESCRIPTION } from './built-in-templates.js';
import { isObject } from './checks.js';
import { readBody } from './format/body.js';
import { comingFolder } from './format/coming-version.js';
import { bodyHands } from './intake/post-file.js';
import { reader } from './intake/reader.js';
import { postParts } from './intake/source.js';
import { readSiteDescription, siteRules } from './site-description.js';

export const CORE_DEMO_CONTENT = fileURLToPath(new URL('../site-template/demo-content', import.meta.url));

const SETTINGS = 'settings.json';
const NOTHING = Object.freeze({ without: Object.freeze([]), texts: new Map(), said: null });

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const listed = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const counted = (one, names) => `the ${one}${names.length === 1 ? '' : 's'} ${listed(names)}`;

// The settings in `values` that `site` declares, of those `builtIn`, the built-in description, does:
// { kept, left }, `left` the names of those left out. A group's part for a type or a form the site has
// not goes with the type and the form.
function settingsFor(values, site, builtIn) {
  const namesOf = ({ settings, groups }) => new Set([...settings, ...groups].map(({ name }) => name));
  const [here, there] = [namesOf(site), namesOf(builtIn)];
  const left = Object.keys(values).filter((name) => there.has(name) && !here.has(name));
  const partsOf = (description, name) => {
    const group = description.groups.find((one) => one.name === name);
    return { each: (group?.each ?? []).map((one) => one.name), types: (group?.types ?? []).map((one) => one.type) };
  };
  const without = (value, names) => Object.fromEntries(Object.entries(value).filter(([name]) => !names.includes(name)));
  const groupFor = (name, value) => {
    const [own, all] = [partsOf(site, name), partsOf(builtIn, name)];
    const kept = without(value, all.each.filter((one) => !own.each.includes(one)));
    return isObject(kept.types) ? { ...kept, types: without(kept.types, all.types.filter((one) => !own.types.includes(one))) } : kept;
  };
  return { left, kept: Object.fromEntries(Object.entries(values).filter(([name]) => !left.includes(name)).map(([name, value]) => [name, isObject(value) ? groupFor(name, value) : value])) };
}

// The body `body` of a post of `type` as the site takes it: { text, left }, `left` the names of the
// components taken out, whose words stay where a component stood. A block the site takes no other way,
// as a list of posts of a type it has not, goes whole; `text` is null where nothing is left, or where
// what is left is refused all the same.
function bodyFor(body, type, site) {
  const { elements } = siteRules(site);
  const taken = new Set(type.elements.map((element) => elements[element]?.directive?.name).filter(Boolean));
  const left = new Set();
  const within = (nodes) => body.slice(nodes[0].position.start.offset, nodes.at(-1).position.end.offset);
  const written = (node) => {
    if (!['containerDirective', 'leafDirective'].includes(node.type) || taken.has(node.name)) return [within([node])];
    left.add(node.name);
    const children = node.children ?? [];
    return node.type === 'containerDirective' ? children.flatMap(written) : children.length === 0 ? [] : [within(children)];
  };
  const hands = bodyHands(site, { type }, { reader, adminHost: null, listTerms: (value) => value, link: () => ({ href: '/' }), image: (src) => ({ src }) });
  const refusedIn = (blocks) => new Set(readBody(blocks.join('\n\n'), hands).problems.map(({ path }) => Number(path.split('.')[0]) - 1));
  // Footnotes' texts last, since a block is counted among the others.
  const nodes = reader.tree(body, { math: false }).children ?? [];
  const notes = nodes.filter((node) => node.type === 'footnoteDefinition').map((node) => within([node]));
  const blocks = nodes.filter((node) => node.type !== 'footnoteDefinition').flatMap(written);
  const refused = refusedIn([...blocks, ...notes]);
  const kept = blocks.filter((_, at) => !refused.has(at));
  if (left.size === 0 && kept.length === blocks.length) return { text: body, left: [] };
  const whole = [...kept, ...notes];
  return { text: kept.length === 0 || refusedIn(whole).size > 0 ? null : `\n${whole.join('\n\n')}\n`, left: [...left] };
}

/**
 * What of the demo content in `demo` a site takes, where it is the core's: what is left out of it.
 * @param {object} site the form siteDescription() returns
 * @param {string} demo the folder of demo content the site starts with
 * @returns {{ without: string[], texts: Map<string, string>, said: string|null }} `without`, each file left out, and `texts`, the text of each file taken otherwise than as it is, by their paths in `demo`; `said`, the line that tells what is left out, null where nothing is
 */
export function fittedTo(site, demo) {
  if (resolve(demo) !== resolve(CORE_DEMO_CONTENT) || !existsSync(demo)) return NOTHING;
  const builtIn = readSiteDescription(BUILT_IN_DESCRIPTION);
  const paths = readdirSync(demo, { recursive: true }).map((path) => path.split('\\').join('/')).sort(byText);
  const read = (path) => readFileSync(join(demo, path), 'utf8');
  const without = [];
  const texts = new Map();
  const said = [];

  const types = new Map(Object.values(site.types).filter(Boolean).flatMap((type) => [[type.collection, type], [comingFolder(type.collection), type]]));
  const gone = Object.values(builtIn.types).map(({ collection }) => collection).filter((collection) => !types.has(collection));
  const left = { settings: [], menus: [], posts: [], components: new Set() };
  for (const path of paths) {
    const [folder] = path.split('/');
    if (path === SETTINGS) {
      const settings = settingsFor(JSON.parse(read(path)), site, builtIn);
      left.settings = settings.left;
      texts.set(path, `${JSON.stringify(settings.kept, null, 2)}\n`);
    } else if (folder === 'menus' && path.endsWith('.json')) {
      const name = path.slice('menus/'.length, -'.json'.length);
      if (Object.hasOwn(site.menus, name)) continue;
      left.menus.push(name);
      without.push(path);
    } else if (path.endsWith('.md') && gone.some((collection) => [collection, comingFolder(collection)].includes(folder))) {
      without.push(path);
    } else if (path.endsWith('.md') && types.has(folder)) {
      const text = read(path);
      const { body } = postParts(text);
      const fitted = bodyFor(body, types.get(folder), site);
      for (const name of fitted.left) left.components.add(name);
      if (fitted.text === null) {
        left.posts.push(path);
        without.push(path);
      } else if (fitted.text !== body) texts.set(path, `${text.slice(0, text.length - body.length)}${fitted.text}`);
    }
  }
  if (left.settings.length > 0) said.push(counted('setting', left.settings));
  if (left.menus.length > 0) said.push(counted('menu', left.menus));
  if (gone.length > 0) said.push(`the ${listed(gone)}`);
  if (left.posts.length > 0) said.push(counted('post', left.posts));
  if (left.components.size > 0) said.push(`${counted('component', [...left.components].sort(byText))}, whose words stay in the posts`);
  if (said.length === 0) return NOTHING;
  const line = said.length === 1 ? said[0] : `${said.slice(0, -1).join('; ')}; and ${said.at(-1)}`;
  return { without, texts, said: `left out of Konzilo's demo content what the site's description does not declare: ${line}` };
}
