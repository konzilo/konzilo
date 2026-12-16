// A repository cloned anew from Forgejo, as a purge suite reads it: every path any commit of any
// branch holds, each file of each commit that holds a marker, and how many lines of the saves'
// messages hold it. A purge is proved by what such a clone no longer holds, so the search must be
// one that could have found it: a command that fails stops the search with its failure, where one
// that finds nothing is an answer, and a suite asserts that the marker is found before its purge.

const quoted = (text) => `'${text.replaceAll('\'', '\'\\\'\'')}'`;

// The search, as lines of a shell that stops at a command that fails (`set -e`), run in a mirror
// clone, which has no work tree: each commit is searched by itself, since Git searches a work tree
// where it is given none, and whatever Git says of a file it could not read is a failure, though
// Git itself then answers as where it found nothing. `anyCase`: whatever its letters' case.
export function searchOfClone(marker, { anyCase = false } = {}) {
  const how = `${anyCase ? '-i ' : ''}-F -e ${quoted(marker)}`;
  return [
    'git rev-list --all > konzilo-commits',
    'git log --all --format= --name-only > konzilo-paths',
    'git log --all --format=%B > konzilo-messages',
    'echo "#paths"',
    'sort -u konzilo-paths',
    'echo "#marked"',
    ': > konzilo-said',
    `while read -r commit; do git grep -l ${how} "$commit" -- 2>> konzilo-said || [ $? -eq 1 ] || { cat konzilo-said >&2; exit 2; }; done < konzilo-commits`,
    'if [ -s konzilo-said ]; then cat konzilo-said >&2; exit 2; fi',
    'echo "#messages"',
    `grep -c ${how} konzilo-messages || [ $? -eq 1 ]`,
  ];
}

// What the search wrote: `paths`, `marked` (each `<commit>:<path>`) and `messages`.
export function readOfClone(out) {
  const [, paths = '', marked = '', messages = ''] = out.split(/^#(?:paths|marked|messages)$/m);
  const lines = (text) => text.split('\n').filter(Boolean);
  return { paths: new Set(lines(paths)), marked: lines(marked), messages: Number(messages.trim()) };
}

// The repository `name` of `site`, cloned as a mirror inside the copy, where Git reaches Forgejo,
// and searched for `marker`.
export function clonedAnew(site, name, marker, options) {
  return readOfClone(site.compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'purge', '-c', [
    'set -e',
    'cd /tmp',
    `H="Authorization: Basic $(printf 'konzilo:%s' "$(cat /secret/token)" | base64 -w0)"`,
    `git -c http.extraHeader="$H" clone --quiet --mirror http://forgejo:3000/${site.name}/${name}.git r`,
    'cd r',
    ...searchOfClone(marker, options),
  ].join('\n')));
}
