// The archive's manifest, `konzilo-archive.json`, the tar's first member (ADR 0006): what the
// archive is and every part it holds, by path, size and SHA-256, so that a reading checks the
// archive whole before it takes anything from it.
//
// Its shape, in format 1:
//
//   format                 1, a whole number, raised by each change to what an archive holds or how
//   kind                   `whole`, every secret kept; `scrubbed`, none; or `release`, the release
//                          in use alone, which no import takes
//   holds                  its parts, `["site"]`, `["release"]` or `["site", "release"]`: the site,
//                          that is its code, Forgejo's data and the service's, and the release in use
//   visitorsLeftOnServer   where it holds the site: whether visitors' submissions and consent
//                          records were left on the server, and so are not in it
//   site                   the site's name, a hostname's label
//   made                   the moment it was made, in UTC, to the second: `2026-12-08T09:38:05Z`
//   core                   the version of the core that made it
//   forgejo                the version of Forgejo that core pinned
//   hosts                  the hosts the site answered on, by which a local copy's is told (ADR 0002)
//   parts                  every member but the manifest, the instruction `README.md` first, each
//                          { path, size, sha256 }: its path in the tar, its size in bytes and the
//                          SHA-256 of its bytes in hexadecimal
//
// Every format keeps `format`, `core`, `forgejo` and `parts` as format 1 has them, so that a reader
// checks any archive it is given before it brings it forward.

import { majorOf } from '../launcher/pick.js';
import { ArchiveRefusal } from './refusal.js';

export const MANIFEST = 'konzilo-archive.json';
export const INSTRUCTION = 'README.md';

// The steps that bring an archive of an older format forward, as the service's data is brought
// forward (src/service/store.js): the step at index `n` brings format `n + 1` to `n + 2`, taking
// { manifest, folder }, the manifest and the folder its parts were read into, and giving the
// manifest the next format has, having changed the parts in the folder as that format holds them.
// With format 1 alone there is none.
export const FORMAT_STEPS = Object.freeze([]);

// The format an archive is written in: one more than the steps that lead to it.
export const formatOf = (steps) => steps.length + 1;
export const FORMAT = formatOf(FORMAT_STEPS);

export const KINDS = Object.freeze(['whole', 'scrubbed', 'release']);
const HOLDINGS = ['site', 'release'];

// A site's name, as its folder and its hostnames have it: a hostname's label, in lowercase.
const SITE_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const DIGEST = /^[0-9a-f]{64}$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

// The parts only a whole archive holds: Forgejo's keys and the seed's `state`.
const SECRET_AREAS = ['forgejo/keys/', 'state/'];

// Which of the archive's parts a path belongs to: `instruction`, `release` or `site`.
export const partOf = (path) => (path === INSTRUCTION ? 'instruction' : path.startsWith('release/') ? 'release' : 'site');

// What is wrong with `path` as a member's: `absolute`, `outside`, or null where it is a plain path
// within the tar's root, of names joined by `/`, none of them empty, `.` or `..`.
export function pathFault(path) {
  if (typeof path !== 'string' || path === '' || path.includes('\0')) return 'outside';
  if (path.startsWith('/')) return 'absolute';
  return path.split('/').some((name) => name === '' || name === '.' || name === '..') ? 'outside' : null;
}

// `version` as numbers and its pre-release's identifiers, or null where it is no version.
function versionParts(version) {
  const match = typeof version === 'string' ? VERSION.exec(version) : null;
  return match ? { numbers: match.slice(1, 4).map(Number), pre: match[4]?.split('.') ?? [] } : null;
}

// Below zero where `a` is older than `b`, zero where they are one, above where it is newer, as
// semantic versioning orders them.
export function compareVersions(a, b) {
  const [one, other] = [versionParts(a), versionParts(b)];
  for (const index of [0, 1, 2]) if (one.numbers[index] !== other.numbers[index]) return one.numbers[index] - other.numbers[index];
  if (one.pre.length === 0 || other.pre.length === 0) return other.pre.length - one.pre.length;
  for (let index = 0; index < Math.max(one.pre.length, other.pre.length); index += 1) {
    const [x, y] = [one.pre[index], other.pre[index]];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const [m, n] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (m && n) return Number(x) - Number(y);
    if (m !== n) return m ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export const isVersion = (value) => versionParts(value) !== null;

const unreadable = (what) => new ArchiveRefusal('manifest', `the archive's manifest, ${MANIFEST}, cannot be read: ${what}. The archive was not made by Konzilo, or it is damaged`);

// The manifest in `text`, checked as far as every format keeps it, against the reader's `format`
// and the versions of its core and of the Forgejo it pins: a manifest of a newer format, or from a
// newer core or Forgejo, is refused.
export function manifestFrom(text, { format, core, forgejo }) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw unreadable('it is not JSON');
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) throw unreadable('it is not an object');
  if (!Number.isInteger(manifest.format) || manifest.format < 1) throw unreadable('its format is not a whole number');
  if (manifest.format > format) {
    throw new ArchiveRefusal('newer-format', `this archive is of format ${manifest.format}, newer than format ${format}, the newest this Konzilo, ${core}, reads. Import it with the core that made it${isVersion(manifest.core) ? `, ${manifest.core},` : ''} or a later one`, { core: isVersion(manifest.core) ? manifest.core : null });
  }
  if (!isVersion(manifest.core)) throw unreadable('it names no version of the core that made it');
  if (!isVersion(manifest.forgejo)) throw unreadable('it names no version of the Forgejo that made it');
  if (compareVersions(manifest.core, core) > 0) {
    throw new ArchiveRefusal('newer-core', `this archive was made by Konzilo ${manifest.core}, newer than this one, ${core}, and the service's data only goes forward. Import it with Konzilo ${manifest.core} or later, of the major ${majorOf(manifest.core)}: Konzilo's command takes one that reads it, on a computer and on a server alike, where the site's package.json names that major as engines.konzilo, once the release address lists it`, { core: manifest.core });
  }
  if (compareVersions(manifest.forgejo, forgejo) > 0) {
    throw new ArchiveRefusal('newer-forgejo', `this archive was made with Forgejo ${manifest.forgejo}, newer than ${forgejo}, the one this Konzilo pins, and Forgejo's database only goes forward. Import it with a core that pins Forgejo ${manifest.forgejo} or later`);
  }
  const fault = partsFault(manifest.parts);
  if (fault) throw unreadable(fault);
  return manifest;
}

function partsFault(parts) {
  if (!Array.isArray(parts)) return 'it lists no parts';
  const seen = new Set();
  for (const part of parts) {
    if (part === null || typeof part !== 'object') return 'a part of it is not an object';
    const { path, size, sha256 } = part;
    if (typeof path !== 'string' || path === MANIFEST || pathFault(path) !== null) return `it names a part by a path no archive holds, ${JSON.stringify(path)}`;
    if (seen.has(path)) return `it names ${path} twice`;
    seen.add(path);
    if (!Number.isSafeInteger(size) || size < 0) return `it gives ${path} no size`;
    if (typeof sha256 !== 'string' || !DIGEST.test(sha256)) return `it gives ${path} no SHA-256`;
  }
  return null;
}

// What is wrong with `manifest` as the current format has it, or null.
export function manifestFault(manifest) {
  const { kind, holds, visitorsLeftOnServer, site, made, hosts, parts } = manifest;
  if (!KINDS.includes(kind)) return `its kind is ${JSON.stringify(kind)}, not ${KINDS.join(', ')}`;
  if (!Array.isArray(holds) || holds.length === 0 || new Set(holds).size !== holds.length || holds.some((one) => !HOLDINGS.includes(one))) return 'it does not say whether it holds the site, the release or both';
  if (holds.join() !== HOLDINGS.filter((one) => holds.includes(one)).join()) return 'it names the site after the release';
  if (kind === 'release' ? holds.join() !== 'release' : !holds.includes('site')) return `an archive of the kind ${kind} cannot hold ${holds.join(' and ')}`;
  if (holds.includes('site') ? typeof visitorsLeftOnServer !== 'boolean' : Object.hasOwn(manifest, 'visitorsLeftOnServer')) return 'it does not say whether visitors\' data was left on the server, or says it of the release alone';
  if (typeof site !== 'string' || !SITE_NAME.test(site)) return 'its site\'s name is not a hostname\'s label';
  if (typeof made !== 'string' || !MOMENT.test(made) || Number.isNaN(Date.parse(made))) return 'it gives no moment in UTC at which it was made';
  if (!Array.isArray(hosts) || hosts.some((host) => typeof host !== 'string' || host === '')) return 'it does not list the hosts the site answered on';
  const fault = partsFault(parts);
  if (fault) return fault;
  if (parts[0]?.path !== INSTRUCTION) return `it does not name the instruction, ${INSTRUCTION}, first`;
  for (const { path } of parts.slice(1)) {
    const area = partOf(path);
    if (area === 'instruction') return `it names ${INSTRUCTION} twice`;
    if (!holds.includes(area)) return `it holds ${path}, of the ${area}, which it says it does not hold`;
    if (kind !== 'whole' && SECRET_AREAS.some((secret) => path.startsWith(secret))) return `a ${kind} archive holds ${path}, which only a whole one holds`;
  }
  return null;
}

// `manifest`, checked as the current format has it, or refused.
export function checkedManifest(manifest) {
  const fault = manifestFault(manifest);
  if (fault) throw unreadable(fault);
  return manifest;
}
