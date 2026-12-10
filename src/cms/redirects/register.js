// The *Redirects* page in Sveltia (ADR 0036): every rule the site answers with, and the site's own
// rules added, changed, reordered and removed, for an Admin alone, which the service decides.

import { say } from '../interface-language.js';
import { redirectsPage } from './view.js';

// `config`: Sveltia's configuration, which names the source the rules are saved to. `lock`: what
// registerLock() gives, which refuses a change while an Admin's purge waits or runs. `adminPaths`:
// the addresses of the site's admin path, at which a rule is refused (ADR 0093).
export function registerRedirects(CMS, config, { lock = null, adminPaths = [] } = {}) {
  CMS.registerCustomPage({ id: 'redirects', label: say('redirects.page'), icon: 'alt_route', component: redirectsPage({ config, lock, adminPaths }) });
}
