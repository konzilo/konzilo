// The public site a build is made for: the language the site
// description declares, and the origin of the public host, which the build's
// environment names in KONZILO_ORIGIN. A live site sets it to its public host;
// locally the site's configuration sets it to the address Astro's dev server
// answers at. A preview's build is made for the same origin as the public
// site's, so a post's address on the public host is the same in it.
//
// Content files keep paths from the site's root; only the built
// pages make them absolute, from the origin, as `new URL(path, origin)` or
// `new URL(path, Astro.site)` does.

import { resolve } from 'node:path';
import { languageTag, SITE_DESCRIPTION_FILE } from '../site-description.js';
import { describedSite, pageLanguage } from './languages.js';
import { isLocalOrigin, LOCAL_NAMES } from '../local-names.js';

// The variable of the build's environment that names the public host.
export const ORIGIN = 'KONZILO_ORIGIN';

// The origin of the public host the build is made for: `https://` and the
// host, with a port where it is not 443, or, for a local copy, `http://` and a
// local name, with a port or without, which browsers treat as secure
// (local-names.js). Throws, naming what to set, when the environment names
// none, or names something else.
export function origin(environment = process.env) {
  const value = environment[ORIGIN];
  const example = 'such as https://www.example.com';
  if (value === undefined || value === '') {
    throw new Error(`Konzilo builds every page for the site's public host: set ${ORIGIN} to the origin of the public host the site is built for, ${example}`);
  }
  let url = null;
  try {
    url = new URL(value);
  } catch {
    // Not an address at all.
  }
  if (url === null || !(url.protocol === 'https:' || isLocalOrigin(value)) || url.origin !== value) {
    throw new Error(`${ORIGIN} must be the origin of the public host the site is built for, https:// and the host in lowercase with no path, ${example}, or for a local copy http:// and ${LOCAL_NAMES}, with a port or without, not ${JSON.stringify(value)}`);
  }
  return value;
}

// Whether this is a live preview's dev server, which is at the root of a host
// of its own, as the public site is, and has none of what the public site offers
// the world (ADR 0032).
export function isLivePreview(environment = process.env) {
  return environment.KONZILO_PREVIEW === '1';
}

// Whether a build below `base` is the public site's, which is built at the
// root, and not a preview's, which is built below a base of its own or is a
// live preview's.
export function isPublicBuild(base, environment = process.env) {
  return base === '/' && !isLivePreview(environment);
}

const made = new Map();

// What a site's templates, and the core's own components, need to know of
// the public site: `{ locale, languageTag, timeZone, origin }`, the site's
// language as its locale (null when the description declares none) and as
// its language tag, its time zone by its IANA name, UTC when the description
// declares none, which a template may hand on, such as to a design system,
// and the public host's origin. Given `url`, Astro.url, the
// language is that of the page at the address: on a site in
// several languages the language of its prefix below the site's base, or
// the main language for a page below none; without one, and on a site in one
// language, the site's own. It reads the site's own description,
// site-description.json at the root of the site repository, once per
// process, as the collections do: restart Astro's dev server when the
// description changes.
export function publicSite(url = null) {
  const file = resolve(SITE_DESCRIPTION_FILE);
  const host = origin();
  const key = `${file}\n${host}`;
  if (!made.has(key)) {
    const { language, languages, timeZone } = describedSite();
    made.set(key, { site: Object.freeze({ locale: language, languageTag: languageTag(language), timeZone, origin: host }), languages });
  }
  const { site, languages } = made.get(key);
  if (url === null || languages.length <= 1) return site;
  // Below the base a build is made for, which Vite gives the site's pages.
  const { locale } = pageLanguage(url.pathname, languages, import.meta.env?.BASE_URL ?? '/');
  return Object.freeze({ locale, languageTag: languageTag(locale), timeZone: site.timeZone, origin: host });
}

// The language tag of `language`, as a template's helper takes it: the page's address,
// Astro.url, whose language it takes (publicSite()), or a language tag such as `sv-SE`, or a
// locale such as `sv_SE`, written as a tag.
export function languageTagOf(language) {
  if (language instanceof URL) return publicSite(language).languageTag;
  if (typeof language === 'string' && language !== '') return languageTag(language);
  throw new Error('longDate(), longMoment(), ordered(), documentOf(), metaLine(), postalAddress() and countryName() take the page\'s language as its address, Astro.url, or a language tag, such as sv-SE');
}
