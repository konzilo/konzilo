// A site's Astro configuration as the core reads it outside Astro, as the editor's configuration
// is written (bin/konzilo-cms.js): loaded once, where the site's code is installed, as Astro loads
// it, for what Konzilo's integration in it holds, the aspect ratios of the site's design
// (src/design-ratios.js) and its body styles (src/field-body-styles.js).

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { INTEGRATION_NAME } from './integration-name.js';

// The names Astro looks for its configuration under, in its order, but for TypeScript's, which
// Node reads too.
export const CONFIG_FILES = ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.mts'];

// The Astro configuration of the site in `site`, its folder, { name, config, konzilo }: the file
// it is in, what it exports, and Konzilo's integration in it, or null; null for a site without
// one, or whose configuration cannot be loaded, which `warn(message)` is told, since the site's
// build would say more.
export async function siteAstroConfig(site, warn = (message) => console.warn(message)) {
  const name = CONFIG_FILES.find((one) => existsSync(join(site, one)));
  if (name === undefined) return null;
  // Loaded with the site's folder as the working folder, as Astro loads it, since a configuration
  // may name its files relative to it, as `fromDesign('./design/site.design.json')` does, and
  // the command that loads it may run elsewhere, as the builder does.
  let config;
  const here = process.cwd();
  try {
    process.chdir(site);
    ({ default: config } = await import(pathToFileURL(join(site, name)).href));
  } catch (error) {
    warn(`Konzilo could not read the site's Astro configuration from ${name}: ${error.message}`);
    return null;
  } finally {
    process.chdir(here);
  }
  const integrations = [config?.integrations ?? []].flat(Number.POSITIVE_INFINITY);
  return { name, config: config ?? {}, konzilo: integrations.find((one) => one?.name === INTEGRATION_NAME) ?? null };
}
