// The page's context, which the design's directive components and post-list presentations read: what a component is
// not handed by the Konzilo core, which gives it only its attributes, its body and Astro's globals. A site's page
// template gives it once, in its frontmatter, before its <Body> renders:
//
//   import { designPage } from '@kntnt/konzilo-design/design-props';
//   designPage(Astro, { design, title: entry.data.title, breadcrumbs: await breadcrumbs(entry, Astro.url) });
//
// It is kept on Astro.locals, which reaches every component of the page, nested ones too. Astro renders sibling
// components in parallel, so nothing here passes state from one component to the next but the page's count of ids.
// Plain JavaScript with no dependency, so that the tests make a context without Astro.

const KEY = Symbol.for('konzilo-design-page');

// A long date in the language of the tag `language`, its day in the time zone `timeZone`, UTC where none is given, as
// the core's longDate() writes a post's date, by Intl's `dateStyle: 'long'`: "5 October 2026" in en-GB, "5 oktober 2026"
// in sv-SE.
function dateIn(language, timeZone = 'UTC') {
  const format = new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone });
  return (date) => format.format(date);
}

// The words a page's parts write, in British English, each the site's own to give in its language (`words`).
export const WORDS = Object.freeze({
  // The trail's name for a screen reader.
  breadcrumb: 'Breadcrumb',
  // A table of contents' name, where its directive gives no label.
  contents: 'Contents',
  // The name of cards that lead on, where what stands before them gives no label.
  seeAlso: 'See also',
  // An article's following menu's label, and the heading over the posts related to it.
  articleMenu: 'In this article',
  readMore: 'Read more',
  // A filtered list's search row: the field's label and its button.
  search: 'Search',
  // A filtered list's button where it has no search row, which the stylesheet hides.
  show: 'Show',
  // What a filtered list counts, where neither the core nor `types` names the type it lists: its posts' noun, one and many.
  post: 'post',
  posts: 'posts',
  // The legend of a filtered list's row of pills, by the taxonomy's name; another taxonomy's is its name.
  taxonomies: Object.freeze({ category: 'Category', topics: 'Topic', authors: 'Author' }),
  // A post's date in a row of `rows`, a Date, as the core's meta line writes a date: a long date, as the core's
  // longDate() writes it, here in British English and in UTC; a page's context writes it in the page's language,
  // `language`, and the site's time zone, `timeZone` (dateIn()), and a site may give its own.
  date: dateIn('en-GB'),
  // What a filtered list says it shows: `count` posts on this page of `total` in all, `type` the type's `label` and
  // `plural`, as the core names them, which the sentence takes its noun from.
  count: (count, total, { label, plural }) => {
    const word = total === 1 ? label : plural;
    const noun = word.charAt(0).toLowerCase() + word.slice(1);
    return total > count ? `Showing ${count} of ${total} ${noun}` : `Showing ${count} ${noun}`;
  },
});

/**
 * A page's context, as designPage() keeps it.
 * @param {object} options
 * @param {object} options.design The site's design file, its `resolved` and `project` read.
 * @param {string} [options.title] The post's title, which a hero draws as the page's H1.
 * @param {{ name: string, href: string, hidden?: boolean }[]} [options.breadcrumbs] The page's levels, as the core's
 *   breadcrumbs(entry, Astro.url) gives them: the start page first and the page itself last; none on the start page.
 * @param {string} [options.search] The site's search page, where a filtered list's search row sends its form.
 * @param {Record<string, { name: string, label: string, plural: string }>} [options.types] Each post type by its
 *   collection, for a filtered list where the core does not say what type it lists: its name, which a search sends, and
 *   its label and plural, which its count takes.
 * @param {string} [options.language] The page's language as a language tag, `sv-SE`, as the core's
 *   publicSite(Astro.url).languageTag gives it and a layout writes in `<html lang>`: a row's date is written in it, as the
 *   core's meta line writes a date. British English where it is left out. The package's other words are words, not
 *   formats, so a site gives them in its language under `words`.
 * @param {string} [options.timeZone] The site's time zone by its IANA name, `Europe/Stockholm`, as the core's
 *   publicSite(Astro.url).timeZone gives it: a row's date, and the year a list of rows groups it under, is its day in it,
 *   as the core reckons every date a visitor reads. UTC where it is left out.
 * @param {object} [options.words] The site's words, over WORDS, a date's among them, over the language's.
 * @param {(message: string) => void} [options.warn] Where a part says what it could not draw as written; the console's
 *   warnings by default, which a build prints.
 */
export function pageContext({ design, title, breadcrumbs = [], search, types = {}, language, timeZone, words = {}, warn } = {}) {
  if (!design?.resolved || !design?.project) throw new TypeError('designPage() needs the site\'s design file as `design`, with its resolved values and its project.');
  if (language !== undefined) {
    try {
      Intl.getCanonicalLocales(language);
    } catch {
      throw new TypeError(`designPage() takes the page's language as a language tag, such as sv-SE, as the core's publicSite(Astro.url).languageTag gives it, not ${JSON.stringify(language)}.`);
    }
  }
  if (timeZone !== undefined) {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
    } catch {
      throw new TypeError(`designPage() takes the site's time zone by its IANA name, such as Europe/Stockholm, as the core's publicSite(Astro.url).timeZone gives it, not ${JSON.stringify(timeZone)}.`);
    }
  }
  const counts = new Map();
  return {
    design,
    title,
    breadcrumbs,
    search,
    types,
    language,
    // The zone a row's date and its year are reckoned in.
    timeZone: timeZone ?? 'UTC',
    words: { ...WORDS, ...(language || timeZone ? { date: dateIn(language ?? 'en-GB', timeZone) } : {}), ...words, taxonomies: { ...WORDS.taxonomies, ...words.taxonomies } },
    // The Surface of the band around a part, for a part drawn from a tree within it; the page's at the top.
    ground: undefined,
    // An id unique on the page: <prefix>-<n>.
    id(prefix) {
      const next = (counts.get(prefix) ?? 0) + 1;
      counts.set(prefix, next);
      return `${prefix}-${next}`;
    },
    warn: warn ?? ((message) => console.warn(`@kntnt/konzilo-design: ${message}`)),
  };
}

/**
 * Gives the page its context, for the design's components and presentations to read. Called by a site's page
 * template in its frontmatter, before it renders the body.
 * @param {object} Astro The template's Astro global.
 * @param {object} options As pageContext() takes them.
 */
export function designPage(Astro, options) {
  if (!Astro?.locals) throw new TypeError('designPage(Astro, { … }) takes the template\'s Astro global first.');
  Astro.locals[KEY] = pageContext(options);
  return Astro.locals[KEY];
}

/**
 * The page's context, for a component of the design's. Throws where the page's template gave none, since a part
 * drawn without it would lack the post's title, the trail and the site's words unseen.
 * @param {object} Astro The component's Astro global.
 */
export function contextOf(Astro) {
  const found = Astro?.locals?.[KEY];
  if (!found) {
    throw new Error('@kntnt/konzilo-design: a directive or a post list was rendered on a page whose template did not call designPage(Astro, { design, title, breadcrumbs }) before its <Body>. Call it in the frontmatter of every template that renders a body or a presentation.');
  }
  return found;
}

/**
 * The page's context where its template gave one, or undefined: for a part that draws without it too, as Section,
 * whose pictures then keep the core's sizes.
 * @param {object} Astro The component's Astro global.
 */
export const contextIfAny = (Astro) => Astro?.locals?.[KEY];

/**
 * The HTML the Konzilo core renders for each of a component's slots named where it gives one, by name: the slots of the
 * blocks a directive draws as the core draws them (render.js, blockSlots()). Rendered one after another, in the order
 * named, so that the ids and dialogs of the blocks are counted in the order they stand. A slot with a place is rendered
 * with it as its argument, `Astro.slots.render(name, [place])`, which the core hands each post list's presentation and
 * component the slot renders at its top as the prop `place` (its docs/site-design.md; issue #47), and gives the same
 * HTML; one without is rendered with none, as before.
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
