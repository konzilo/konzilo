// The *Sources* page in Sveltia (ADR 0079), in Swedish *Datakällor*: the site's data sources, in the
// menu of an Admin alone, as onceAdmin() has it (src/cms/admin-menu.js).

import { say } from '../interface-language.js';
import { sourcesPage } from './view.js';

// `timeZone`: the site's.
export function registerSources(CMS, { timeZone = null } = {}) {
  CMS.registerCustomPage({ id: 'sources', label: say('sources.page'), icon: 'database', component: sourcesPage({ timeZone }) });
}
