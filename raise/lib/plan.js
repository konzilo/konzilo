// A raise (ADR 0014): a site made by the release before, filled, and taken to this checkout's own
// release as its owner or its developer takes one. This says which release it goes from, which it
// goes to and by which path, from the releases that are out and the checkout's version alone, so that
// a release changes nothing here.

import { compareVersions, majorOf, releaseToTake, versionOf } from '../../src/launcher/pick.js';

// The newest release of `listed`, the published ones, before `version`, or null.
export const releaseBefore = ({ listed, version }) => releaseToTake({ releases: listed.filter((one) => versionOf(one) && compareVersions(one, version) < 0), major: null, inUse: null });

// The raise of a checkout whose versions are `versions`, its own and its stand-ins', as
// server/lib/candidate.js gives them, with the releases `listed` out: { from, made, to, broken },
// `from` the release before, which is fetched, `made` null; `to` the release raised to, { version,
// role }, the candidate, or, where a release of the checkout's own version is out already, as it is
// between two releases, that release raised to the stand-in of the next major; and `broken` the
// stand-in that does not come up, by which a raise is brought back.
//
// `within`: the path within a major, which a release before of another major does not allow, proved
// between what the checkout makes itself: the candidate, `made` its role, stands for the release
// before, and is raised to the stand-in of its next patch.
export function raiseOf({ versions, listed, within = false }) {
  if (within) return { from: versions.this, made: 'candidate', to: { version: versions.patch, role: 'patch' }, broken: versions.after };
  if (listed.some((one) => versionOf(one) && compareVersions(one, versions.this) === 0)) return { from: versions.this, made: null, to: { version: versions.major, role: 'major' }, broken: versions.after };
  const from = releaseBefore({ listed, version: versions.this });
  if (from === null) throw new Error(`there is no release before ${versions.this} to raise a site from: the release address lists ${listed.join(', ') || 'none'}`);
  return { from, made: null, to: { version: versions.this, role: 'candidate' }, broken: versions.after };
}

// The path a site takes from the release `from` to `to`, on the design `design`, `own` or `built-in`,
// at `place`, a `server` or a developer's `computer`; `timer`, whether the release before has an
// update timer: { way, names, changes }, `names` the major its files are to name first, or null, and
// `changes` which files of the site's the path itself changes. The ways:
//
//   timer    the server's update timer takes it by itself
//   update   the owner's `konzilo update`
//   files    the site's files name the new major, in a commit of their developer's, and then
//            `konzilo update` on a server, `konzilo up` on a computer
//   owner    the owner's `konzilo update --major`, on the built-in design, which has no developer
//   up       `konzilo up`
export function pathOf({ from, to, design, place, timer = false }) {
  const major = majorOf(to);
  if (majorOf(from) === major) return { way: place === 'computer' ? 'up' : timer ? 'timer' : 'update', names: null, changes: [] };
  return { way: design === 'built-in' && place === 'server' ? 'owner' : 'files', names: major, changes: ['package.json'] };
}
