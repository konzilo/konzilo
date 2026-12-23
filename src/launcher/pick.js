// Which core release to take (ADR 0011, ADR 0013): the newest release of the major a site's files
// name, never a pre-release, never one older than the release in use. The launcher takes the
// release it runs by it, and `konzilo update` on a server and its timer the release they update to,
// so that a computer and a server never differ in what they take. Versions are Semantic
// Versioning 2.0.0's, and below 1.0.0 the minor stands for the major, as npm reads `^0.43`, since
// nothing is guaranteed there.
//
// This module and the rest of src/launcher/ import nothing but Node's own, since the computer's
// script carries them as they are (compose/konzilo-computer.sh).

const NUMBER = '(0|[1-9]\\d*)';
const IDENTIFIER = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const VERSION = new RegExp(`^v?${NUMBER}\\.${NUMBER}\\.${NUMBER}(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`);

// The version `text` names, a release's tag `vX.Y.Z` or `X.Y.Z`, with a pre-release's identifiers
// where it has them, numbers as numbers: { major, minor, patch, pre }, or null for anything that is
// no version. Build metadata is read past, as precedence ignores it.
export function versionOf(text) {
  const found = VERSION.exec(String(text ?? ''));
  if (!found) return null;
  const [, major, minor, patch, pre] = found;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: pre ? pre.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)) : [],
  };
}

// The version `text` names as `X.Y.Z`, with its pre-release where it has one.
export const plainVersion = (text) => String(text).replace(/^v/, '').replace(/\+.*$/, '');

// Semantic Versioning's precedence of `a` and `b`, each a version or a tag: negative where `a` comes
// first, positive where `b` does, 0 where neither, as a sort takes it.
export function compareVersions(a, b) {
  const [one, other] = [versionOf(a), versionOf(b)];
  if (!one || !other) throw new Error(`not a version: ${one ? b : a}`);
  for (const part of ['major', 'minor', 'patch']) if (one[part] !== other[part]) return one[part] < other[part] ? -1 : 1;
  if (one.pre.length === 0 || other.pre.length === 0) return other.pre.length - one.pre.length;
  for (let at = 0; at < Math.max(one.pre.length, other.pre.length); at += 1) {
    const [x, y] = [one.pre[at], other.pre[at]];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

// A major as a site's files name it, and as majorOf() gives it: a whole number from 1, or below
// 1.0.0 the minor after `0.`, with no leading zero.
export const MAJOR = new RegExp(`^(?:[1-9]\\d*|0\\.${NUMBER})$`);

// How a major is named, as a refusal or a usage says it.
export const MAJOR_FORM = 'such as "1", or below 1.0.0 the minor, such as "0.43"';

// Whether `text` is a major as a site's files name it, such as `1` or `0.43`.
export const isMajor = (text) => typeof text === 'string' && MAJOR.test(text);

// The major of the version `text` as a site's files name it: `1` for 1.4.2, and below 1.0.0 the
// minor, `0.43` for 0.43.2.
export function majorOf(text) {
  const version = versionOf(text);
  if (!version) throw new Error(`not a version: ${text}`);
  return version.major === 0 ? `0.${version.minor}` : String(version.major);
}

// The precedence of the majors `a` and `b`, each as a site's files name it, `1` or `0.43`, as
// compareVersions() gives it of their first releases: negative where `a` is the older.
export const compareMajors = (a, b) => compareVersions(...[a, b].map((major) => (major.includes('.') ? `${major}.0` : `${major}.0.0`)));

// The release to take of `releases`, the versions or tags a release address lists, for a site whose
// files name the major `major`, `1` or `0.43`, or any major where it is null, with `inUse` the
// release in use or null: the newest that is of that major, no pre-release, and not older than
// `inUse`, which may be `inUse` itself, as `X.Y.Z`; or null where none is, such as where the
// major has no release, or where a site's files name an older major than the release in use.
// `bound`: `minor` keeps the pick within the minor of `inUse`, as the update timer does while a
// newer minor waits for its hour, so that it holds no patch back; null keeps it to the major alone.
export function releaseToTake({ releases, major, inUse, bound = null }) {
  if (bound !== null && bound !== 'minor') throw new Error(`no bound of a release's pick: ${bound}`);
  const within = bound !== null && inUse != null ? versionOf(inUse) : null;
  let taken = null;
  for (const listed of releases) {
    const version = versionOf(listed);
    if (!version || version.pre.length > 0) continue;
    if (major != null && majorOf(listed) !== major) continue;
    if (inUse != null && compareVersions(listed, inUse) < 0) continue;
    if (within && (version.major !== within.major || version.minor !== within.minor)) continue;
    if (taken === null || compareVersions(listed, taken) > 0) taken = plainVersion(listed);
  }
  return taken;
}
