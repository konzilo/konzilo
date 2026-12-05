// The *Datasets* page in Sveltia (ADR 0077), for every Editor, Admins among them, on a site that
// declares a dataset: each dataset's rows, changed by one commit at a time, a dataset a data source
// writes read-only.

import { say } from '../interface-language.js';
import { datasetsPage } from './view.js';

// `datasets`: what the editor's configuration hands the page (config.js). `timeZone`: the site's.
// `lock`: what registerLock() gives.
export function registerDatasets(CMS, config, { datasets, timeZone, lock }) {
  CMS.registerCustomPage({ id: 'datasets', label: say('datasets.page'), icon: 'table_chart', component: datasetsPage({ config, datasets, timeZone, lock }) });
}
