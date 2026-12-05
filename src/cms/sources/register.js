// The *Sources* page in Sveltia (ADR 0079), in Swedish *Datakällor*: the site's data sources, for an
// Admin alone, which the service decides.

import { say } from '../interface-language.js';
import { sourcesPage } from './view.js';

export function registerSources(CMS) {
  CMS.registerCustomPage({ id: 'sources', label: say('sources.page'), icon: 'database', component: sourcesPage() });
}
