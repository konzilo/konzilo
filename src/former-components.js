// What a site's site description says of components in a form Konzilo takes no more (ADR 0100): a file
// of them a site takes from a package, by `componentsFrom`, or a package's module that checks them, by
// `componentChecks`, since Konzilo has the components and their check itself; and a component of the
// site's own by a name that does not begin with `site-`. The site description's reader refuses each. A
// site is told before anything of it runs, by the line each stands on, what to write there
// (site-packages.js).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { isObject } from './checks.js';
import { COMPONENTS_FROM_REFUSED, packageChecksRefused, siteNameProblem } from './format/components.js';
import { lineOf } from './json-line.js';
import { siteRules, SITE_DESCRIPTION_FILE } from './site-description.js';
import { isPackageSpecifier } from './site-repository.js';

// What the site in `folder` is told: { lines, closing }, a line for each key and component to change,
// and a last one that says by itself what to do, within 300 characters whatever is found
// (site-packages.js); or null where there is nothing to say, as where the file is missing or no JSON,
// which whoever reads the description says.
export function formerComponents(folder) {
  let text;
  let declared;
  try {
    text = readFileSync(join(folder, SITE_DESCRIPTION_FILE), 'utf8');
    declared = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(declared)) return null;
  const line = (path, problem) => `${SITE_DESCRIPTION_FILE}:${lineOf(text, ...path)}: ${path.join('.')}: ${problem}`;
  const taken = [];
  if (declared.componentsFrom !== undefined) taken.push(['componentsFrom', COMPONENTS_FROM_REFUSED]);
  if (isPackageSpecifier(declared.componentChecks)) taken.push(['componentChecks', packageChecksRefused(declared.componentChecks)]);
  const names = Object.keys(isObject(declared.components) ? declared.components : {})
    .map((name) => [name, siteNameProblem(name, siteRules(null))])
    .filter(([, problem]) => problem !== null);
  if (taken.length === 0 && names.length === 0) return null;
  const told = [
    ...(taken.length > 0 ? [`leave out ${taken.map(([key]) => key).join(' and ')}, and their drawings in konzilo({ directives, presentations }), since Konzilo has the components`] : []),
    ...(names.length > 0 ? ['begin the names of the site\'s own components with site-, in konzilo({ directives }) too and, by a migration step, in its posts'] : []),
  ];
  return {
    lines: [...taken.map(([key, problem]) => line([key], problem)), ...names.map(([name, problem]) => line(['components', name], problem))],
    closing: `In ${SITE_DESCRIPTION_FILE}, ${told.join('; and ')}.`,
  };
}
