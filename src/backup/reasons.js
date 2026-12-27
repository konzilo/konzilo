// Why a backup to a destination failed (ADR 0099), as the backup's state names it and the
// *Publishing* page says it to an Admin, each by the key of its words in the catalogues. Whatever
// restic or the backup's program said besides goes to the backup's log alone, in its own words.

export const REASON = Object.freeze({
  // The backup's key does not open the destination's repository.
  key: 'key',
  // The destination holds no repository, as before its first backup, which makes one.
  none: 'none',
  // The destination holds what restic wrote, and nothing opens it: none of its keys its configuration,
  // or no configuration.
  damaged: 'damaged',
  // The destination opens, and holds what the key that opens it does not read, such as every backup
  // from before its configuration was replaced, beside which restic makes no backup.
  foreign: 'foreign',
  // The destination could not be reached.
  unreachable: 'unreachable',
  // restic took in less than the whole archive, and the snapshot it saved was let go.
  cut: 'cut',
  // The saves were held for longer than a save waits, and let go before the copy was done.
  held: 'held',
  // The backup was kept from renewing its hold on the saves, so that a save may have gone through
  // while the parts were copied.
  lapsed: 'lapsed',
  // A purge waited, ran or was unfinished, or ran while the parts were copied.
  purge: 'purge',
  // Another collection, a backup's or an export's, ran for longer than a backup waits for it.
  busy: 'busy',
  // A build ran for longer than a collection waits for one.
  building: 'building',
  // Anything else restic said.
  restic: 'restic',
  // Anything else that broke.
  broke: 'broke',
});

// The reasons of a backup that was not tried, since it waits for something else of the site's to end,
// and is tried again a few minutes later: no failure of the destination's nor of the backup's, which
// the backup's state says apart from one, and the site's status address tells only once the backup is
// overdue (service/status-address.js).
export const WAITED_FOR = Object.freeze(new Set([REASON.purge, REASON.busy, REASON.building]));

// The key of each reason's words, `backup.reasonOther` for those with none of their own.
const WORDS = Object.freeze({
  [REASON.key]: 'backup.reasonKey',
  [REASON.damaged]: 'backup.reasonDamaged',
  [REASON.foreign]: 'backup.reasonForeign',
  [REASON.unreachable]: 'backup.reasonUnreachable',
  [REASON.cut]: 'backup.reasonCut',
  [REASON.held]: 'backup.reasonHeld',
  [REASON.lapsed]: 'backup.reasonLapsed',
  [REASON.purge]: 'backup.reasonPurge',
  [REASON.busy]: 'backup.reasonBusy',
  [REASON.building]: 'backup.reasonBuilding',
});

// The key of the words `reason` is said in.
export const reasonWords = (reason) => (Object.hasOwn(WORDS, reason) ? WORDS[reason] : 'backup.reasonOther');
