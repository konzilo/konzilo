// A menu's published file: each entry leads to a post's or a term's current address, by
// ID, which it keeps, so that the site tells it from a link to the same address, labelled
// with its title unless it has its own, or to an address of its own, with a
// line of description where it has one, one line of plain text. An entry whose target has
// no page now is left out, with the entries under it, and comes back by itself. A menu the
// site cannot publish is refused whole, naming each entry by its place, and keeps its last
// file.

import { isLinkAddress, isObject, MARKUP } from '../checks.js';
import { MENU_DESCRIPTION_LENGTH } from '../format/menus.js';
import { MOST_FAULTS } from '../format/reading-limits.js';
import { say, undeclaredIn } from './words.js';

// What a menu's file holds, and each of its entries; any other key is one nothing declares, which
// is left out with a warning (ADR 0027).
const MENU_KEYS = new Set(['items']);
const ENTRY_KEYS = new Set(['title', 'post', 'url', 'description', 'items']);

// The entries of a menu as a file writes them: { items, problems, warnings }.
// `leadsTo(id)` gives { address, title }, { none, words } or { reason }.
export function menuItems(given, leadsTo) {
  const problems = [];
  const warnings = [];
  const entries = (list, path) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) {
      problems.push({ entry: path || undefined, reason: say('refusal.menu-shape') });
      return [];
    }
    const out = [];
    for (const [index, entry] of list.entries()) {
      if (problems.length >= MOST_FAULTS) break;
      const place = path ? `${path}.${index + 1}` : String(index + 1);
      if (!isObject(entry)) {
        problems.push({ entry: place, reason: say('refusal.menu-shape') });
        continue;
      }
      for (const warning of undeclaredIn(entry, ENTRY_KEYS, { entry: place })) warnings.push(warning);
      const label = typeof entry.title === 'string' ? entry.title.trim() : '';
      let url;
      let post;
      let title = label;
      if (entry.post) {
        const target = leadsTo(String(entry.post));
        if (target.reason) {
          problems.push({ entry: place, reason: target.reason });
          continue;
        }
        if (target.none !== undefined) {
          warnings.push({ entry: place, reason: say('warning.menu-no-page', { title: label || target.none || String(entry.post) }) });
          continue;
        }
        post = String(entry.post);
        url = target.address;
        title = label || target.title;
      } else if (entry.url) {
        if (!isLinkAddress(entry.url)) {
          problems.push({ entry: place, reason: say('refusal.menu-url', { url: String(entry.url) }) });
          continue;
        }
        url = entry.url;
      }
      const items = entries(entry.items, place);
      if (title === '') {
        problems.push({ entry: place, reason: say('refusal.menu-title') });
        continue;
      }
      const description = descriptionOf(entry.description);
      if (description === null) {
        problems.push({ entry: place, reason: say('refusal.menu-description', { title, most: MENU_DESCRIPTION_LENGTH }) });
        continue;
      }
      if (url === undefined && items.length === 0 && (entry.items ?? []).length === 0) {
        problems.push({ entry: place, reason: say('refusal.menu-nowhere', { title }) });
        continue;
      }
      out.push({ title, ...(post === undefined ? {} : { post }), ...(url === undefined ? {} : { url }), ...(description === '' ? {} : { description }), ...(items.length > 0 ? { items } : {}) });
    }
    return out;
  };
  for (const warning of undeclaredIn(given, MENU_KEYS)) warnings.push(warning);
  const items = entries(isObject(given) ? given.items : given, '');
  return { items, problems, warnings };
}

// An entry's line of description, trimmed, '' for none, or null for what is not one line of
// plain text of at most MENU_DESCRIPTION_LENGTH characters.
function descriptionOf(given) {
  if (given === undefined || given === null) return '';
  if (typeof given !== 'string') return null;
  const text = given.trim();
  return /[\r\n]/.test(text) || MARKUP.test(text) || [...text].length > MENU_DESCRIPTION_LENGTH ? null : text;
}
