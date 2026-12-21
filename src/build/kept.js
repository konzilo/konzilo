// What a release still shows of what the data sources wrote though the source repository, as its
// build read it, says otherwise (intake/kept-of-sources.js), as the build's record keeps it with the
// release, `keptOfSources`: { posts, datasets }, `posts` as the intake gives them, and `datasets` by
// each dataset's name the source commit whose file its rows are as, null where the site shows none,
// so that the service reads the rows there rather than the record holding what may be 100,000 (ADR
// 0028). A dataset whose rows no commit of the history holds is left out, as after a history was
// lost.

// `kept`: as the intake reports it. `source`: the source's checkout, as repositories.js gives it.
// `previous`: the release before, whose commits are looked at first, since a dataset stays as one
// build took it for as long as its change waits. Gives what `kept` says, or null where that is
// nothing.
export async function keptInRelease(kept, { source, previous }) {
  const { posts = {}, datasets = {} } = kept ?? {};
  if (Object.keys(posts).length === 0 && Object.keys(datasets).length === 0) return null;
  const from = {};
  for (const [name, { file, hash }] of Object.entries(datasets)) {
    const commit = hash === null ? null : await source.commitWith(file, hash, [previous?.keptOfSources?.datasets?.[name], previous?.source]);
    if (hash === null || commit !== null) from[name] = commit;
  }
  return { posts, datasets: from };
}
