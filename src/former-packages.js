// The packages a site depends on that are made for the core's package by its former name,
// `@kntnt/konzilo` (ADR 0011), as the site's lock, `package-lock.json`, says of each. What such a package
// imports by that name resolves nowhere, and the build that meets it stops in a bundler's words, so the
// site is told of the package. It is a warning, never a refusal, since the lock does not say whether
// anything the site uses of the package reaches such an import.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { formerStyles } from './former-styles.js';
import { lineOf } from './json-line.js';
import { FORMER, PACKAGE } from './launcher/release-package.js';

const LOCK = 'package-lock.json';
const WITHIN = 'node_modules/';
// What an installed package names other packages under, as npm writes it down in the lock.
const LISTS = ['dependencies', 'optionalDependencies', 'peerDependencies'];

// What the site in `folder` is told of such packages, a line for each, as GNU writes a warning of a
// file's line; none where it has no lock, or one that is no JSON, which npm says of its own.
export function formerPackages(folder) {
  let text;
  let packages;
  try {
    text = readFileSync(join(folder, LOCK), 'utf8');
    packages = JSON.parse(text)?.packages ?? {};
  } catch {
    return [];
  }
  const names = (one, name) => LISTS.some((list) => Object.hasOwn(one?.[list] ?? {}, name));
  return Object.entries(packages)
    .filter(([path, one]) => path.includes(WITHIN) && names(one, FORMER) && !names(one, PACKAGE))
    .map(([path, { version }]) => {
      const called = `${path.slice(path.lastIndexOf(WITHIN) + WITHIN.length)}${version ? ` ${version}` : ''}`;
      return `${LOCK}:${lineOf(text, 'packages', path)}: warning: the package ${called} is made for ${FORMER}, the former name of ${PACKAGE}, which resolves nowhere now: take a version of it made for ${PACKAGE}, or do without it`;
    });
}

// What the site in `folder`, whose pages are made, is told that stops nothing, as lines: the former names
// in its own styles, and the packages made for the core by its former name.
export const formerNamesTold = (folder) => [...formerStyles(folder), ...formerPackages(folder)];
