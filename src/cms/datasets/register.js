// The *Datasets* page in Sveltia (ADR 0077), for every Editor, Admins among them, on a site that
// declares a dataset: each dataset's rows, changed by one commit at a time, a dataset a data source
// writes read-only.

import { say } from '../interface-language.js';
import { datasetsPage } from './view.js';

// `datasets`: what the editor's configuration hands the page (config.js). `timeZone`: the site's.
// `lock`: what registerLock() gives. `steps`: the last migration step of the editor's own code, as
// its configuration names it (ADR 0091).
export function registerDatasets(CMS, config, { datasets, timeZone, lock, steps = 0 }) {
  CMS.registerCustomPage({ id: 'datasets', label: say('datasets.page'), icon: 'table_chart', component: datasetsPage({ config, datasets, timeZone, lock, steps }) });
}
