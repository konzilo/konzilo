// The core's package as a release attaches it (ADR 0011): `@konzilo/core`, in a file of its name, and
// below 1.0.0 a twin of it under the package's former name, `@kntnt/konzilo`, which differs from it in
// the name in its manifest alone (scripts/package-twin.js). A launcher that knows only the former name
// takes a release by its twin, and a server's launcher is renewed only when the line that installs a
// site is run again; and a release that has the former name alone is taken by it.

export const PACKAGE = '@konzilo/core';
export const FORMER = '@kntnt/konzilo';

// The package's names, in the order the launcher takes a release's package by.
export const PACKAGE_NAMES = Object.freeze([PACKAGE, FORMER]);

// The file of the package named `name` in the release `version`, as `npm pack` names it.
export const packageFile = (name, version) => `${name.slice(1).replace('/', '-')}-${version}.tgz`;

// Of the files `names`, which a release `version` attaches or was taken by, those the launcher takes,
// each with the bundle of its signature, `<file>.sigstore.json`, beside it: { name, pack, compose },
// `pack` its package, by the first of the package's names it has it by, `name` that name, and
// `compose` its Compose files; or null where one is not among them.
export function filesTaken(names, version) {
  const signed = (file) => names.includes(file) && names.includes(`${file}.sigstore.json`);
  const name = PACKAGE_NAMES.find((one) => signed(packageFile(one, version)));
  const compose = `konzilo-compose-${version}.tgz`;
  return name && signed(compose) ? { name, pack: packageFile(name, version), compose } : null;
}
