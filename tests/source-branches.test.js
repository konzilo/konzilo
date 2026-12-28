// What Forgejo keeps of the source repository's branches and tags for the instance's account alone, or
// from everybody, as the seed makes sure of at every start (ADR 0008, ADR 0078).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { keepSource } from '../src/source-branches.js';

const SOURCE = '/repos/harbour/source';

// Forgejo's API for a repository's rules of branches and tags and for its tags, as a stand-in keeps
// them, with every call that changes one, in the order they came.
function forgejo({ branches = [], tagRules = [], tags = [] } = {}) {
  const held = { branches: structuredClone(branches), tagRules: tagRules.map((rule, at) => ({ id: at + 1, ...rule })), tags: new Set(tags) };
  const changes = [];
  const call = async (method, path, body) => {
    if (method !== 'GET') changes.push(`${method} ${path.slice(SOURCE.length + 1)}`);
    const [, what, name] = /^\/repos\/harbour\/source\/(branch_protections|tag_protections|tags)(?:\/(.+))?$/.exec(path) ?? [];
    const named = name === undefined ? undefined : decodeURIComponent(name);
    if (what === 'branch_protections') {
      const found = held.branches.find((rule) => rule.rule_name === named);
      if (method === 'GET') return { status: 200, body: held.branches };
      if (method === 'POST') return { status: 201, body: held.branches[held.branches.push({ push_whitelist_usernames: [], push_whitelist_teams: [], ...body }) - 1] };
      if (method === 'PATCH' && found) return { status: 200, body: Object.assign(found, body) };
    }
    if (what === 'tag_protections') {
      const found = held.tagRules.find((rule) => rule.id === Number(named));
      if (method === 'GET') return { status: 200, body: held.tagRules };
      if (method === 'POST') return { status: 201, body: held.tagRules[held.tagRules.push({ id: held.tagRules.length + 1, ...body }) - 1] };
      if (method === 'PATCH' && found) return { status: 200, body: Object.assign(found, body) };
    }
    if (what === 'tags' && method === 'DELETE') return held.tags.delete(named) ? { status: 204, body: null } : { status: 404, body: { message: 'not found' } };
    return { status: 404, body: { message: `nothing at ${method} ${path}` } };
  };
  return { call, held, changes };
}
const ruleOf = ({ held }, name) => held.branches.find((rule) => rule.rule_name === name);

describe('keeping the source repository\'s branches and tags', () => {
  test('keeps main from a push by force and from being deleted, by a rule that lets everybody who may write push', async () => {
    const one = forgejo();
    await keepSource(one.call, 'harbour/source');
    const { enable_push: pushes, enable_push_whitelist: some } = ruleOf(one, 'main');
    assert.deepEqual({ pushes, some }, { pushes: true, some: false });
  });

  test('keeps the record of purges to the instance\'s account alone', async () => {
    const one = forgejo();
    await keepSource(one.call, 'harbour/source');
    const { enable_push: pushes, enable_push_whitelist: some, push_whitelist_usernames: who } = ruleOf(one, 'konzilo-purges');
    assert.deepEqual({ pushes, some, who }, { pushes: true, some: true, who: ['konzilo'] });
  });

  test('lets the instance\'s account alone make a tag, and takes away one that goes by the name of a branch it reads, since Git and Forgejo read a tag before a branch', async () => {
    const one = forgejo({ tags: ['main', 'konzilo-purges', 'v1'] });
    await keepSource(one.call, 'harbour/source');
    assert.deepEqual(one.held.tagRules.map(({ name_pattern: pattern, whitelist_usernames: who, whitelist_teams: teams }) => ({ pattern, who, teams })), [{ pattern: '*', who: ['konzilo'], teams: [] }]);
    assert.deepEqual([...one.held.tags], ['v1'], 'another tag stays');
    assert.ok(one.changes.indexOf('POST tag_protections') < one.changes.indexOf('DELETE tags/main'), 'taken away once nobody can make it again');
  });

  test('changes nothing that is so already', async () => {
    const one = forgejo();
    await keepSource(one.call, 'harbour/source');
    one.changes.length = 0;
    await keepSource(one.call, 'harbour/source');
    assert.deepEqual(one.changes.filter((change) => !change.startsWith('DELETE tags/')), []);
  });

  test('puts right the rule of tags where it has been changed, and leaves one of main\'s that somebody made as it is, since any keeps main from a push by force', async () => {
    const theirs = { rule_name: 'main', enable_push: true, enable_push_whitelist: true, push_whitelist_usernames: ['anna'], push_whitelist_teams: [], require_signed_commits: true };
    const one = forgejo({
      branches: [theirs],
      tagRules: [{ name_pattern: '*', whitelist_usernames: ['ebba'], whitelist_teams: ['editors'] }],
    });
    await keepSource(one.call, 'harbour/source');
    assert.deepEqual(ruleOf(one, 'main'), theirs);
    assert.deepEqual(one.held.tagRules, [{ id: 1, name_pattern: '*', whitelist_usernames: ['konzilo'], whitelist_teams: [] }]);
  });

  test('makes no rule of main in a site an earlier version may be brought back to, which knows of none and could then make no purge', async () => {
    const one = forgejo();
    await keepSource(one.call, 'harbour/source', { isNew: false });
    assert.deepEqual(one.held.branches.map((rule) => rule.rule_name), ['konzilo-purges']);
    assert.equal(one.held.tagRules.length, 1);
  });

  test('says which rule Forgejo would not take', async () => {
    const one = forgejo();
    const call = async (method, path, body) => (method === 'POST' && path.endsWith('/tag_protections') ? { status: 403, body: { message: 'no' } } : one.call(method, path, body));
    await assert.rejects(keepSource(call, 'harbour/source'), /tag.*403/);
  });
});
