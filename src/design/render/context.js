// The page's context, which the components, the presentations and the page's parts read: what a component is not
// handed with its attributes, its body and Astro's globals, such as the site's design, the post's title and the page's
// breadcrumbs. A page has one, made in its template's frontmatter before anything on it renders:
//
//   designPage(Astro, { design, title: entry.data.title, breadcrumbs: await breadcrumbs(entry, Astro.url) });
//
// It is kept on Astro.locals, which reaches every component of the page, nested ones too. Astro renders sibling
// components in parallel, so nothing here passes state from one component to the next but the page's count of ids.
// Nothing here is Astro's own, so that a design is drawn without a site too (../draw.js).

import { interfaceLanguageTag, SOURCE_LANGUAGE } from '../../catalogues.js';
import { longDateIn } from '../../format/time-zone.js';
import { componentWords } from '../words.js';

const KEY = Symbol.for('konzilo-page');

// Where a warning goes where nothing says otherwise: the console, whose lines a build prints.
export const warnInConsole = (message) => console.warn(`Konzilo: ${message}`);
// The same warning with the page's name before it, by its address.
const namingPage = (say, page) => (page === undefined ? say : (message) => say(`on the page ${page}, ${message}`));

/**
 * A page's context, as designPage() keeps it.
 * @param {object} options
 * @param {object} options.design The site's design, whole, `{ values, settings, assets }`, as siteDesign() gives it.
 * @param {string} [options.title] The post's title, which a hero draws as its heading, the page's H1 in the first.
 * @param {{ name: string, href: string, hidden?: boolean }[]} [options.breadcrumbs] The page's levels, as the core's
 *   breadcrumbs(entry, Astro.url) gives them: the start page first and the page itself last; none on the start page.
 * @param {string} [options.siteName] The site's name, the breadcrumbs' first step where the design has it there.
 * @param {string} [options.search] The site's search page, where a filtered list's search row sends its form.
 * @param {Record<string, { name: string, label: string, plural: string }>} [options.types] Each post type by its
 *   collection, for a filtered list where the core does not say what type it lists: its name, which a search sends, and
 *   its label and plural, which its count takes.
 * @param {Record<string, string>} [options.taxonomies] The label the site gives each taxonomy, by its name, which a
 *   filtered list's row of its terms is called by, and by its terms' collection, which a term's opening goes by where it
 *   is not told the taxonomy. A built-in taxonomy left out is called by the components' own word.
 * @param {string} [options.language] The page's language as a language tag, `sv-SE`, as the core's
 *   publicSite(Astro.url).languageTag gives it. British English where it is left out.
 * @param {string} [options.timeZone] The site's time zone by its IANA name, `Europe/Stockholm`, as the core's
 *   publicSite(Astro.url).timeZone gives it: a row's date, and the year a list of rows groups it under, is its day in it,
 *   as the core reckons every date a visitor reads. UTC where it is left out.
 * @param {object} [options.texts] The site's texts in the page's language, as pageTexts(Astro.url) gives them,
 *   from which the components take their words (../words.js); the core's own in `language` where they are left out.
 * @param {(message: string) => void} [options.warn] Where a part says what it could not draw as written; the console's
 *   warnings by default, which a build prints.
 * @param {string} [options.page] The page's address, which each warning then names; designPage() gives the template's.
 */
export function pageContext({ design, title, breadcrumbs = [], siteName, search, types = {}, taxonomies = {}, language, timeZone = 'UTC', texts, warn = warnInConsole, page } = {}) {
  if (!design?.settings || !design?.values) throw new TypeError('A page\'s context needs the site\'s design as `design`, whole, with its values and its settings.');
  if (language !== undefined) {
    try {
      Intl.getCanonicalLocales(language);
    } catch {
      throw new TypeError(`A page's context takes the page's language as a language tag, such as sv-SE, not ${JSON.stringify(language)}.`);
    }
  }
  const date = (value) => longDateIn(value, language ?? interfaceLanguageTag(SOURCE_LANGUAGE), timeZone);
  try {
    date(0);
  } catch {
    throw new TypeError(`A page's context takes the site's time zone by its IANA name, such as Europe/Stockholm, not ${JSON.stringify(timeZone)}.`);
  }
  const words = componentWords(texts, language);
  const counts = new Map();
  return {
    design,
    title,
    breadcrumbs,
    siteName,
    search,
    types,
    language,
    // The zone a row's date and its year are reckoned in.
    timeZone,
    words: { ...words, taxonomies: { ...words.taxonomies, ...taxonomies } },
    // A date as a visitor reads it, as the core writes every long date.
    date,
    // The Surface of the band around a part, for a part drawn from a tree within it; the page's at the top.
    ground: undefined,
    // An id unique on the page: <prefix>-<n>.
    id(prefix) {
      const next = (counts.get(prefix) ?? 0) + 1;
      counts.set(prefix, next);
      return `${prefix}-${next}`;
    },
    warn: namingPage(warn, page),
  };
}

/**
 * Gives the page its context, for the components and the presentations on it to read. Called by a page's template in its
 * frontmatter, before it renders the body.
 * @param {object} Astro The template's Astro global.
 * @param {object} options As pageContext() takes them.
 */
export function designPage(Astro, options) {
  if (!Astro?.locals) throw new TypeError('designPage(Astro, { … }) takes the template\'s Astro global first.');
  Astro.locals[KEY] = pageContext({ page: Astro.url?.pathname, ...options });
  return Astro.locals[KEY];
}

/**
 * The page's context, for a component on it. Throws where the page's template gave none, since a part drawn without it
 * would lack the post's title and the breadcrumbs unseen.
 * @param {object} Astro The component's Astro global.
 */
export function contextOf(Astro) {
  const found = Astro?.locals?.[KEY];
  if (!found) {
    throw new Error('Konzilo: a component or a post list was rendered on a page whose template did not call designPage(Astro, { … }) before its <Body>. Call it in the frontmatter of every template that renders a body or a presentation.');
  }
  return found;
}

/**
 * The page's context where its template gave one, or undefined: for a part that draws without it too, as Section,
 * whose pictures then keep the sizes they have.
 * @param {object} Astro The component's Astro global.
 */
export const contextIfAny = (Astro) => Astro?.locals?.[KEY];

/**
 * Where a component says what it could not draw as written: the page's own `warn`, and on a page whose template gave no
 * context the console, with the page's address.
 * @param {object} Astro The component's Astro global.
 */
export const warnerOf = (Astro) => contextIfAny(Astro)?.warn ?? namingPage(warnInConsole, Astro?.url?.pathname);

/**
 * The HTML of each of a component's slots named where it is given one, by name: the slots of the blocks a component draws
 * as the core's Body draws them (render.js, blockSlots()). Rendered one after another, in the order named, so that the
 * ids and dialogs of the blocks are counted in the order they stand. A slot with a place is rendered with it as its
 * argument, `Astro.slots.render(name, [place])`, which Body hands each presentation and component the slot renders at its
 * top as the prop `place` (docs/site-design.md); one without is rendered with none.
 * @param {object} Astro The component's Astro global.
 * @param {{ name: string, place?: unknown }[]} asked
 * @returns {Promise<Record<string, string>>}
 */
export async function renderedSlots(Astro, asked) {
  const slots = {};
  for (const { name, place } of asked) {
    if (!Astro.slots.has(name)) continue;
    slots[name] = String((await (place === undefined ? Astro.slots.render(name) : Astro.slots.render(name, [place]))) ?? '');
  }
  return slots;
}
