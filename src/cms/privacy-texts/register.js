// The *Privacy texts* page in Sveltia (ADR 0052), on every site: Konzilo's suggested texts for
// the privacy policy, for an Admin alone, which the service decides.

import { say } from '../interface-language.js';
import { privacyTextsPage } from './view.js';

export function registerPrivacyTexts(CMS) {
  CMS.registerCustomPage({ id: 'privacy-texts', label: say('privacyTexts.page'), icon: 'privacy_tip', component: privacyTextsPage() });
}
