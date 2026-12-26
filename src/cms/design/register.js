// The *Design* page in Sveltia (ADR 0100), on every site, in the menu of an Admin alone.

import { onceAdmin } from '../admin-menu.js';
import { say } from '../interface-language.js';
import { readStanding } from './client.js';
import { designPage } from './view.js';

// `timeZone`: the site's. `ask`: how the service is asked, the browser's own fetch where none is
// given. `looking`: `credential` and `later`, as onceAdmin() takes them.
export function registerDesign(CMS, { timeZone = null, ask = undefined, ...looking } = {}) {
  onceAdmin({
    ...looking,
    read: ({ credential }) => readStanding({ credential, ask }),
    shows: (answer) => Boolean(answer?.design),
    register: () => CMS.registerCustomPage({ id: 'design', label: say('design.page'), icon: 'palette', component: designPage({ timeZone }) }),
  });
}
