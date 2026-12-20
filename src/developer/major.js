// The major of Konzilo a site's files are made for, as `engines.konzilo` in its package.json names
// it (ADR 0011): `1` for 1.2.3, and below 1.0.0 the minor too, `0.43` for 0.43.2, since nothing is
// guaranteed there and a minor may break a site as a major does (Semantic Versioning 2.0.0, 4).

// A major as a site's files write it.
export const MAJOR = /^(?:0\.(?:0|[1-9]\d*)|[1-9]\d*)$/;

// The major of the version `version`, X.Y.Z with a pre-release or not.
export function majorOf(version) {
  const [major, minor] = String(version).replace(/^v/, '').split('.');
  return major === '0' ? `0.${minor}` : major;
}
