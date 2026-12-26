// The *Design* page in Sveltia (ADR 0100): on every site, in the menu of an Admin alone, as
// onceAdmin() has it (src/cms/admin-menu.js).

import { say } from '../interface-language.js';
import { designPage } from './view.js';

// `timeZone`: the site's.
export function registerDesign(CMS, { timeZone = null } = {}) {
  CMS.registerCustomPage({ id: 'design', label: say('design.page'), icon: 'palette', component: designPage({ timeZone }) });
}
