// The Konzilo release a design is made for, and the steps that bring one made for an older release
// forward (ADR 0100, ADR 0091): a release that renames or removes a value or a setting carries a step
// that writes the design as that release reads it, so that a design, once made, is never lost. A
// design made for a newer release is not read, since what it holds may mean something else there.

import { isDeepStrictEqual } from 'node:util';

import { coreVersion } from '../archive/version.js';
import { designText, inOrder, isTooDeep } from './files.js';
import { DEFAULT_DESIGN } from './whole.js';

/**
 * The steps, in the releases' order, each `{ release, forward }`: the release whose shape it gives a
 * design, by its major, such as `1`, and below 1.0.0 its minor too, such as `0.46`, and what makes a
 * design of the release before it one of this. `forward()` is given a design whose `values`,
 * `settings` and `assets`, those it has, are objects, not yet checked, and returns it anew. No release
 * has needed one yet.
 */
export const DESIGN_STEPS = Object.freeze([]);

const RELEASE = /^(?:0\.(0|[1-9]\d*)|([1-9]\d*))$/;
const ordered = (release) => {
  const [, minor, major] = RELEASE.exec(release);
  return major === undefined ? [0, Number(minor)] : [Number(major), 0];
};

/** Whether the release `one` is newer than the release `other`, each as a design names it. */
export function isNewer(one, other) {
  const [a, b] = [ordered(one), ordered(other)];
  return a[0] === b[0] ? a[1] > b[1] : a[0] > b[0];
}

/** Whether a design names a release at all. */
export const namesRelease = (design) => typeof design?.konzilo === 'string' && RELEASE.test(design.konzilo);

/** A version of the core's, such as `0.45.2`, as a design names it: `0.45`, or the major alone. */
export function releaseOf(version) {
  const [major, minor] = version.split('.');
  return major === '0' ? `0.${minor}` : major;
}

/**
 * The release that runs, as a design names it. Between two releases the core may already hold the
 * format of the one to come, which its own default design then names.
 */
export function runningRelease() {
  const own = releaseOf(coreVersion());
  return isNewer(DEFAULT_DESIGN.konzilo, own) ? DEFAULT_DESIGN.konzilo : own;
}

const between = (design, runs, steps) => steps.filter(({ release }) => isNewer(release, design.konzilo) && !isNewer(release, runs));

/**
 * A design as the release `runs` reads it: brought through each step after the release it names, and
 * named by the one that runs.
 */
export function broughtForward(design, { runs = runningRelease(), steps = DESIGN_STEPS } = {}) {
  return { ...between(design, runs, steps).reduce((given, step) => step.forward(given), design), konzilo: runs };
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The design's file of a site, `text`, brought forward as a migration of the site's content does
 * (ADR 0091): `{ text, by }`, its new text and the names of the steps that changed it; or null where
 * no step changes it, which also a file that is no design is, left for the build to refuse. A step
 * that changes nothing but the release a design names is no change to save, since each build reads it
 * brought forward.
 */
export function designTextForward(text, { runs = runningRelease(), steps = DESIGN_STEPS } = {}) {
  let design;
  try {
    design = JSON.parse(text);
  } catch {
    return null;
  }
  if (isTooDeep(design) || !namesRelease(design) || !['values', 'settings', 'assets'].every((part) => design[part] === undefined || isObject(design[part]))) return null;
  const by = [];
  let brought = design;
  for (const step of between(design, runs, steps)) {
    const next = step.forward(brought);
    if (!isDeepStrictEqual(next, brought)) by.push(`design-${step.release}`);
    brought = next;
  }
  return by.length === 0 ? null : { text: designText(inOrder({ ...brought, konzilo: runs })), by };
}
