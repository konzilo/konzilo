// The record of purges a backup destination holds (ADR 0099), beside its snapshots, so that a
// restore makes again every purge made since the snapshot it restores, before the site opens, and
// nothing purged comes back. Unlike the record of purges in the source repository (ADR 0078), which
// says who purged and when and nothing of what, it holds what each purge took, the entry's path or
// the passage, since a purge cannot be made again without it; but only for as long as the
// destination holds a snapshot made before the purge, which holds all of that and more, so that it
// keeps a purged passage no longer than the backups do. `purges.json`:
//
//   { "purges": [{ "id", "at", "done", "by": { "login", "name" }, "request" }, …] }
//
// `at` is when the Admin asked for the purge, as the source's record notes it, `done` when its
// program had made it, and `request` what it took, { path, kind, collection } of a deleted entry
// or { passage }.

const isMoment = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

// What a purge took, as its request named it, or null for what names nothing a purge takes.
function requestOf(request) {
  if (typeof request?.passage === 'string' && request.passage.trim() !== '') return { passage: request.passage };
  if (typeof request?.path === 'string' && request.path !== '') {
    return { path: request.path, ...(typeof request.kind === 'string' ? { kind: request.kind } : {}), ...(typeof request.collection === 'string' ? { collection: request.collection } : {}) };
  }
  return null;
}

// A purge made, as the record holds it, or null for what is no purge made.
export function purgeMade(made) {
  const request = requestOf(made?.request);
  if (typeof made?.id !== 'string' || !isMoment(made.at) || !isMoment(made.done) || typeof made.by?.login !== 'string' || request === null) return null;
  return { id: made.id, at: made.at, done: made.done, by: { login: made.by.login, name: typeof made.by.name === 'string' ? made.by.name : made.by.login }, request };
}

// The record a file holds, { purges }, oldest first, or an empty one where it holds none, or
// something else.
export function purgesRecord(text) {
  let read;
  try {
    read = JSON.parse(text ?? 'null');
  } catch {
    read = null;
  }
  const purges = (Array.isArray(read?.purges) ? read.purges : []).map(purgeMade).filter(Boolean);
  return { purges: [...new Map(purges.map((one) => [one.id, one])).values()].sort((a, b) => Date.parse(a.done) - Date.parse(b.done)) };
}

// The file of a record.
export const purgesFile = (record) => `${JSON.stringify({ purges: record.purges }, null, 2)}\n`;

// `record` with the purge `made`, once, and without each purge made before `oldest`, the moment of
// the oldest snapshot the destination holds, or null where it holds none: no snapshot it restores
// holds what such a purge took, so it need not be made again. A destination that holds no snapshot
// keeps every purge, as its first backup may come after them.
export function recordWith(record, made = null, { oldest = null } = {}) {
  const added = made === null ? null : purgeMade(made);
  const purges = [...record.purges.filter((one) => one.id !== added?.id), ...(added ? [added] : [])];
  const kept = oldest === null ? purges : purges.filter((one) => Date.parse(one.done) >= Date.parse(oldest));
  return { purges: kept.sort((a, b) => Date.parse(a.done) - Date.parse(b.done)) };
}

// The purges a restore makes again, oldest first: each of the destination's `record` that the
// snapshot's own record of purges, `held`, its source repository's, as record.js reads it, does not
// note, by when it was asked for and by whom, as every purge notes itself there.
export function purgesToMakeAgain(record, held) {
  const noted = new Set((held?.purges ?? []).map(({ at, by }) => `${Date.parse(at)}\0${by?.login}`));
  return record.purges.filter(({ at, by }) => !noted.has(`${Date.parse(at)}\0${by.login}`));
}
