// The files of the core that the service's image holds (ADR 0005): from a checkout with its
// dependencies installed, every file the given programs load, at any depth, by `import … from`,
// `import(…)` of a string or `new URL(…, import.meta.url)`, which is how a module names a file it
// runs or reads at run time, or, with a slash last, a folder it reads, which is then there whole; the core's package.json, which makes them modules; and each package they
// import, whole but for its own node_modules, with each package it depends on and has installed,
// found as Node finds it. Nothing else of the core, so that the role that faces visitors holds
// Node and the service's code alone.
//
//   node compose/service/files.js <program>...    run in the checkout: one path to a line

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// What a module names: the string of a statement's `import … from '…'` or `export … from '…'`,
// of `import '…'`, of `import('…')`, and of `new URL('…', import.meta.url)`.
const NAMED = /^\s*(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"\s,]+)['"]|^\s*import\s*['"]([^'"\s,]+)['"]|\bimport\s*\(\s*['"]([^'"\s,]+)['"]\s*\)|\bnew URL\(\s*['"]([^'"\s,]+)['"]\s*,\s*import\.meta\.url\s*\)/gm;

// The modules and files a module's text names, in its order.
export const namedIn = (text) => [...text.matchAll(NAMED)].map((match) => match.slice(1).find(Boolean));

// By code units, since a sort by the machine's language would differ between machines.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const isFile = (path) => existsSync(path) && statSync(path).isFile();
const isFolder = (path) => existsSync(path) && statSync(path).isDirectory();

// The package a bare specifier names: `name` or `@scope/name`.
const packageOf = (specifier) => (specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]);

// The folder of the package `name` as Node finds it from `from`: in the nearest node_modules up.
function findPackage(root, from, name) {
  for (let folder = from; ; folder = dirname(folder)) {
    const candidate = join(folder, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    if (folder === root || dirname(folder) === folder) return null;
  }
}

// Every file below `folder`, but a node_modules within it.
function filesBelow(folder) {
  const found = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) found.push(...filesBelow(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

// The paths, from `root`, of what `programs`, each a path from `root`, need of the checkout there.
export function serviceFiles(root, programs) {
  const top = resolve(root);
  const files = new Set([join(top, 'package.json')]);
  const packages = new Set();

  const addPackage = (folder) => {
    if (packages.has(folder)) return;
    packages.add(folder);
    for (const file of filesBelow(folder)) files.add(file);
    const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const wanted = { ...manifest.peerDependencies, ...manifest.optionalDependencies, ...manifest.dependencies };
    for (const name of Object.keys(wanted).sort(byText)) {
      const found = findPackage(top, folder, name);
      if (found) addPackage(found);
      else if (manifest.dependencies?.[name]) throw new Error(`${relative(top, folder)} depends on ${name}, which is not installed`);
    }
  };

  const addModule = (file) => {
    if (files.has(file) && !programs.some((program) => resolve(top, program) === file)) return;
    files.add(file);
    if (!/\.(m?js)$/.test(file)) return;
    for (const specifier of namedIn(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('node:')) continue;
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const target = resolve(dirname(file), specifier);
        if (specifier.endsWith('/') && isFolder(target)) {
          for (const below of filesBelow(target)) files.add(below);
          continue;
        }
        if (!isFile(target)) throw new Error(`${relative(top, file)} names ${specifier}, which is no file`);
        if (!files.has(target)) addModule(target);
        continue;
      }
      const found = findPackage(top, dirname(file), packageOf(specifier));
      if (!found) throw new Error(`${relative(top, file)} imports ${specifier}, which is not installed`);
      addPackage(found);
    }
  };

  for (const program of programs) addModule(resolve(top, program));
  return [...files].map((file) => relative(top, file).split(sep).join('/')).sort(byText);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const programs = process.argv.slice(2);
    if (programs.length === 0) throw new Error('usage: files.js <program>...');
    process.stdout.write(`${serviceFiles(process.cwd(), programs).join('\n')}\n`);
  } catch (error) {
    console.error(`files: ${error.message}`);
    process.exitCode = 1;
  }
}
