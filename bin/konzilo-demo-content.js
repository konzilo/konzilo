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
import { resolve } from 'node:path';
import { copyDemoContent } from '../src/demo-content.js';
import { saidOfDemoContent } from '../src/demo-content-said.js';
import { isLocalOrigin } from '../src/local-names.js';

const content = resolve(process.env.KONZILO_CONTENT ?? 'content');

const origin = process.env.KONZILO_ORIGIN;
// A local copy's, by any of the names it may go by, or none given.
const local = origin === undefined || isLocalOrigin(origin);

if (!existsSync(content)) {
  if (!local) {
    console.error(`konzilo: no content in ${content}, and demo content is not for a public host: ${origin}`);
    process.exit(1);
  }
  const copied = copyDemoContent(process.cwd(), content);
  for (const line of saidOfDemoContent(process.cwd(), content, copied)) console.log(`konzilo: ${line}`);
}
