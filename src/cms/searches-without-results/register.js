// The *Searches without results* page in Sveltia (ADR 0053), on a site with search: the words
// visitors searched the site for without finding anything, for Admins and Editors, which the
// service decides, exported as CSV and deleted one by one.

import { say } from '../interface-language.js';
import { searchesPage } from './view.js';

// `timeZone`: the site's, which the page's moments are in.
export function registerSearchesWithoutResults(CMS, { timeZone } = {}) {
  CMS.registerCustomPage({ id: 'searches-without-results', label: say('searchesWithoutResults.page'), icon: 'search_off', component: searchesPage({ timeZone }) });
}
