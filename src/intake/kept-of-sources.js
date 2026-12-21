// What the site still shows of what its data sources wrote though the source repository says
// otherwise (ADR 0028): a post whose change or deletion, and a dataset whose change, waits for
// Forgejo to name who pushed it, or is refused, so that the version last accepted stays. The build's
// record keeps it, since the service counts what a source's run would remove by what visitors see.

const declared = (site, name) => typeof name === 'string' && Object.hasOwn(site.sources, name);

// `run`: the intake's, once it is over; `datasets`: what became of each, as readDatasets() gives
// them. Gives { posts, datasets }: `posts` by the post's source file, each { source, title }, whose
// it is and its title as the site shows it; and `datasets` by the dataset's name, each
// { file, hash }, its source file and the SHA-256 of that file as the site's rows were taken from it,
// null where the site shows none.
export function keptOfSources({ source, refused, ledger, site }, datasets) {
  const shown = source.posts.filter((post) => refused.has(post.key) && !post.keepsNothing && !post.notFound && ledger.posts[post.key]?.path && declared(site, ledger.posts[post.key].fromSource));
  const held = datasets.filter(({ name, state }) => state === 'refused' && site.datasets[name].source !== null);
  return {
    posts: Object.fromEntries(shown.map((post) => [post.path, { source: ledger.posts[post.key].fromSource, title: ledger.posts[post.key].title }])),
    datasets: Object.fromEntries(held.map(({ name, file }) => [name, { file, hash: ledger.datasets[name]?.source ?? null }])),
  };
}
