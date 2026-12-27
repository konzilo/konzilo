// How the builder and the live preview prepare a site's code at a start (ADR 0031, ADR 0032):
// prepare-site.sh, run in the site's folder, copies the code into the program's work folder and
// installs its dependencies only when what they are installed from has changed. A stand-in for
// npm on the PATH counts the installs. A site's code takes the core and Astro from the image, which
// here is this checkout, with the Astro its own dependencies hold (ADR 0011).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { codeOf } from '../src/build/site-commands.js';
import { openFolders } from '../src/open-folders.js';

// What prepare-site.sh notes of what an install made in the copy, beside the record of it.
const NOTE = '.konzilo-made-by-install';

const SCRIPT = fileURLToPath(new URL('../compose/builder/prepare-site.sh', import.meta.url));

// A stand-in for npm that records each call, with whether the copy had its lock then and what it
// met in node_modules of the image's, and installs the site's own package, and Astro too where the
// file `astro` beside it exists, as a package that depends on Astro would have it, or fails half
// way, leaving a node_modules behind, where the file `fail` beside it exists. It writes a lock where
// the copy has none, as npm does. Where one of these is beside it, it makes the file at the path that
// one holds, as npm and what npm runs do: `makes` at every install, as a script of the site's own or
// of a workspace does; `makes-folder` a folder so, with nothing in it; `package-makes` only as it
// puts the site's package in place, as that package's postinstall does; `nests` where it is not
// there, as a package npm keeps in a workspace's folder; and `links`, at every install, a link to the
// site's assets/icon.svg by the whole path it runs at.
// Where the file `optional` is beside it, it writes npm's own account of what it installed, with a
// package for this platform alone where that file says `reached`: npm ends well where it cannot have
// one, and leaves it out.
const NPM = `#!/bin/sh
if [ -f package-lock.json ]; then lock=with-lock; else lock=without-lock; fi
met=
for path in node_modules/@konzilo/core node_modules/astro node_modules/.bin/astro node_modules/.bin/konzilo-demo-content; do
	if [ -e "$path" ] || [ -L "$path" ]; then met="$met $path"; fi
done
echo "$* $lock met:$met" >> "$(dirname "$0")/calls"
beside=$(dirname "$0")
make() {
	made=$(cat "$beside/$1")
	mkdir -p "$(dirname "$made")" && echo made > "$made"
}
new=
if [ ! -f node_modules/own-package/package.json ]; then new=yes; fi
mkdir -p node_modules/own-package
if [ -f "$beside/fail" ]; then echo "npm error the registry cannot be reached" >&2; exit 1; fi
echo installed > node_modules/own-package/package.json
[ -f package-lock.json ] || echo '{"by":"npm"}' > package-lock.json
if [ "$new" ] && [ -f "$beside/package-makes" ]; then make package-makes; fi
if [ -f "$beside/nests" ] && [ ! -f "$(cat "$beside/nests")" ]; then make nests; fi
if [ -f "$(dirname "$0")/astro" ]; then mkdir -p node_modules/astro && echo another > node_modules/astro/package.json; fi
if [ -f "$beside/makes" ]; then make makes; fi
if [ -f "$beside/makes-folder" ]; then mkdir -p "$(cat "$beside/makes-folder")"; fi
if [ -f "$beside/optional" ]; then
	tree=
	if [ "$(cat "$beside/optional")" = reached ]; then
		mkdir -p node_modules/for-this-platform && echo '{}' > node_modules/for-this-platform/package.json
		tree='"node_modules/for-this-platform":{"optional":true}'
	fi
	printf '{"packages":{%s}}' "$tree" > node_modules/.package-lock.json
	echo '{"packages":{"node_modules/for-this-platform":{"optional":true},"node_modules/for-another-platform":{"optional":true}}}' > package-lock.json
fi
if [ -f "$beside/links" ]; then ln -sf "$(pwd -P)/assets/icon.svg" "$(cat "$beside/links")"; fi
`;

// This checkout, which stands in for the image's core, and the Astro its dependencies hold.
const CHECKOUT = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const ASTRO = realpathSync(join(CHECKOUT, 'node_modules/astro'));

// Each fixture's folder, which goes once the file's tests have run.
const roots = [];
after(() => {
  for (const root of roots) {
    openFolders(root);
    rmSync(root, { recursive: true, force: true });
  }
});

// A site with a package.json, which lists a package of its own and, where `pin` names one, a package
// of its own pinned by a path, FOLDER standing for a folder beside the site, and a lock; that
// folder, a work folder and the stand-in.
function fixture({ pin } = {}) {
  const root = mkdtempSync(join(tmpdir(), `konzilo-prepare-site-${process.pid}-`));
  roots.push(root);
  const site = join(root, 'site');
  const folder = join(root, 'folder');
  const work = join(root, 'work');
  const bin = join(root, 'bin');
  for (const one of [site, join(site, 'src'), join(folder, 'src'), work, bin]) mkdirSync(one, { recursive: true });
  const manifest = (version = '1.0.0', given = pin) => JSON.stringify({ name: 'a-site', dependencies: { 'own-package': version, ...(given ? { 'a-pinned-package': given.replace('FOLDER', folder) } : {}) } }, null, 2);
  writeFileSync(join(site, 'package.json'), manifest());
  writeFileSync(join(site, 'package-lock.json'), '{"lockfileVersion":3}');
  writeFileSync(join(site, 'src/page.astro'), '<p>One</p>');
  writeFileSync(join(folder, 'package.json'), '{"name":"a-pinned-package","version":"0.0.0"}');
  writeFileSync(join(folder, 'src/index.js'), 'export default 1;');
  writeFileSync(join(bin, 'npm'), NPM);
  chmodSync(join(bin, 'npm'), 0o755);
  let said = '';
  const prepare = () => {
    const result = spawnSync('sh', [SCRIPT, work, '--exclude=./content'], { cwd: site, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    said = result.stderr;
    return result.status;
  };
  // What the last preparation wrote to its standard error.
  const stderr = () => said;
  // Every run of npm, each of which here is an install, with whether the copy had its lock then.
  const calls = () => (existsSync(join(bin, 'calls')) ? readFileSync(join(bin, 'calls'), 'utf8').split('\n').filter(Boolean) : []);
  const installs = () => {
    for (const call of calls()) assert.match(call, /^install\b/);
    return calls().length;
  };
  const locks = () => calls().map((call) => call.includes(' with-lock met:'));
  return { site, folder, work, bin, manifest, prepare, calls, installs, locks, stderr };
}

test('installs at the first preparation, and not at the next when nothing has changed', () => {
  const { prepare, installs } = fixture();
  assert.equal(prepare(), 0);
  assert.equal(installs(), 1);
  assert.equal(prepare(), 0);
  assert.equal(installs(), 1);
});

// Were a part more in it, each such site would be installed anew by the release that brought it. The parts
// written out here, each ended by a zero byte, are all that its record is made of.
test('reckons a site with no workspaces by its package.json, lock, .npmrc, Node and platform alone, and asks Git nothing', () => {
  const { site, work, bin, prepare, installs } = fixture();
  writeFileSync(join(bin, 'git'), '#!/bin/sh\ntouch "$(dirname "$0")/asked"\n');
  chmodSync(join(bin, 'git'), 0o755);
  mkdirSync(join(site, 'packages/mark/src'), { recursive: true });
  writeFileSync(join(site, 'packages/mark/package.json'), '{"name":"mark"}');
  for (const more of [{}, { workspaces: [] }, { workspaces: ['none/*'] }]) {
    const text = JSON.stringify({ name: 'a-site', ...more });
    writeFileSync(join(site, 'package.json'), text);
    assert.equal(prepare(), 0);
    const parts = [process.version, process.platform, process.arch, 'package.json', 'present', text, 'package-lock.json', 'present', '{"lockfileVersion":3}', '.npmrc', 'absent'];
    assert.equal(readFileSync(join(work, 'site/node_modules/.konzilo-installed-from'), 'utf8').trim(), createHash('sha256').update(parts.map((part) => `${part}\0`).join('')).digest('hex'), text);
  }
  assert.equal(installs(), 3, 'one for each package.json');
  writeFileSync(join(site, 'packages/mark/src/index.js'), 'changed');
  writeFileSync(join(site, 'src/page.astro'), 'changed');
  assert.equal(prepare(), 0);
  assert.equal(installs(), 3);
  assert.equal(existsSync(join(bin, 'asked')), false);
});

// An npm workspace is a package among the site's code, which npm links rather than installs, and whose
// own scripts it runs at an install. Here npm itself installs, from the site's folder alone.
describe('a site with npm workspaces', () => {
  const NPM_ITSELF = process.env.PATH;
  // The site, with a workspace `mark` whose `prepare` makes dist/index.js of what src/word.txt says.
  const workspaces = (names = ['workspaces/*']) => {
    const { site, work } = fixture();
    const write = (path, text) => {
      mkdirSync(dirname(join(site, path)), { recursive: true });
      writeFileSync(join(site, path), text);
    };
    const mark = (more = {}) => write('workspaces/mark/package.json', JSON.stringify({ name: 'mark', version: '1.0.0', scripts: { prepare: 'node make.js' }, ...more }));
    write('package.json', JSON.stringify({ name: 'a-site', private: true, workspaces: names }));
    rmSync(join(site, 'package-lock.json'));
    mark();
    write('workspaces/mark/make.js', "const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');\nmkdirSync('dist', { recursive: true });\nwriteFileSync('dist/index.js', readFileSync('src/word.txt', 'utf8'));\n");
    write('workspaces/mark/src/word.txt', 'first');
    let last = null;
    // Prepares the copy, and says whether that installed.
    const installs = () => {
      const { status, stderr } = spawnSync('sh', [SCRIPT, work, '--exclude=./content'], { cwd: site, encoding: 'utf8', env: { ...process.env, PATH: NPM_ITSELF } });
      assert.equal(status, 0, stderr);
      const now = statSync(join(work, 'site/node_modules/.konzilo-installed-from')).mtimeMs;
      const did = now !== last;
      last = now;
      return did;
    };
    const held = (path) => (existsSync(join(work, 'site', path)) ? readFileSync(join(work, 'site', path), 'utf8') : null);
    return { site, work, write, mark, installs, held, made: () => held('workspaces/mark/dist/index.js') };
  };

  test('is installed again where a workspace\'s source or its package.json changes, and what its scripts make is new', () => {
    const { site, write, mark, installs, made } = workspaces();
    assert.equal(installs(), true);
    assert.equal(made(), 'first');
    assert.equal(installs(), false);
    write('workspaces/mark/src/word.txt', 'second');
    assert.equal(installs(), true);
    assert.equal(made(), 'second');
    assert.equal(installs(), false);
    mark({ description: 'changed' });
    assert.equal(installs(), true);
    write('workspaces/other/package.json', JSON.stringify({ name: 'other', version: '1.0.0' }));
    assert.equal(installs(), true, 'a new workspace');
    rmSync(join(site, 'workspaces/other'), { recursive: true });
    assert.equal(installs(), true, 'one that is gone');
    assert.equal(installs(), false);
  });

  // As a person's own build on their computer, and a `konzilo run` that builds it, leave them.
  test('is not installed for what is made in a workspace\'s folder, start after start', () => {
    const { write, installs } = workspaces();
    write('.gitignore', '/dist/\n*.tsbuildinfo\n');
    write('workspaces/mark/.gitignore', '/lib/\n');
    installs();
    for (const time of ['one', 'two', 'three']) {
      for (const path of ['dist/index.js', 'src/dist/part.js', 'lib/index.js', 'lib/deep/part.js', 'mark.tsbuildinfo', 'package-lock.json', '.cache/x', 'node_modules/tint/index.js']) write(`workspaces/mark/${path}`, `built ${time}`);
      assert.equal(installs(), false, time);
      assert.equal(installs(), false, `${time}, and again`);
    }
    write('workspaces/mark/src/lib/index.js', 'written');
    assert.equal(installs(), true, 'only what is ignored there is no source');
  });

  // Made on the computer by the person's own `npm install` before the source was changed, and laid over the
  // copy's at each start, it would show what the source no longer says.
  test('keeps what an install made there over what the site\'s folder held of it by then, and takes a later build of the person\'s', () => {
    const { write, installs, made } = workspaces();
    write('workspaces/mark/dist/index.js', 'made on the computer');
    write('workspaces/mark/dist/[own] more.js', 'the person\'s');
    assert.equal(installs(), true);
    write('workspaces/mark/src/word.txt', 'second');
    assert.equal(installs(), true);
    for (let start = 0; start < 2; start += 1) {
      assert.equal(made(), 'second');
      assert.equal(installs(), false);
    }
    write('workspaces/mark/dist/index.js', 'built on the computer since');
    for (let start = 0; start < 2; start += 1) {
      assert.equal(installs(), false);
      assert.equal(made(), 'built on the computer since');
    }
  });

  // npm puts what one workspace alone takes in a node_modules of its own, on the computer for that computer.
  test('takes no node_modules of the site\'s folder, at any depth, and keeps the one npm made in the copy', () => {
    const { write, mark, installs, held } = workspaces();
    write('pinned/package.json', JSON.stringify({ name: 'pinned', version: '1.0.0' }));
    mark({ dependencies: { pinned: 'file:../../pinned' }, scripts: { prepare: 'node make.js && mkdir -p node_modules/here && echo here > node_modules/here/index.js' } });
    const theirs = ['node_modules/own/bin', 'workspaces/mark/node_modules/esbuild/bin', 'src/deep/node_modules/x/bin'];
    for (const path of theirs) write(path, 'for the computer');
    for (const what of ['a new copy', 'one that is kept']) {
      assert.equal(installs(), what === 'a new copy');
      assert.deepEqual(theirs.filter((path) => held(path) !== null), [], what);
      assert.equal(held('workspaces/mark/node_modules/here/index.js'), 'here\n', what);
    }
  });

  test('counts a workspace that Git is told to ignore whole, and one in a folder that is no repository', () => {
    const { site, write, installs } = workspaces();
    write('.gitignore', '/workspaces/\n');
    installs();
    write('workspaces/mark/src/word.txt', 'second');
    assert.equal(installs(), true);
    mkdirSync(join(site, '.git'));
    write('.git/HEAD', 'no repository');
    write('workspaces/mark/src/word.txt', 'third');
    assert.equal(installs(), true);
    assert.equal(installs(), false);
  });
});

// Where a link in the work copy leads, and that it is a link.
const linked = (path) => {
  assert.ok(lstatSync(path).isSymbolicLink(), `${path} is a link`);
  return realpathSync(path);
};

test('takes the core and Astro from the image, and installs only the site\'s own packages, with none that one of them names as a peer', () => {
  const { work, prepare, calls } = fixture();
  assert.equal(prepare(), 0);
  assert.equal(calls().length, 1);
  assert.match(calls()[0], /^install .*--omit=peer/);
  const modules = join(work, 'site/node_modules');
  assert.equal(readFileSync(join(modules, 'own-package/package.json'), 'utf8'), 'installed\n');
  assert.equal(linked(join(modules, '@konzilo/core')), CHECKOUT);
  assert.equal(linked(join(modules, 'astro')), ASTRO);
  assert.equal(linked(join(modules, '.bin/astro')), join(ASTRO, 'bin/astro.mjs'));
  assert.equal(linked(join(modules, '.bin/konzilo-demo-content')), join(CHECKOUT, 'bin/konzilo-demo-content.js'));
  assert.equal(linked(join(modules, '.bin/konzilo-search')), join(CHECKOUT, 'bin/konzilo-search.js'));
  // The core's own dependencies, which a build finds from the site's folder up.
  assert.equal(linked(join(work, 'node_modules')), join(CHECKOUT, 'node_modules'));
});

test('runs no npm at a second start with nothing changed, and links again what the image holds', () => {
  const { work, prepare, installs } = fixture();
  prepare();
  rmSync(join(work, 'site/node_modules/astro'));
  assert.equal(prepare(), 0);
  assert.equal(installs(), 1);
  assert.equal(linked(join(work, 'site/node_modules/astro')), ASTRO);
});

// npm takes away what its lock does not name, and would meet the links as packages of its own.
test('has npm meet none of the links as it installs the site\'s own packages again, and makes them after', () => {
  const { site, work, manifest, prepare, calls } = fixture();
  prepare();
  writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
  assert.equal(prepare(), 0);
  assert.deepEqual(calls().map((call) => call.split(' met:')[1]), ['', '']);
  assert.equal(linked(join(work, 'site/node_modules/@konzilo/core')), CHECKOUT);
});

test('puts the image\'s Astro in place of one that npm installed for a package of the site\'s own', () => {
  const { bin, work, prepare } = fixture();
  writeFileSync(join(bin, 'astro'), '');
  assert.equal(prepare(), 0);
  assert.equal(linked(join(work, 'site/node_modules/astro')), ASTRO);
});

// Both come from the image alone: a site that lists Astro without the core would otherwise build on
// an Astro it did not ask for.
test('refuses a site that lists Astro or the core among its own packages, naming both, and copies and installs nothing', () => {
  for (const [name, version] of [['astro', '7.4.13'], ['@konzilo/core', '1.0.0']]) {
    const { site, work, prepare, installs, stderr } = fixture();
    writeFileSync(join(site, 'package.json'), `{\n  "name": "a-site",\n  "dependencies": {\n    "${name}": "${version}"\n  }\n}\n`);
    assert.notEqual(prepare(), 0, name);
    const other = name === 'astro' ? '@konzilo/core' : 'astro';
    assert.match(stderr(), new RegExp(`package\\.json:4: "${name}" comes from Konzilo's images, as "${other}" does, never from a site's own packages: remove "${name}": "${version.replaceAll('.', '\\.')}" from "dependencies"`), name);
    assert.equal(installs(), 0, name);
    assert.equal(existsSync(join(work, 'site/src')), false, name);
  }
});

// An earlier release's image links the core by its package's former name, and the copy outlives it.
test('refuses a site whose own files import the core by its package\'s former name, before it copies anything, and leaves no link of that name in the copy', () => {
  const { site, work, prepare, installs, stderr } = fixture();
  assert.equal(prepare(), 0);
  mkdirSync(join(work, 'site/node_modules/@kntnt'), { recursive: true });
  symlinkSync(CHECKOUT, join(work, 'site/node_modules/@kntnt/konzilo'));
  writeFileSync(join(site, 'src/own.js'), "import '@kntnt/konzilo/astro';\n");
  assert.notEqual(prepare(), 0);
  assert.match(stderr(), /src\/own\.js:1: import "@konzilo\/core\/astro" in place of "@kntnt\/konzilo\/astro"/);
  assert.equal(installs(), 1);
  assert.equal(existsSync(join(work, 'site/src/own.js')), false);
  writeFileSync(join(site, 'src/own.js'), "import '@konzilo/core/astro';\n");
  assert.equal(prepare(), 0);
  assert.equal(existsSync(join(work, 'site/node_modules/@kntnt/konzilo')), false);
});

test('installs again after the site\'s package.json or its lock changes, once each', () => {
  const { site, manifest, prepare, installs } = fixture();
  prepare();
  writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
  prepare();
  assert.equal(installs(), 2);
  prepare();
  assert.equal(installs(), 2);
  writeFileSync(join(site, 'package-lock.json'), '{"lockfileVersion":3,"packages":{}}');
  prepare();
  prepare();
  assert.equal(installs(), 3);
});

test('installs again after the files of a package pinned by a folder\'s path change, and not for what its own node_modules holds', () => {
  const { folder, prepare, installs } = fixture({ pin: 'file:FOLDER' });
  prepare();
  writeFileSync(join(folder, 'src/index.js'), 'export default 2;');
  prepare();
  prepare();
  assert.equal(installs(), 2);
  mkdirSync(join(folder, 'node_modules/a-dependency'), { recursive: true });
  writeFileSync(join(folder, 'node_modules/a-dependency/index.js'), '');
  prepare();
  assert.equal(installs(), 2);
});

// A folder holds more than its package ships: a test's or a build's output, notes, files its user
// cannot read. Only what the package ships counts, where its package.json names it.
test('installs again after a change to what a package pinned by a folder ships, and not for what is left beside it', () => {
  const { folder, prepare, installs } = fixture({ pin: 'file:FOLDER' });
  writeFileSync(join(folder, 'package.json'), '{"name":"a-pinned-package","version":"0.0.0","files":["src","notes.md"]}');
  writeFileSync(join(folder, 'notes.md'), 'One');
  prepare();
  mkdirSync(join(folder, 'coverage'));
  writeFileSync(join(folder, 'coverage/report.txt'), 'a report');
  writeFileSync(join(folder, 'notes.txt'), 'a note');
  writeFileSync(join(folder, 'unread.txt'), 'no one may read this');
  chmodSync(join(folder, 'unread.txt'), 0o000);
  assert.equal(prepare(), 0);
  assert.equal(installs(), 1);
  writeFileSync(join(folder, 'notes.md'), 'Two');
  prepare();
  writeFileSync(join(folder, 'src/index.js'), 'export default 2;');
  prepare();
  writeFileSync(join(folder, 'package.json'), '{"name":"a-pinned-package","version":"0.0.1","files":["src","notes.md"]}');
  prepare();
  assert.equal(installs(), 4);
  chmodSync(join(folder, 'unread.txt'), 0o644);
});

test('names a file the package ships that it cannot read, and installs nothing', () => {
  const { folder, prepare, installs, stderr } = fixture({ pin: 'file:FOLDER' });
  writeFileSync(join(folder, 'src/unread.js'), 'export default 0;');
  chmodSync(join(folder, 'src/unread.js'), 0o000);
  try {
    assert.notEqual(prepare(), 0);
    assert.match(stderr(), /cannot read .*\/folder\/src\/unread\.js/);
    assert.equal(installs(), 0);
  } finally {
    chmodSync(join(folder, 'src/unread.js'), 0o644);
  }
});

// A package of the site's own may be a tarball in its folder, named by its version, which installs
// from the site's lock, whose integrity holds the package's bytes.
test('installs a tarball pinned in the site\'s vendor/ from the site\'s lock, once', () => {
  const { site, prepare, installs, locks } = fixture({ pin: 'file:vendor/a-pinned-package-1.0.0.tgz' });
  mkdirSync(join(site, 'vendor'));
  writeFileSync(join(site, 'vendor/a-pinned-package-1.0.0.tgz'), 'one');
  prepare();
  prepare();
  assert.equal(installs(), 1);
  assert.deepEqual(locks(), [true]);
});

test('installs again once the tarball pinned in the site\'s vendor/ is replaced by another version', () => {
  const { site, manifest, prepare, installs, locks } = fixture({ pin: 'file:vendor/a-pinned-package-1.0.0.tgz' });
  mkdirSync(join(site, 'vendor'));
  writeFileSync(join(site, 'vendor/a-pinned-package-1.0.0.tgz'), 'one');
  prepare();
  rmSync(join(site, 'vendor/a-pinned-package-1.0.0.tgz'));
  writeFileSync(join(site, 'vendor/a-pinned-package-1.1.0.tgz'), 'two');
  writeFileSync(join(site, 'package.json'), manifest('1.0.0', 'file:vendor/a-pinned-package-1.1.0.tgz'));
  writeFileSync(join(site, 'package-lock.json'), '{"lockfileVersion":3,"release":"1.1.0"}');
  prepare();
  prepare();
  assert.equal(installs(), 2);
  assert.deepEqual(locks(), [true, true]);
});

// Should the lock not hold its bytes, the tarball itself counts.
test('installs again after the bytes of a tarball pinned in the site\'s vendor/ change', () => {
  const { site, prepare, installs } = fixture({ pin: 'file:vendor/a-pinned-package-1.0.0.tgz' });
  mkdirSync(join(site, 'vendor'));
  writeFileSync(join(site, 'vendor/a-pinned-package-1.0.0.tgz'), 'one');
  prepare();
  writeFileSync(join(site, 'vendor/a-pinned-package-1.0.0.tgz'), 'two');
  prepare();
  assert.equal(installs(), 2);
});

test('installs again at the next start after an install that failed', () => {
  const { bin, prepare, installs } = fixture();
  writeFileSync(join(bin, 'fail'), '');
  assert.notEqual(prepare(), 0);
  assert.equal(installs(), 1);
  rmSync(join(bin, 'fail'));
  assert.equal(prepare(), 0);
  assert.equal(installs(), 2);
  prepare();
  assert.equal(installs(), 2);
});

test('copies the site\'s code as it now is at every start, without what it is told to leave out', () => {
  const { site, work, prepare, installs } = fixture();
  mkdirSync(join(site, 'content'));
  writeFileSync(join(site, 'content/post.md'), 'A local copy\'s post');
  prepare();
  writeFileSync(join(site, 'src/page.astro'), '<p>Two</p>');
  prepare();
  assert.equal(installs(), 1);
  assert.equal(readFileSync(join(work, 'site/src/page.astro'), 'utf8'), '<p>Two</p>');
  assert.equal(existsSync(join(work, 'site/content')), false);
  assert.equal(readFileSync(join(work, 'site/node_modules/own-package/package.json'), 'utf8'), 'installed\n');
});

// What a person takes off their site must be gone from what is built, or it stays public (ADR 0011).
test('takes out of the copy what the site\'s code no longer holds, and runs no npm for it', () => {
  const { site, work, prepare, installs } = fixture();
  const copied = (path) => existsSync(join(work, 'site', path));
  for (const path of ['src/pages/old.astro', 'src/pages/notes/one.astro', 'src/layouts/Old.astro', 'public/price-list.pdf', '.npmrc']) {
    mkdirSync(join(site, path, '..'), { recursive: true });
    writeFileSync(join(site, path), 'here');
  }
  symlinkSync('page.astro', join(site, 'src/linked.astro'));
  assert.equal(prepare(), 0);
  assert.ok(['src/pages/old.astro', 'src/pages/notes/one.astro', 'src/layouts/Old.astro', 'public/price-list.pdf', 'src/linked.astro'].every(copied));
  rmSync(join(site, 'src/pages'), { recursive: true });
  for (const path of ['src/layouts/Old.astro', 'public/price-list.pdf', 'src/linked.astro']) rmSync(join(site, path));
  assert.equal(prepare(), 0);
  for (const path of ['src/pages', 'src/layouts/Old.astro', 'public/price-list.pdf']) assert.equal(copied(path), false, path);
  assert.ok(!readdirSync(join(work, 'site/src')).includes('linked.astro'));
  assert.ok(copied('src/page.astro') && copied('src/layouts') && copied('node_modules/own-package'));
  assert.equal(installs(), 1);
});

test('copies a file where the site\'s code held a folder, a folder where it held a file, and neither through a link that was there', () => {
  const { site, work, prepare } = fixture();
  mkdirSync(join(site, 'src/one'));
  writeFileSync(join(site, 'src/one/inner.js'), 'one');
  writeFileSync(join(site, 'src/two'), 'two');
  symlinkSync('one', join(site, 'src/three'));
  prepare();
  for (const path of ['one', 'two', 'three']) rmSync(join(site, 'src', path), { recursive: true });
  writeFileSync(join(site, 'src/one'), 'a file');
  for (const path of ['two', 'three']) mkdirSync(join(site, 'src', path));
  writeFileSync(join(site, 'src/two/inner.js'), 'two');
  writeFileSync(join(site, 'src/three/inner.js'), 'three');
  assert.equal(prepare(), 0);
  assert.equal(readFileSync(join(work, 'site/src/one'), 'utf8'), 'a file');
  assert.equal(readFileSync(join(work, 'site/src/two/inner.js'), 'utf8'), 'two');
  assert.ok(lstatSync(join(work, 'site/src/three')).isDirectory());
  assert.equal(readFileSync(join(work, 'site/src/three/inner.js'), 'utf8'), 'three');
});

// The content of a program that is given it as source is a checkout of its own, whose last commits
// Forgejo may not have yet, and a build's caches make the next one quicker.
test('leaves in the copy what the program that has it makes there: its content, its pages and Astro\'s files', () => {
  const { work, prepare } = fixture();
  prepare();
  for (const path of ['content/.git/HEAD', 'content/posts/a.md', 'dist/index.html', '.astro/types.d.ts', 'node_modules/.astro/data-store.json']) {
    mkdirSync(join(work, 'site', path, '..'), { recursive: true });
    writeFileSync(join(work, 'site', path), 'made');
  }
  prepare();
  for (const path of ['content/.git/HEAD', 'content/posts/a.md', 'dist/index.html', '.astro/types.d.ts', 'node_modules/.astro/data-store.json']) assert.equal(readFileSync(join(work, 'site', path), 'utf8'), 'made', path);
});

// npm writes the lock of a site that has none, and runs the site's own install scripts, which may
// write among its code; neither comes back at a start that runs no npm.
test('leaves in the copy what the install made there, the lock of a site with none among it, until the next install', () => {
  const { site, bin, work, manifest, prepare, installs, locks } = fixture();
  rmSync(join(site, 'package-lock.json'));
  writeFileSync(join(bin, 'makes'), 'src/made/icons.js');
  prepare();
  prepare();
  assert.equal(installs(), 1);
  assert.equal(readFileSync(join(work, 'site/src/made/icons.js'), 'utf8'), 'made\n');
  assert.equal(readFileSync(join(work, 'site/package-lock.json'), 'utf8'), '{"by":"npm"}\n');
  writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
  writeFileSync(join(bin, 'makes'), 'src/made/others.js');
  prepare();
  prepare();
  assert.equal(installs(), 2);
  assert.deepEqual(readdirSync(join(work, 'site/src/made')), ['others.js'], 'what the install before made is gone');
  assert.deepEqual(locks(), [false, true], 'npm goes on from the lock it wrote');
});

test('gives npm no lock that the site\'s code no longer holds', () => {
  const { site, prepare, locks } = fixture();
  prepare();
  rmSync(join(site, 'package-lock.json'));
  prepare();
  assert.deepEqual(locks(), [true, false]);
});

// What an install makes among a site's code, by the kind of site: what npm keeps in a workspace's
// folder, and what the scripts of a workspace, of a package and of the site write. `given` readies the
// fixture, and `made` is each file the copy must go on having.
const SITES = {
  'a site with a workspace that has a package of its own and a dist/ made as it is installed': {
    given({ site, bin }) {
      mkdirSync(join(site, 'packages/ui'), { recursive: true });
      writeFileSync(join(site, 'packages/ui/package.json'), '{"name":"@site/ui","version":"1.0.0","scripts":{"prepare":"node build.js"}}');
      writeFileSync(join(bin, 'nests'), 'packages/ui/node_modules/ms/package.json');
      writeFileSync(join(bin, 'makes'), 'packages/ui/dist/index.js');
    },
    made: ['packages/ui/node_modules/ms/package.json', 'packages/ui/dist/index.js'],
  },
  'a site with a package whose postinstall writes into public/': {
    given: ({ bin }) => writeFileSync(join(bin, 'package-makes'), 'public/worker.js'),
    made: ['public/worker.js'],
  },
  'a site with a postinstall of its own': {
    given: ({ bin }) => writeFileSync(join(bin, 'makes'), 'src/made/icons.js'),
    made: ['src/made/icons.js'],
  },
  'a site with a postinstall that makes a folder its build writes in': {
    given: ({ bin }) => writeFileSync(join(bin, 'makes-folder'), 'src/generated'),
    made: ['src/generated'],
  },
  'a site with no lock': {
    given: ({ site }) => rmSync(join(site, 'package-lock.json')),
    made: ['package-lock.json'],
  },
  'a site whose install makes nothing among its code': { given() {}, made: [] },
};

for (const [kind, { given, made }] of Object.entries(SITES)) {
  describe(kind, () => {
    // The fixture, its copy prepared once, of a site that has had a page more.
    const prepared = () => {
      const one = fixture();
      given(one);
      writeFileSync(join(one.site, 'src/old.astro'), '<p>Taken away later</p>');
      assert.equal(one.prepare(), 0);
      const held = (path) => existsSync(join(one.work, 'site', path));
      return { ...one, held, whole: () => assert.deepEqual([...made, 'src/page.astro', 'node_modules/own-package/package.json'].filter((path) => !held(path)), []) };
    };
    // The same as a release made it that took nothing away and noted nothing, long after the page
    // was taken away.
    const older = () => {
      const one = prepared();
      rmSync(join(one.work, 'site/node_modules', NOTE));
      rmSync(join(one.site, 'src/old.astro'));
      return one;
    };

    test('keeps what the install made, at a start with nothing changed, with no npm run', () => {
      const { prepare, installs, whole } = prepared();
      assert.equal(prepare(), 0);
      whole();
      assert.equal(installs(), 1);
    });

    test('keeps it when a page is taken away, which goes with no npm run', () => {
      const { site, prepare, installs, held, whole } = prepared();
      rmSync(join(site, 'src/old.astro'));
      assert.equal(prepare(), 0);
      whole();
      assert.equal(held('src/old.astro'), false);
      assert.equal(installs(), 1);
    });

    test('keeps it when another package is added', () => {
      const { site, manifest, prepare, installs, held, whole } = prepared();
      writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
      rmSync(join(site, 'src/old.astro'));
      for (let start = 0; start < 2; start += 1) {
        assert.equal(prepare(), 0);
        whole();
        assert.equal(held('src/old.astro'), false);
      }
      assert.equal(installs(), 2);
    });

    // Nothing tells what an install made in such a copy, whatever the site's package.json says.
    test('is installed once more in a copy that tells nothing of it, which then holds it, and no page taken away', () => {
      const { prepare, installs, held, whole } = older();
      for (let start = 0; start < 2; start += 1) {
        assert.equal(prepare(), 0);
        whole();
        assert.equal(held('src/old.astro'), false);
      }
      assert.equal(installs(), 2);
    });

    // With no registry to reach, a copy that nothing was changed for ran no npm before, and worked.
    test('goes on with such a copy as it was where that install fails, saying so, and tries again at the next start', () => {
      const { site, work, bin, prepare, installs, held, whole, stderr } = older();
      const record = join(work, 'site/node_modules/.konzilo-installed-from');
      const before = readFileSync(record, 'utf8');
      writeFileSync(join(bin, 'fail'), '');
      writeFileSync(join(site, 'src/page.astro'), '<p>Two</p>');
      assert.equal(prepare(), 0);
      whole();
      assert.ok(held('src/old.astro'), 'nothing says whether an install made it');
      assert.equal(readFileSync(join(work, 'site/src/page.astro'), 'utf8'), '<p>Two</p>');
      assert.match(stderr(), /the registry cannot be reached/);
      assert.match(stderr(), /could not be installed anew.*goes on with/s);
      assert.equal(readFileSync(record, 'utf8'), before, 'an earlier release finds its install as it left it');
      rmSync(join(bin, 'fail'));
      assert.equal(prepare(), 0);
      whole();
      assert.equal(held('src/old.astro'), false);
      assert.equal(installs(), 3);
    });
  });
}

// On a person's own computer the site's folder holds what their own `npm install` made there, which
// goes and comes with their work, and whose absence there says nothing of what the copy should hold.
describe('what an install makes that the site\'s folder holds too', () => {
  const MADE = 'packages/ui/dist/index.js';
  const both = () => {
    const one = fixture();
    writeFileSync(join(one.bin, 'makes'), MADE);
    const own = (held) => {
      if (!held) return rmSync(join(one.site, 'packages'), { recursive: true });
      mkdirSync(join(one.site, MADE, '..'), { recursive: true });
      writeFileSync(join(one.site, MADE), 'made on the computer\n');
    };
    const held = () => existsSync(join(one.work, 'site', MADE));
    return { ...one, own, held };
  };

  test('is made again once the folder holds it no more, and once only', () => {
    const { own, held, prepare, installs } = both();
    own(true);
    prepare();
    prepare();
    assert.equal(installs(), 1);
    own(false);
    for (let start = 0; start < 2; start += 1) {
      assert.equal(prepare(), 0);
      assert.ok(held());
    }
    assert.equal(installs(), 2);
  });

  test('is made again so where the folder came to hold it after the install', () => {
    const { own, held, prepare, installs } = both();
    prepare();
    own(true);
    prepare();
    prepare();
    assert.equal(installs(), 1);
    own(false);
    for (let start = 0; start < 2; start += 1) {
      assert.equal(prepare(), 0);
      assert.ok(held());
    }
    assert.equal(installs(), 2);
  });

  test('stays where that install fails, while a page taken away goes', () => {
    const { site, work, bin, own, held, prepare } = both();
    own(true);
    writeFileSync(join(site, 'src/old.astro'), '<p>Taken away later</p>');
    prepare();
    own(false);
    rmSync(join(site, 'src/old.astro'));
    writeFileSync(join(bin, 'fail'), '');
    assert.equal(prepare(), 0);
    assert.ok(held());
    assert.equal(existsSync(join(work, 'site/src/old.astro')), false);
  });

  test('goes where the install no longer makes it', () => {
    const { bin, own, held, prepare, installs } = both();
    own(true);
    prepare();
    own(false);
    writeFileSync(join(bin, 'makes'), 'src/made/other.js');
    assert.equal(prepare(), 0);
    assert.equal(held(), false);
    assert.equal(installs(), 2);
  });
});

test('leaves the copy as it was where the packages have changed and their install fails, and leaves nothing of that install', () => {
  const { site, work, bin, manifest, prepare } = fixture();
  writeFileSync(join(bin, 'package-makes'), 'public/worker.js');
  prepare();
  const tree = () => readdirSync(work, { recursive: true }).filter((path) => !path.startsWith('node_modules')).sort();
  const before = tree();
  const record = readFileSync(join(work, 'site/node_modules/.konzilo-installed-from'), 'utf8');
  writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
  writeFileSync(join(bin, 'fail'), '');
  assert.notEqual(prepare(), 0);
  assert.deepEqual(tree(), before);
  assert.equal(readFileSync(join(work, 'site/node_modules/.konzilo-installed-from'), 'utf8'), record);
  assert.equal(readFileSync(join(work, 'site/package.json'), 'utf8'), manifest());
});

test('removes at the next start what a start left that was stopped as the new copy had taken the old one\'s place', () => {
  const { work, prepare, installs } = fixture();
  prepare();
  rmSync(join(work, 'install'), { recursive: true });
  mkdirSync(join(work, 'install/replaced/node_modules'), { recursive: true });
  assert.equal(prepare(), 0);
  assert.deepEqual(readdirSync(join(work, 'install')), ['site']);
  assert.equal(installs(), 1);
});

// An install starts from the site's code alone, and Astro's cache of the images it has made spares a
// build minutes.
test('keeps through an install what the program that has the copy made there, and Astro\'s caches', () => {
  const { site, work, manifest, prepare, installs } = fixture();
  prepare();
  const MADE = ['content/.git/HEAD', 'content/posts/a.md', 'dist/index.html', '.astro/types.d.ts', 'node_modules/.astro/data-store.json', 'node_modules/.astro-public/data-store.json'];
  for (const path of MADE) {
    mkdirSync(join(work, 'site', path, '..'), { recursive: true });
    writeFileSync(join(work, 'site', path), 'made');
  }
  writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
  assert.equal(prepare(), 0);
  assert.equal(installs(), 2);
  for (const path of MADE) assert.equal(readFileSync(join(work, 'site', path), 'utf8'), 'made', path);
});

// As `chmod 000` leaves one, by a script of the site's own, or by one of a package's in node_modules.
test('makes the copy ready whatever folder of it a script has left closed, with an install or without', { skip: process.getuid() === 0 && 'root reads every folder' }, () => {
  const { site, work, manifest, prepare, installs, stderr } = fixture();
  mkdirSync(join(site, 'src/held'));
  writeFileSync(join(site, 'src/held/page.astro'), '<p>Held</p>');
  prepare();
  const closed = ['made/inner', 'src/held', 'src', 'node_modules/.cache/inner'];
  const close = (mode) => {
    openFolders(join(work, 'site/node_modules/.cache'));
    for (const path of closed) {
      mkdirSync(join(work, 'site', path), { recursive: true });
      writeFileSync(join(work, 'site', path, 'left.txt'), 'left');
    }
    for (const path of closed) chmodSync(join(work, 'site', path), mode);
  };
  for (const [mode, version, count] of [[0o000, '1.0.0', 1], [0o500, '1.0.0', 1], [0o000, '1.0.1', 2], [0o000, '1.0.1', 2], [0o300, '1.0.2', 3]]) {
    close(mode);
    writeFileSync(join(site, 'package.json'), manifest(version));
    const how = `${mode.toString(8)} at ${version}`;
    assert.equal(prepare(), 0, `${how}: ${stderr()}`);
    assert.equal(installs(), count, how);
    assert.equal(existsSync(join(work, 'site/made')), false, how);
    assert.deepEqual(readdirSync(join(work, 'site/src')).sort(), ['held', 'page.astro'], how);
    assert.deepEqual(readdirSync(join(work, 'site/src/held')), ['page.astro'], how);
    assert.deepEqual(readdirSync(join(work, 'install')), ['site'], how);
  }
});

// An install script may write down where it ran, as in a link it makes.
test('has a path that an install script wrote down as it ran lead to the copy', () => {
  const { site, work, bin, prepare } = fixture();
  mkdirSync(join(site, 'assets'));
  writeFileSync(join(site, 'assets/icon.svg'), '<svg/>');
  writeFileSync(join(bin, 'links'), 'public-icon.svg');
  prepare();
  prepare();
  assert.ok(lstatSync(join(work, 'site/public-icon.svg')).isSymbolicLink());
  assert.equal(realpathSync(join(work, 'site/public-icon.svg')), realpathSync(join(work, 'site/assets/icon.svg')));
});

// Nothing answers where the network swallows what npm sends, and a start is given ten minutes.
test('gives an install that nothing has changed for five minutes, and one the site needs as long as it takes', () => {
  const { site, work, bin, manifest, prepare, installs, stderr } = fixture();
  const limits = () => (existsSync(join(bin, 'limits')) ? readFileSync(join(bin, 'limits'), 'utf8').split('\n').filter(Boolean) : []);
  writeFileSync(join(bin, 'timeout'), '#!/bin/sh\necho "$*" >> "$(dirname "$0")/limits"\nexit 124\n');
  chmodSync(join(bin, 'timeout'), 0o755);
  assert.equal(prepare(), 0);
  writeFileSync(join(site, 'package.json'), manifest('1.0.1'));
  assert.equal(prepare(), 0);
  assert.equal(installs(), 2);
  assert.deepEqual(limits(), []);
  rmSync(join(work, 'site/node_modules', NOTE));
  assert.equal(prepare(), 0);
  assert.equal(limits().length, 1);
  assert.match(limits()[0], /^--kill-after=\d+ 300 npm install /);
  assert.match(stderr(), /installed anew \(status 124\)/);
});

// A program for one platform, as many packages hold theirs, is an optional package, and npm ends well
// where it cannot be fetched.
test('puts no install that lacks an optional package in place of a copy that has it, where nothing has changed', () => {
  const { work, bin, prepare, installs, stderr } = fixture();
  const held = () => existsSync(join(work, 'site/node_modules/for-this-platform/package.json'));
  writeFileSync(join(bin, 'optional'), 'reached');
  prepare();
  rmSync(join(work, 'site/node_modules', NOTE));
  writeFileSync(join(bin, 'optional'), 'out of reach');
  assert.equal(prepare(), 0);
  assert.ok(held());
  assert.match(stderr(), /npm could not fetch node_modules\/for-this-platform, which the copy has/);
  writeFileSync(join(bin, 'optional'), 'reached');
  for (let start = 0; start < 2; start += 1) {
    assert.equal(prepare(), 0);
    assert.ok(held());
  }
  assert.equal(installs(), 3);
});

// What a site's folder holds beside its code: a local copy's settings and passwords, and on a
// server its settings file, which Compose reads, readable by its owner alone (ADR 0087).
test('copies none of the settings and passwords beside the site\'s code, and copies past a file it may not read', () => {
  const { site, work, prepare, stderr } = fixture();
  mkdirSync(join(site, 'local-secrets'));
  writeFileSync(join(site, 'local-secrets/instance-password'), 'known');
  writeFileSync(join(site, '.env'), 'KONZILO_SITE=a-site\n');
  writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  assert.equal(prepare(), 0);
  for (const left of ['local-secrets', '.env', 'server.env']) assert.equal(existsSync(join(work, 'site', left)), false, left);
  // Nor does one stay that a copy was once given.
  writeFileSync(join(work, 'site/server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  assert.equal(prepare(), 0);
  assert.equal(existsSync(join(work, 'site/server.env')), false);
  assert.equal(readFileSync(join(work, 'site/src/page.astro'), 'utf8'), '<p>One</p>');
  chmodSync(join(site, 'server.env'), 0o000);
  try {
    assert.equal(prepare(), 0);
    assert.doesNotMatch(stderr(), /server\.env/);
  } finally {
    chmodSync(join(site, 'server.env'), 0o600);
  }
});

// The builder tells a change of the site's code by what the site's folder holds, so it reads none of
// what the copy leaves out, a server's settings among them, which it may not read (ADR 0087).
test('has the builder count none of what the copy leaves out as the site\'s code', () => {
  const { site, folder: core } = fixture();
  mkdirSync(join(site, 'workspaces/mark'), { recursive: true });
  writeFileSync(join(site, 'workspaces/mark/index.js'), 'a workspace');
  const code = codeOf(site, core);
  for (const name of ['node_modules', 'workspaces/mark/node_modules', 'dist', '.astro', '.git', 'local-secrets', 'content', 'demo-content']) {
    mkdirSync(join(site, name));
    writeFileSync(join(site, name, 'one'), 'left out');
    assert.equal(codeOf(site, core), code, name);
  }
  for (const name of ['.env', 'server.env']) {
    writeFileSync(join(site, name), 'left out', { mode: 0o000 });
    assert.equal(codeOf(site, core), code, name);
  }
  writeFileSync(join(site, 'workspaces/mark/index.js'), 'changed');
  assert.notEqual(codeOf(site, core), code);
});

// The builder's image holds the script where the builder and the preview run it, so what it runs
// beside it must be there too.
test('is copied into the builder\'s image with what it runs beside it', () => {
  const dockerfile = readFileSync(fileURLToPath(new URL('../compose/builder/Dockerfile', import.meta.url)), 'utf8');
  for (const file of ['prepare-site.sh', 'installed-from.js', 'image-packages.js', 'site-copy.js']) assert.match(dockerfile, new RegExp(`^COPY compose/builder/${file} compose/builder/${file}$`, 'm'), file);
  assert.match(dockerfile, /^COPY src src$/m, 'and what those import of the core');
});
