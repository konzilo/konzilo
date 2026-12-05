// Publishing in Sveltia: a field in each post's form, a page that lists every post, a word in each
// language's pane header on a site in several, and a look at how things stand as soon as a save
// has been made.

import { say } from '../interface-language.js';
import { registerPaneHeader } from './pane-header.js';
import { lookNow } from './status.js';
import { publishingField, publishingPage } from './view.js';
import { PUBLISHING_WIDGET } from './widget.js';
import './tones.css';
import './pane-header.css';

// `timeZone`: the site's, which the page names beside the browser's where they differ.
export function registerPublishing(CMS, config, { timeZone = null } = {}) {
  const site = config.site_url;
  CMS.registerFieldType(PUBLISHING_WIDGET, publishingField({ site }));
  CMS.registerCustomPage({ id: 'publishing', label: say('publishing.page'), icon: 'publish', component: publishingPage({ site, collectionOf: (name) => name, timeZone }) });
  CMS.registerEventListener({ name: 'postSave', handler: () => lookNow() });
  registerPaneHeader();
}
