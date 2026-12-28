// A backup destination rclone reaches (ADR 0099), `rclone:<remote>:<path>` as restic names one,
// read as rclone reads a remote in each form it takes one: named, its settings in the access file,
// `RCLONE_CONFIG_<NAME>_<OPTION>`, as no file of rclone's own is read; made on the fly in the
// destination itself, `:<backend>,<option>=<value>,…`; either with its settings changed there,
// `<name>,<option>=<value>:`; and one that wraps another, as an alias, crypt, union and the like
// do. A setting is taken as rclone takes it: from the destination itself first, then from the
// remote's own variable, then from its backend's, `RCLONE_<BACKEND>_<OPTION>`.
//
// A remote of FTP without TLS is refused, as it sends its user's password in the clear. And a setting
// the destination itself gives, of the remote or of rclone, `override.<setting>` and
// `global.<setting>`, goes to rclone in the environment, not in the argument restic starts it with,
// which every list of processes shows; a destination whose settings rclone cannot read is refused.

// Remotes that wrap one other remote, by `remote`, and those that wrap several, by `upstreams`.
const WRAPS_ONE = new Set(['alias', 'crypt', 'chunker', 'compress', 'hasher', 'cache']);
const WRAPS_SEVERAL = new Set(['union', 'combine']);
// How deep a remote may wrap others before it counts as leading nowhere, as one that leads to
// itself does.
const DEEPEST = 10;

const variableName = (text) => text.toUpperCase().replaceAll('-', '_');
const optionName = (text) => text.toLowerCase().replaceAll('-', '_');
// Whether a setting's value is true, as Go reads a boolean, and as a setting given bare is.
const isTrue = (value) => value === true || /^(?:1|t|true)$/i.test(String(value ?? '').trim());

// The remote `spec` names, before the colon that ends it, { name, backend, options, path }: `name`
// for a named one, `backend` for one made on the fly, and `options` each setting given in it; or
// null where it names none.
function remoteOf(spec) {
  const onTheFly = spec.startsWith(':');
  let at = onTheFly ? 1 : 0;
  // The characters from `at` on that `goesOn` takes, read past.
  const readWhile = (goesOn) => {
    const from = at;
    while (at < spec.length && goesOn(spec[at])) at += 1;
    return spec.slice(from, at);
  };
  const head = readWhile((character) => character !== ',' && character !== ':');
  const options = new Map();
  while (spec[at] === ',') {
    at += 1;
    const name = readWhile((character) => !',:='.includes(character));
    let value = true;
    if (spec[at] === '=') {
      at += 1;
      const quote = spec[at] === '"' || spec[at] === '\'' ? spec[at] : null;
      if (quote) {
        // A quote within is written twice.
        const parts = [];
        do {
          at += 1;
          parts.push(readWhile((character) => character !== quote));
          at += 1;
        } while (spec[at] === quote);
        value = parts.join(quote);
      } else {
        value = readWhile((character) => character !== ',' && character !== ':');
      }
    }
    if (name !== '') options.set(optionName(name), value);
  }
  if (spec[at] !== ':' || head === '') return null;
  return { ...(onTheFly ? { backend: head.toLowerCase() } : { name: head }), options, path: spec.slice(at + 1) };
}

// What refuses the remote `spec`, read from `from`, `repository` or `access`, with the access
// `variables`: { says, from } where it is FTP without TLS, or wraps one, or null.
function ftpIn(spec, variables, from, depth) {
  if (depth > DEEPEST) return null;
  const remote = remoteOf(spec);
  if (remote === null) return null;
  const own = (option) => (remote.name === undefined ? undefined : variables[`RCLONE_CONFIG_${variableName(remote.name)}_${variableName(option)}`]);
  const type = String(remote.backend ?? own('type') ?? '').toLowerCase();
  // A setting of the remote's, { value, from }, as rclone takes it.
  const setting = (option) => {
    if (remote.options.has(option)) return { value: remote.options.get(option), from };
    const value = own(option) ?? variables[`RCLONE_${variableName(type)}_${variableName(option)}`];
    return value === undefined ? null : { value, from: 'access' };
  };
  if (type === 'ftp') {
    if (isTrue(setting('tls')?.value) || isTrue(setting('explicit_tls')?.value)) return null;
    // Where the remote is made, or its TLS turned off: the setting to change, and what to give.
    const where = from === 'repository' ? 'the destination' : 'the access file';
    const turnedOff = remote.options.has('tls') || remote.options.has('explicit_tls');
    const prefix = from === 'repository' ? 'rclone:' : '';
    let named = remote.name;
    let give;
    if (remote.name === undefined) {
      named = `made in ${where}, :ftp,`;
      give = `add ,explicit_tls to it there, such as ${prefix}:ftp,host=ftp.example.org,explicit_tls:<path>, or set RCLONE_FTP_EXPLICIT_TLS=true in the access file`;
    } else if (turnedOff) {
      give = `set explicit_tls to true where ${where} turns it off, ${prefix}${remote.name},explicit_tls=true:<path>`;
    } else {
      give = `set RCLONE_CONFIG_${variableName(remote.name)}_EXPLICIT_TLS=true in the access file`;
    }
    return { says: `the remote ${named} is FTP without TLS, which sends its user's password in the clear: ${give}, or name another destination`, from: remote.name !== undefined && !turnedOff ? 'access' : from };
  }
  if (WRAPS_ONE.has(type)) {
    const wrapped = setting('remote');
    return wrapped ? ftpIn(String(wrapped.value), variables, wrapped.from, depth + 1) : null;
  }
  if (WRAPS_SEVERAL.has(type)) {
    const upstreams = setting('upstreams');
    for (const upstream of String(upstreams?.value ?? '').split(/\s+/).filter(Boolean)) {
      // A union's upstream may end with how it is used, `:ro`, `:nc` or `:writeback`; a combine's
      // begins with the folder it is shown as, `<folder>=`.
      const wrapped = type === 'combine' ? upstream.slice(upstream.indexOf('=') + 1) : upstream.replace(/:(?:ro|nc|writeback)$/, '');
      const found = ftpIn(wrapped, variables, upstreams.from, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

// What refuses the destination `repository` with the access `variables`, as its access file sets
// them: { says, from }, `from` the setting it comes from, `repository` the destination's own or
// `access` its access file's, where rclone would reach FTP without TLS by it, or null.
export function plainFtp(repository, variables = {}) {
  if (!repository.startsWith('rclone:')) return null;
  return ftpIn(repository.slice('rclone:'.length), variables, 'repository', 0);
}

// The destination `repository` with nothing it sets of its remote, a password among it, as it is shown:
// the remote's name, or the backend of one made on the fly, and the path, but one that seems to hold
// the end of a value not quoted, or a user and a password.
export function withoutSettings(repository) {
  const spec = repository.slice('rclone:'.length);
  const remote = remoteOf(spec);
  if (remote === null) return /^:?[^,:/]+,/.test(spec) ? `rclone:${spec.slice(0, spec.indexOf(','))},…` : repository;
  return `rclone:${remote.name ?? `:${remote.backend}`}:${/[:"]|,[^/]*=/.test(remote.path) ? '…' : remote.path}`;
}

// Whether the destination `repository` sets something of its remote in a way rclone cannot read, as
// with a quote that is not closed, no colon after the last setting or a space before the remote, or
// reads otherwise than it is meant, as JSON that is not quoted, whose end it takes for the path. A path
// on a disk, which may hold a comma, sets nothing.
export function unreadSettings(repository) {
  const spec = repository.startsWith('rclone:') ? repository.slice('rclone:'.length) : '';
  const remote = remoteOf(spec);
  if (/^[\s-]|\s$/.test(remote?.name ?? '')) return true;
  if (!/^:?[^,:/]+,/.test(spec)) return false;
  return remote === null || remote.path.includes('"') || [...remote.options.keys()].some((option) => !/^[a-z0-9_.]+$/.test(option));
}

// The name in rclone of a remote the destination makes on the fly, which no access file gives one.
const ON_THE_FLY = 'konzilodestination';

// The destination `repository` and its access `variables` as restic is given them, { repository,
// variables }: what the destination sets of its remote and of rclone, a password among it, is among
// the variables, over what they say of it, and no longer in the destination. One that sets nothing is
// given as it is, and so is one rclone cannot read, which the checker refuses.
export function asVariables(repository, variables = {}) {
  const remote = repository.startsWith('rclone:') && !unreadSettings(repository) ? remoteOf(repository.slice('rclone:'.length)) : null;
  if (remote === null || remote.options.size === 0) return { repository, variables };
  const name = remote.name ?? ON_THE_FLY;
  const given = { ...Object.fromEntries(remote.options), ...(remote.backend ? { type: remote.backend } : {}) };
  return {
    repository: `rclone:${name}:${remote.path}`,
    // rclone reads a hyphen in a remote's name, and the point in a setting's, as they stand.
    variables: { ...variables, ...Object.fromEntries(Object.entries(given).map(([option, value]) => [`RCLONE_CONFIG_${name.toUpperCase()}_${variableName(option)}`, String(value)])) },
  };
}
