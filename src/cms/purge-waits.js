// What an Admin's purge that waits may wait for but the forms that are open, as the service names it
// (purge/waits.js), and what the editor says of it (ADR 0078): `dialog`, in the dialog of the Admin who
// purges, and `form`, in a form that is shut meanwhile. One table for both, so that a thing more to wait
// for is added in one place here. Each text is named whole, as the catalogues ask of the editor's code.
// What this version does not know, as of a service updated since the tab was loaded, is told as waiting
// for the forms.
export const PURGE_WAITS_FOR = Object.freeze({
  update: { dialog: 'deleted.purgeWaitsForUpdate', form: 'lock.shutWaitingForUpdate' },
  backup: { dialog: 'deleted.purgeWaitsForBackup', form: 'lock.shutWaitingForBackup' },
  export: { dialog: 'deleted.purgeWaitsForExport', form: 'lock.shutWaitingForExport' },
  build: { dialog: 'deleted.purgeWaitsForBuild', form: 'lock.shutWaitingForBuild' },
});
