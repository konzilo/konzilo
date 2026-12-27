// What a site is told of the packages it depends on that are made for the core's package by its former
// name (src/former-packages.js, ADR 0011): each by the line of the site's lock it stands on, whether the
// site names it or another package brings it, and nothing of a package that knows the name of today.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { formerPackages } from '../src/former-packages.js';

let site;
beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), `konzilo-former-packages-${process.pid}-`));
});
afterEach(() => rmSync(site, { recursive: true, force: true }));

const locks = (packages) => writeFileSync(join(site, 'package-lock.json'), `${JSON.stringify({ name: 'a-site', lockfileVersion: 3, packages }, null, 2)}\n`);

test('each package made for the core by its former name is told, by its line in the lock, with what to do', () => {
  locks({
    '': { name: 'a-site', dependencies: { 'acme-cards': '^1.2.0', plain: '1.0.0' } },
    'node_modules/acme-cards': { version: '1.2.0', peerDependencies: { '@kntnt/konzilo': '>=0.41' } },
    'node_modules/plain': { version: '1.0.0', dependencies: { '@acme/parts': '2.0.0' } },
    'node_modules/plain/node_modules/@acme/parts': { version: '2.0.0', dependencies: { '@kntnt/konzilo': '0.44.1' } },
  });
  assert.deepEqual(formerPackages(site), [
    'package-lock.json:12: warning: the package acme-cards 1.2.0 is made for @kntnt/konzilo, the former name of @konzilo/core, which resolves nowhere now: take a version of it made for @konzilo/core, or do without it',
    'package-lock.json:24: warning: the package @acme/parts 2.0.0 is made for @kntnt/konzilo, the former name of @konzilo/core, which resolves nowhere now: take a version of it made for @konzilo/core, or do without it',
  ]);
});

test('nothing is told of a package that knows the name of today too, of the site itself, or of a site with no lock or one npm cannot read', () => {
  assert.deepEqual(formerPackages(site), []);
  locks({
    '': { name: 'a-site', dependencies: { '@kntnt/konzilo': '0.44.1' } },
    'node_modules/acme-cards': { version: '1.3.0', peerDependencies: { '@kntnt/konzilo': '>=0.41', '@konzilo/core': '>=0.45' } },
    'node_modules/@kntnt/konzilo-notes': { version: '1.0.0' },
  });
  assert.deepEqual(formerPackages(site), []);
  writeFileSync(join(site, 'package-lock.json'), '{ "packages": ');
  assert.deepEqual(formerPackages(site), []);
});
