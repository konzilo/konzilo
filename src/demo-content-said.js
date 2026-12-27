// What is told of the demo content copied into a content folder, by copyDemoContent() (demo-content.js):
// where it is from and what of it is left out, a line for each, and each link and menu entry that leads
// to a post left out, since it leads to no page there. Whoever copies it says it: the command
// (../bin/konzilo-demo-content.js), and a developer's commands (developer/in-copy.js).

import { join } from 'node:path';

import { leadsToLeftOut } from './demo-source.js';
import { readSiteDescription, SITE_DESCRIPTION_FILE } from './site-description.js';

/**
 * @param {string} site the folder of the site's code, whose site description names its menus
 * @param {string} content the content folder filled
 * @param {{ from: string, scheduled: string[], drafts: string[], versions: string[], unmarked: string[], fitted: string|null }} copied what copyDemoContent() gave
 * @returns {string[]} the lines, in the order they are said
 */
export function saidOfDemoContent(site, content, { from, scheduled, drafts, versions, unmarked, fitted }) {
  const left = [...scheduled, ...drafts];
  // A site description that cannot be read is Astro's to report, at its start.
  let description = null;
  if (left.length > 0) {
    try {
      description = readSiteDescription(join(site, SITE_DESCRIPTION_FILE));
    } catch {
      description = null;
    }
  }
  return [
    `copied the demo content in ${from} into ${content}`,
    ...(fitted === null ? [] : [fitted]),
    ...scheduled.map((path) => `left out ${path}, a post dated ahead, which only Compose schedules`),
    ...drafts.map((path) => `left out ${path}, a draft, which only the live preview in Compose shows`),
    ...versions.map((path) => `left out ${path}, a coming version, which only the editor in Compose holds`),
    ...unmarked.map((path) => `left publishedWith out of ${path}, copied published, and so free of every publishing set`),
    ...(description ? leadsToLeftOut(description, from, left) : []),
  ];
}
