// What an update that did not come up restores (ADR 0013): the backup it took first, where Forgejo
// or the service had already moved their data forward, which the previous version cannot read
// back; nothing otherwise, so that no save made since is lost. Data has moved where a version its
// database counts is higher after than before, a migration more is recorded, or a database is
// there that was not.

// The parts whose data `after` holds further forward than `before`, each as data-versions.js reads
// them: { forgejo: { version, forgejo_version, migrations } | null, service: number | null }.
export function movedParts(before, after) {
  const moved = [];
  const forgejo = (Object.entries(after?.forgejo ?? {})).some(([key, value]) => value > (before?.forgejo?.[key] ?? -1));
  if (forgejo || (before?.forgejo == null && after?.forgejo != null)) moved.push('forgejo');
  if ((after?.service ?? -1) > (before?.service ?? -1)) moved.push('service');
  return moved;
}

// The update's choice for `before` and `after`, the data's versions before the update and once the
// new version has stopped: { restore, moved }, `restore` whether the backup is taken in again and
// `moved` the parts whose data moved forward, `forgejo` and `service`.
export function restoreChoice({ before, after }) {
  const moved = movedParts(before, after);
  return { restore: moved.length > 0, moved };
}
