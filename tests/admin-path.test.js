// The site's admin path (ADR 0093): the intake refuses a post, a term's page, an other address
// and a rule of the site's at it, at the root and under each language's prefix, naming the
// address, and nothing below it; a site that names another path has that one kept, and a site
// that switches it off keeps nothing.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ADMIN_ADDRESS_SHAPE, adminPathAt, adminPaths } from '../src/format/admin-path.js';
import { readRules } from '../src/intake/rules-file.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost } from './lib/intake.js';

const story = { label: 'Story', plural: 'Stories', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] };
const one = (declared = {}) => ({ language: 'en_GB', types: { story }, ...declared });
const two = (declared = {}) => ({ languages: ['sv_SE', 'en_GB'], types: { story: { ...story, address: { sv_SE: '/{slug}/', en_GB: '/{slug}/' } } }, ...declared });
const article = (fields = {}) => sourcePost({ title: 'An article', slug: 'an-article', status: 'published', ...fields });
const refusals = (result) => result.refusals.map(({ name, values }) => [name, values.address ?? values.source]);

describe('the addresses of the admin path', () => {
  test('are the path at the root, and on a site in several languages under each prefix too', () => {
    assert.deepEqual(adminPaths(siteDescription(one())), ['/admin']);
    assert.deepEqual(adminPaths(siteDescription(two({ adminPath: '/editor' }))), ['/editor', '/sv/editor', '/en/editor']);
    assert.deepEqual(adminPaths(siteDescription(two({ adminPath: false }))), []);
  });

  test('each have the shape of an admin address, one plain segment at the root or under a prefix', () => {
    for (const address of [...adminPaths(siteDescription(one())), ...adminPaths(siteDescription(two({ adminPath: '/the_editor-2' })))]) assert.match(address, ADMIN_ADDRESS_SHAPE, address);
    for (const address of ['/admin/', '/Admin', '/a b', 'admin', '/a/b/c', '/sv/a_b/c']) assert.doesNotMatch(address, ADMIN_ADDRESS_SHAPE, address);
  });

  test('hold an address at the path, with or without its last slash, whatever its query, and nothing below it', () => {
    const paths = ['/admin', '/sv/admin'];
    for (const address of ['/admin', '/admin/', '/admin?x=1', '/sv/admin/', '/%61dmin']) assert.notEqual(adminPathAt(address, paths), null, address);
    for (const address of ['/admin/anything/', '/Admin', '/administration/', '/en/admin/', '/']) assert.equal(adminPathAt(address, paths), null, address);
    assert.equal(adminPathAt('/admin/', []), null);
  });
});

describe('the intake', () => {
  test('refuses a post at the admin path, naming the address, and takes one below it', () => {
    const result = run({ 'articles/aaaaaaaaaaaa.md': article({ slug: 'admin' }), 'articles/bbbbbbbbbbbb.md': article({ slug: 'administration' }) }, one());
    assert.deepEqual(refusals(result), [['refusal.address-admin', '/admin/']]);
    assert.match(result.refusals[0].reason, /\/admin\/.*editor/);
  });

  test('refuses an other address at the admin path, with a query too', () => {
    const result = run({ 'articles/aaaaaaaaaaaa.md': article({ otherAddresses: [{ address: '/admin?from=mail' }] }) }, one());
    assert.deepEqual(refusals(result), [['refusal.address-admin', '/admin?from=mail']]);
  });

  test('refuses a rule of the site\'s at the admin path, and takes one below it', () => {
    const { problems } = readRules({ rules: [{ from: '/admin/', to: '/x/', status: 301 }, { from: '/admin/old/', to: '/x/', status: 301 }] }, { adminPaths: ['/admin'] });
    assert.deepEqual(problems.map(({ entry, reason }) => [entry, reason.name, reason.values.source]), [['1', 'refusal.rule-admin', '/admin/']]);
    assert.deepEqual(readRules({ rules: [{ from: '/admin/', to: '/x/', status: 301 }] }).problems, []);
  });

  test('refuses on a site in several languages the path under each prefix', () => {
    const result = run({ 'articles/sv-SE/aaaaaaaaaaaa.md': article({ slug: 'admin' }), 'articles/en-GB/bbbbbbbbbbbb.md': article({ slug: 'admin' }) }, two());
    assert.deepEqual(refusals(result).sort(), [['refusal.address-admin', '/en/admin/'], ['refusal.address-admin', '/sv/admin/']]);
  });

  test('keeps the path a site names in place of /admin, and nothing at all where it is switched off', () => {
    const files = { 'articles/aaaaaaaaaaaa.md': article({ slug: 'admin' }), 'articles/bbbbbbbbbbbb.md': article({ slug: 'editor' }), 'redirects.json': { rules: [{ from: '/admin', to: '/x/', status: 301 }] } };
    assert.deepEqual(refusals(run(files, one({ adminPath: '/editor' }))), [['refusal.address-admin', '/editor/']]);
    assert.deepEqual(refusals(run(files, one({ adminPath: false }))), []);
  });
});
