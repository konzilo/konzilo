// The ids of the core's own services, which no service an Admin declares
// may take: the consent's own storage, every embed service of the rule
// data and every tag manager's (tag-managers.json). A feature that adds a
// service adds its id here. A module of its own, which consent.js gives too,
// so that the Services form's check at Save takes it in a browser.

import rules from './rules.json' with { type: 'json' };
import { tagManagerIds } from './tag-manager.js';

export function coreServiceIds() {
  return ['consent', ...Object.keys(rules.embeds.services), ...tagManagerIds()];
}
