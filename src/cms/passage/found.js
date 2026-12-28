// What the *Purge a passage* page makes of a search's answer, and of what a purge changed (ADR 0078).

// What of an answer the page shows: { current, old, published, before, elsewhere, nothing, purges }. `current`:
// the files whose current version holds the passage. `old`: those whose old revisions alone do.
// `published`: the files of the published site that hold it. `before`: { paths, count }, the files
// whose old versions as they were published still hold it though the source does nowhere, as a purge
// that did not reach them leaves them, or null. `elsewhere`: what beside `main` holds it, such as a
// branch, by its name in Forgejo. `nothing`: whether nothing holds it. `purges`: whether it can be purged,
// as neither a current version, nor the published site, nor anything beside `main` holds it.
export function shownOf(found) {
  const current = found.files.filter((file) => file.current);
  const old = found.files.filter((file) => !file.current);
  const published = Array.isArray(found.published) ? found.published : [];
  const before = found.publishedBefore?.count > 0 ? found.publishedBefore : null;
  const elsewhere = Array.isArray(found.elsewhere) ? found.elsewhere : [];
  const nothing = found.counted.files === 0 && found.counted.messages === 0 && published.length === 0 && before === null && elsewhere.length === 0;
  return { current, old, published, before, elsewhere, nothing, purges: !nothing && current.length === 0 && published.length === 0 && elsewhere.length === 0 };
}

// What a purge that is done changed, as refusals.js words it, { name, values }, by its `changed`: the
// files published before, where it changed those alone.
export function changedIn(changed) {
  const { files = 0, revisions = 0, messages = 0, published = 0 } = changed ?? {};
  if (revisions === 0 && messages === 0 && published > 0) return { name: 'passage.purgedPublished', values: { files: published } };
  return { name: 'passage.purgedNow', values: { files, revisions, messages } };
}
