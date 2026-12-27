// What the source repository holds decides nothing about whom the core gives its credential, what it
// fetches or how it reads a file (ADR 0022, ADR 0027), whoever saved it. In the builder's own container,
// with the Git and the Git LFS a site is built with, the build's checkout, the live preview's and the
// purge's search each read a source whose files speak to Git, or that is led elsewhere by an answer,
// from a stand-in for Forgejo, beside a stranger's host that notes what it is sent (lib/git-hosts.mjs):
// the stranger is sent no credential, and the site's files are read as they were saved. And against the
// site's real Forgejo, an Editor's one save of such files, with a name no folder can hold among them,
// is built, with their post and its image on the site, the name refused alone, and the settings told of.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { sharp } from '../tests/lib/images.js';
import { makeSite } from './lib/site.js';

const HOSTS = readFileSync(fileURLToPath(new URL('lib/git-hosts.mjs', import.meta.url)), 'utf8');

describe('a source whose files speak to Git', () => {
  let site;
  let token;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const api = async (path, init = {}) => {
    const answer = await get(`${site.origin.git}/api/v1/repos/${site.name}/source${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    return answer.json();
  };
  const fileOf = async (path) => {
    const { content, sha } = await api(`/contents/${path}`);
    return { text: Buffer.from(content, 'base64').toString(), sha };
  };
  // The build of the commit `sha`, as the builder recorded it.
  const buildOf = async (sha, within = 300_000) => {
    for (const deadline = Date.now() + within; ;) {
      let record = {};
      try {
        record = JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
      } catch {
        // The builder has recorded no build yet.
      }
      if (record.source === sha) return record;
      assert.ok(Date.now() < deadline, `waited in vain for a build of ${sha}`);
      await new Promise((go) => setTimeout(go, 1000));
    }
  };

  before(async () => {
    site = await makeSite({ name: `accept-hosts-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    assert.equal((await buildOf((await api('/branches/main')).commit.id, 600_000)).outcome, 'live');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('sends its credential to Forgejo alone, and is read as it was saved, whatever its files or an answer say', () => {
    const { plain, ...cases } = JSON.parse(site.compose('exec', '-T', 'builder', 'node', '--input-type=module', '--eval', HOSTS));
    assert.ok(Object.keys(cases).length >= 30);
    for (const [name, readers] of Object.entries({ plain, ...cases })) {
      const led = name.startsWith('led elsewhere');
      for (const [reader, { failed, stranger, held, documents }] of Object.entries(readers)) {
        const about = `${reader}, ${name}`;
        assert.deepEqual(stranger.filter(({ credential }) => credential !== null), [], `${about}: no credential to a stranger`);
        if (led) continue;
        assert.deepEqual(failed.filter((one) => one !== null), [], about);
        assert.deepEqual(stranger, [], `${about}: nothing asked of a stranger`);
        if (held === undefined) continue;
        assert.deepEqual(Object.fromEntries(Object.keys(plain.builder.held).map((path) => [path, held[path]])), plain.builder.held, `${about}: read as it was saved`);
        assert.equal(documents, 1, `${about}: the one document a post names is fetched`);
      }
    }
    assert.ok(cases['led elsewhere for an object'].builder.stranger.length > 0, 'an answer did lead there');
  });

  test('is built from the real Forgejo with what an Editor saved in it, the one name no folder can hold refused alone', async () => {
    const [article] = (await api('/contents/articles')).filter(({ name }) => name.endsWith('.md'));
    const [, fields] = /^---\n([\s\S]*?)\n---\n/.exec((await fileOf(article.path)).text);
    const others = fields.split('\n').filter((line) => !/^(?:title|headline|slug|status):/.test(line)).join('\n');
    const post = `articles/${randomBytes(6).toString('hex')}.md`;
    const picture = `media/boat-${randomBytes(5).toString('hex')}.png`;
    const long = `articles/${'n'.repeat(300)}.md`;
    const attributes = await fileOf('.gitattributes');
    const saved = {
      '.lfsconfig': '[lfs]\n\turl = http://nowhere.invalid/taken\n\tfetchexclude = *\n',
      '.gitattributes': `${attributes.text}articles/** working-tree-encoding=UTF-16\n`,
      [picture]: await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#246' } }).png().toBuffer(),
      [post]: `---\ntitle: Båten på ön\nheadline: Båten på ön\nslug: baten-pa-on\nstatus: published\n${others}\n---\n\nThe boat lies at the quay.\n\n![A boat at a quay](/${picture})\n`,
      [long]: 'A post nobody can open.\n',
    };
    const { commit } = await api('/contents?sudo=ebba', {
      method: 'POST',
      body: JSON.stringify({ message: 'A save', files: Object.entries(saved).map(([path, contents]) => ({ path, content: Buffer.from(contents).toString('base64'), ...(path === '.gitattributes' ? { operation: 'update', sha: attributes.sha } : { operation: 'create' }) })) }),
    });
    const record = await buildOf(commit.sha);
    assert.equal(record.reason, null, 'the build itself went through');
    assert.deepEqual(record.posts[post].state, 'live', JSON.stringify(record.posts[post]));
    assert.deepEqual(record.refusals.map(({ file, name }) => [file, name]), [[long, 'refusal.file-name-long']]);
    assert.ok(record.warnings.some(({ file, name }) => file === '.lfsconfig' && name === 'warning.git-settings'));
    const page = await (await get(`${site.origin.site}${record.posts[post].address}`)).text();
    assert.match(page, /Båten på ön/);
    assert.match(page, /alt="A boat at a quay"/);
  });
});
