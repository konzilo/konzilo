// The save that brings a coming version that has gone out into its post's own source file
// (ADR 0098): the machine account that makes it, which the builder alone holds the credential of,
// and its message, which says of each file it changed or removed what became of it, since the
// account says nothing of who saved the coming version. This module imports nothing, so that the
// editor's code in the browser reads it as the builder and the intake do.

// The machine account the save is made with.
export const VERSION_WRITER = 'version-writer';

const several = (count, one, many) => (count === 1 ? one : many.replace('{count}', String(count)));

/**
 * The save's message. `brought`: each post whose file got a coming version's content, { post,
 * version, out, by }, the two files' paths, the moment the version went out and the account that
 * saved the version last, null where none is known. `replaced`: each coming version removed with
 * it, since it went out before the one that is the post, { post, version }. `gone`: the path of
 * each coming version removed since its post has no source file.
 *
 * Its first line says what the save did, and under it stands one line for each coming version,
 * which savedIn() reads.
 */
export function saveMessage({ brought = [], replaced = [], gone = [] }) {
  const bringing = brought.length === 0 ? null : several(brought.length, 'a coming version that went out into its post', '{count} coming versions that went out into their posts');
  const removing = gone.length === 0 ? null : several(gone.length, 'a coming version whose post is gone', '{count} coming versions whose posts are gone');
  const head = bringing && removing ? `Bring ${bringing}, and remove ${removing}` : bringing ? `Bring ${bringing}` : `Remove ${removing}`;
  const lines = [
    ...brought.map(({ post, version, out, by }) => `${post}: ${version} went out at ${out}${by ? `, saved last by ${by}` : ''}`),
    ...replaced.map(({ post, version }) => `${post}: ${version} went out before it`),
    ...gone.map((version) => `${version}: its post is gone`),
  ];
  return `${head}\n\n${lines.join('\n')}`;
}

const BROUGHT = /^(\S+): (\S+) went out at (\S+?)(?:, saved last by (\S+))?$/;
const REPLACED = /^(\S+): (\S+) went out before it$/;
const GONE = /^(\S+): its post is gone$/;

/**
 * What a save's message says the save did, as saveMessage() takes it: { brought, replaced, gone }.
 * A message of another kind says nothing.
 */
export function savedIn(message) {
  const said = { brought: [], replaced: [], gone: [] };
  for (const line of String(message ?? '').split('\n').slice(1)) {
    const brought = BROUGHT.exec(line);
    const replaced = brought ? null : REPLACED.exec(line);
    const gone = brought || replaced ? null : GONE.exec(line);
    if (brought) said.brought.push({ post: brought[1], version: brought[2], out: brought[3], by: brought[4] ?? null });
    else if (replaced) said.replaced.push({ post: replaced[1], version: replaced[2] });
    else if (gone) said.gone.push(gone[1]);
  }
  return said;
}
