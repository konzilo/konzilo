// The site's code as a program runs it (ADR 0031, ADR 0032): the builder and the live preview each
// prepare a copy of their own at a start, from the site's folder as it now is, in their work
// folder, with its dependencies installed only when what they are installed from has changed
// (compose/builder/prepare-site.sh), and without what a site repository holds of a local copy's
// content or its own demo content, which reach them as source instead.
//
// A site with no templates of its own runs Konzilo's built-in templates (ADR 0011): its copy has
// them laid in, from the release in use, so that the copy is what a twin whose built-in templates
// were written out would give. A site that lists the core or Astro among its packages is refused
// first, since both come from Konzilo's images.

import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { layBuiltInTemplates } from './built-in-templates.js';
import { CONTENT } from './site-left-out.js';
import { packagesRefusal } from './site-packages.js';

const run = promisify(execFile);
const PREPARE = fileURLToPath(new URL('../compose/builder/prepare-site.sh', import.meta.url));

// Prepares the copy in `work`, the program's work folder, from `site`, the site's folder, with its
// content and demo content where `content` says, as a developer's copy has them; done once the copy
// and its dependencies are there, and rejected where the site lists a package of Konzilo's or the
// script fails. What the script said though it ended well goes to the program's log, such as that the
// packages could not be installed anew and the program goes on with them as they were.
export async function prepareSiteCode(work, site = '/site', { content = false } = {}) {
  const refused = packagesRefusal(readFileSync(join(site, 'package.json'), 'utf8'));
  if (refused) throw new Error(refused);
  const { stderr } = await run('sh', [PREPARE, work, ...(content ? [] : CONTENT.map((name) => `--exclude=./${name}`))], { cwd: site, maxBuffer: 1024 * 1024 * 64 });
  if (stderr.trim() !== '') console.error(stderr.trim());
  layBuiltInTemplates(join(work, 'site'), { site });
}
