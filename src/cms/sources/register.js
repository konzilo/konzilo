// The *Sources* page in Sveltia (ADR 0079), in Swedish *Datakällor*: the site's data sources, in the
// menu of an Admin alone.

import { onceAdmin } from '../admin-menu.js';
import { say } from '../interface-language.js';
import { readSources } from './client.js';
import { sourcesPage } from './view.js';

// `timeZone`: the site's. `ask`: how the service is asked, the browser's own fetch where none is
// given. `looking`: `credential` and `later`, as onceAdmin() takes them.
export function registerSources(CMS, { timeZone = null, ask = undefined, ...looking } = {}) {
  onceAdmin({
    ...looking,
    read: ({ credential }) => readSources({ credential, ask }),
    shows: (answer) => Boolean(answer?.sources),
    register: () => CMS.registerCustomPage({ id: 'sources', label: say('sources.page'), icon: 'database', component: sourcesPage({ timeZone }) }),
  });
}
