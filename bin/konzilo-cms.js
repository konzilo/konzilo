#!/usr/bin/env node
// Write Sveltia's configuration for a site, from its description and where this
// copy of it runs, on a local start, at deploy and after a build in another
// design (src/build/editor-files.js). It is never committed, so
// nothing can drift (ADR 0029). The file is in the site's interface language, and
// beside it, `config.<language>.json` for a file `config.json`, is one in each
// language the interface comes in, which the editor takes for an editor who has
// chosen one (ADR 0066).
//
//   konzilo-cms <the site's folder> <the file to write>
//
// KONZILO_FORGEJO_ORIGIN, KONZILO_SITE_ORIGIN, KONZILO_REPOSITORY and KONZILO_OAUTH_CLIENT say
// where, and KONZILO_PREVIEW_ORIGIN where its live preview is, if it has one. KONZILO_SHARE_LINKS
// and the share links' ceilings say which share links the server allows and how long, as
// share-settings.js reads them (ADR 0032). Refuses a description the checker refuses. The aspect
// ratios of the site's design, for the frames an editor places an image's focal point by, come from
// its Astro configuration, which its installed code loads once, and so do its body styles, which it
// builds through the site's own Vite into `body.css` beside the file, for the Crepe field
// (src/field-body-styles.js), and takes away from there for a site that names none. The last of the
// site's migration steps goes with it (ADR 0091).

import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { siteAstroConfig } from '../src/astro/site-config.js';
import { INTERFACE_LANGUAGES } from '../src/catalogues.js';
import { cmsConfig } from '../src/cms/config.js';
import { designRatios } from '../src/design-ratios.js';
import { fieldBodyStyles } from '../src/field-body-styles.js';
import { lastStep, StepsRefused, stepsIn } from '../src/migrations/steps.js';
import { shareServerSettings } from '../src/share-settings.js';
import { readSiteDescription, SITE_DESCRIPTION_FILE } from '../src/site-description.js';

const [site, out] = process.argv.slice(2);
if (!site || !out) {
  console.error('usage: konzilo-cms <the site\'s folder> <the file to write>');
  process.exit(2);
}

const needed = (name) => {
  const value = process.env[name];
  if (!value) {
    console.error(`konzilo-cms: ${name} is not set`);
    process.exit(2);
  }
  return value;
};

let shareLinks;
try {
  shareLinks = shareServerSettings(process.env);
} catch (error) {
  console.error(`konzilo-cms: ${error.message}`);
  process.exit(2);
}

const description = readSiteDescription(join(resolve(site), SITE_DESCRIPTION_FILE));
// The last of the site's migration steps; none where they cannot be read, which the build says on
// *Publishing* (ADR 0091).
const lastStepOfSite = () => {
  try {
    return lastStep(stepsIn(resolve(site)));
  } catch (error) {
    if (error instanceof StepsRefused) return 0;
    throw error;
  }
};
const astro = await siteAstroConfig(resolve(site));
const bodyStyles = await fieldBodyStyles(resolve(site), astro);
const BODY_STYLES = 'body.css';
const place = {
  forgejo: needed('KONZILO_FORGEJO_ORIGIN'),
  site: needed('KONZILO_SITE_ORIGIN'),
  repository: needed('KONZILO_REPOSITORY'),
  clientId: needed('KONZILO_OAUTH_CLIENT'),
  preview: process.env.KONZILO_PREVIEW_ORIGIN || null,
  shareLinks,
  ratios: designRatios(astro),
  bodyStyles: bodyStyles && { stylesheet: BODY_STYLES, bodyClass: bodyStyles.bodyClass },
  steps: lastStepOfSite(),
};
// Each file is put in place whole, since an editor may load it meanwhile.
const inPlace = (file, text) => {
  writeFileSync(`${file}.new`, text);
  renameSync(`${file}.new`, file);
};
const write = (file, config) => inPlace(file, `${JSON.stringify(config, null, 2)}\n`);

mkdirSync(dirname(resolve(out)), { recursive: true });
const stylesheet = join(dirname(resolve(out)), BODY_STYLES);
if (bodyStyles) inPlace(stylesheet, bodyStyles.css);
else rmSync(stylesheet, { force: true });
write(out, cmsConfig(description, place));
for (const language of INTERFACE_LANGUAGES) write(out.replace(/(\.json)?$/, `.${language}.json`), cmsConfig(description, { ...place, language }));
