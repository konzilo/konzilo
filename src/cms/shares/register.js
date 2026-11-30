// Share links in Sveltia (ADR 0032): a field in each post's form, beside its status, and the
// *Share links* page, every link of the site, for an Admin alone, which the service decides.

import { say } from '../interface-language.js';
import { sharesField } from './field.js';
import { sharesPage } from './page.js';
import { SHARES_WIDGET } from './widget.js';

export function registerShares(CMS) {
  CMS.registerFieldType(SHARES_WIDGET, sharesField());
}

export function registerSharesPage(CMS) {
  CMS.registerCustomPage({ id: 'shares', label: say('shares.page'), icon: 'share', component: sharesPage() });
}
