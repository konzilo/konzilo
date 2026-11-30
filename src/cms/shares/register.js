// Share links in Sveltia (ADR 0032): a field in each post's form, beside its status.

import { sharesField } from './field.js';
import { SHARES_WIDGET } from './widget.js';

export function registerShares(CMS) {
  CMS.registerFieldType(SHARES_WIDGET, sharesField());
}
