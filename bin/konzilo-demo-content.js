#!/usr/bin/env node
// Copy fictional demo content into the site's content folder, when the site has
// none, so that a fresh clone of a site repository has something to build and to
// design with: the site repository's own, in its demo-content/, else the core's.
// A post dated ahead is left out: it is scheduled, and only Compose has a clock
// that publishes it (ADR 0025). So is a draft, which only Compose's live preview
// shows. Each link and menu entry that leads to either is named, since it leads to
// no page here. A coming version of a post is left out too, and named, since only
// Compose's editor holds one. A post's publishing set, which only Compose's seed writes, is left
// out of each post copied, and named. A site that has a content folder keeps it as it is. Builds run this
// too, so a public host with no content is refused: no live site may show fictional
// posts, the site's own as little as the core's.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { copyDemoContent } from '../src/demo-content.js';
import { isLocalOrigin } from '../src/local-names.js';
import { leadsToLeftOut } from '../src/demo-source.js';
import { readSiteDescriptionWithoutTakenComponents, SITE_DESCRIPTION_FILE } from '../src/site-description.js';

const content = resolve(process.env.KONZILO_CONTENT ?? 'content');

const origin = process.env.KONZILO_ORIGIN;
// A local copy's, by any of the names it may go by, or none given.
const local = origin === undefined || isLocalOrigin(origin);

if (!existsSync(content)) {
  if (!local) {
    console.error(`konzilo: no content in ${content}, and demo content is not for a public host: ${origin}`);
    process.exit(1);
  }
  const { from, scheduled, drafts, versions, unmarked } = copyDemoContent(process.cwd(), content);
  console.log(`konzilo: copied the demo content in ${from} into ${content}`);
  for (const path of scheduled) console.log(`konzilo: left out ${path}, a post dated ahead, which only Compose schedules`);
  for (const path of drafts) console.log(`konzilo: left out ${path}, a draft, which only the live preview in Compose shows`);
  for (const path of versions) console.log(`konzilo: left out ${path}, a coming version, which only the editor in Compose holds`);
  for (const path of unmarked) console.log(`konzilo: left publishedWith out of ${path}, copied published, and so free of every publishing set`);
  const left = [...scheduled, ...drafts];
  // A site description that cannot be read is Astro's to report, at its start.
  let description = null;
  if (left.length > 0) {
    try {
      description = readSiteDescriptionWithoutTakenComponents(join(process.cwd(), SITE_DESCRIPTION_FILE));
    } catch {
      description = null;
    }
  }
  for (const warning of description ? leadsToLeftOut(description, from, left) : []) console.log(`konzilo: ${warning}`);
}
