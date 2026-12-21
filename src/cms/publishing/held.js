// The words of a member its publishing set holds back (ADR 0084), by their names in the catalogues,
// which the publish status and the live preview's toolbar both say: why it is held, and how the
// member that holds it is named. It imports nothing, so that the preview's gate reads it as the
// editor does.

/**
 * The name of the words that say why a member is held back, by `heldBy`, as the intake reports it:
 * its holder is refused, waits for Forgejo to name who saved it (ADR 0008), waits for triggers, is
 * a coming version that waits for its post (ADR 0098), is due at a later moment that is known, or
 * is still a draft.
 */
export function heldWords({ why, at }) {
  if (why === 'refused') return 'publishing.heldRefused';
  if (why === 'unconfirmed') return 'publishing.heldUnconfirmed';
  if (why === 'triggers') return 'publishing.heldTriggers';
  if (why === 'post-unpublished') return 'publishing.heldPost';
  return why === 'moment' && at ? 'publishing.heldMoment' : 'publishing.heldDraft';
}

/**
 * The name of the words that name a holder by its `title`: the member's own translation, a coming
 * version, whose title is its post's, or a post.
 */
export function holderWords({ translation, versionOf }) {
  if (translation) return 'publishing.holderTranslation';
  return versionOf === undefined ? 'publishing.holder' : 'publishing.holderVersion';
}
