// What a raise of a site has to keep (raise/lib/kept.js): each kind of thing the site held before,
// lost or changed, is told of by name, so that a raise that loses it is red.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { lostIn, notWhole, servicesOff } from '../raise/lib/kept.js';

const held = () => ({
  people: [
    { login: 'adam', signsIn: true, reads: true, writes: true },
    { login: 'rut', signsIn: true, reads: true, writes: false },
  ],
  source: { 'articles/a1.md': '1a', 'articles/b2.md': '2b', 'settings.json': '3c' },
  saves: [{ sha: 'k1', by: 'Adam', message: 'Start' }],
  posts: [
    { path: 'articles/a1.md', address: '/one/', shown: true },
    { path: 'articles/b2.md', address: '/two/', shown: true },
  ],
  coming: [{ path: 'articles-coming/c3.md', status: 'scheduled' }],
  met: [{ what: 'the redirect', address: '/old/', status: 301 }],
  originals: [{ path: 'media/hill.webp', sha256: '55' }],
  shares: [{ id: 's1', state: 'open' }],
  forms: [{ name: 'contact', recipients: ['desk@example.org'], retention: 30 }],
  purges: [{ at: '2026-01-02T03:04:05.000Z', by: { login: 'adam' } }],
  submissions: [{ id: 1, sentAt: '2026-01-02T03:04:05.000Z', language: 'en-GB', fields: [{ name: 'message', label: 'Message', value: 'Hello' }] }],
  consentRecords: [{ id: '00000000-0000-4000-8000-000000000001', chosen: '2026-01-02T03:04:05.000Z', control: 'accept', services: { film: true } }],
  backup: [{ destination: '/destination/site', level: 'standard', due: '03:00', snapshots: [{ id: 'aa', time: '2026-01-02T03:00:00.000Z' }] }],
  files: { 'package.json': 'aa', 'src/layouts/Site.astro': 'bb', '.env': 'cc' },
  manifest: { name: 'garden', engines: { node: '>=22', konzilo: '0.43' }, dependencies: { slug: '1.0.0' } },
});
// What is lost where `change` was done to what the site held.
const after = (change, options) => {
  const now = held();
  change(now);
  return lostIn(held(), now, options);
};

describe('a site to raise', () => {
  const before = (change) => {
    const now = held();
    change(now);
    return notWhole(now);
  };

  test('is whole where each thing it was filled with is there to lose', () => {
    assert.deepEqual(before(() => {}), []);
    assert.deepEqual(before((now) => now.met.push({ what: 'the closed address', address: '/closed/', status: 410 })), []);
  });

  test('is not where something was never there, which a raise would keep so', () => {
    assert.deepEqual(before((now) => { now.people[1].signsIn = 'the password is refused'; }), ['the person rut does not sign in: the password is refused']);
    assert.deepEqual(before((now) => { now.posts[0].shown = false; }), ['the post articles/a1.md does not show its words']);
    assert.deepEqual(before((now) => now.met.push({ what: 'the draft behind the share link', shown: false })), ['the draft behind the share link does not show its words']);
    assert.deepEqual(before((now) => now.met.push({ what: 'the picture', address: '/one/', status: 200, picture: null })), ['the picture, at /one/, shows no picture']);
    assert.deepEqual(before((now) => { now.met[0].status = 404; }), ['the redirect, at /old/, answers 404']);
    assert.deepEqual(before((now) => { now.originals[0].sha256 = null; }), ['the original media/hill.webp is not there']);
  });
});

describe('what a raise keeps', () => {
  test('is everything the site held, where nothing changed, or something came to it', () => {
    assert.deepEqual(after(() => {}), []);
    assert.deepEqual(after((now) => {
      now.posts.push({ path: 'articles/c3.md', address: '/three/', shown: true });
      now.source['articles/c3.md'] = '4d';
      now.submissions.push({ id: 2, sentAt: '2026-01-03T00:00:00.000Z', language: 'en-GB', fields: [] });
      now.consentRecords[0].shown = { banner: {} };
    }), []);
  });

  test('tells of a consent record that is gone, and of one that says something else', () => {
    assert.deepEqual(after((now) => now.consentRecords.pop()), ['the consent record 00000000-0000-4000-8000-000000000001 of 2026-01-02T03:04:05.000Z is gone']);
    assert.deepEqual(after((now) => { now.consentRecords[0].services.film = false; }), ['the consent record 00000000-0000-4000-8000-000000000001 of 2026-01-02T03:04:05.000Z has another services: {"film":false}, not {"film":true}']);
  });

  test('tells of a submission that is gone, and of one that says something else', () => {
    assert.deepEqual(after((now) => now.submissions.pop()), ['the submission 1 is gone']);
    assert.match(after((now) => { now.submissions[0].fields[0].value = 'Hi'; }).join(), /^the submission 1 has another fields: /);
  });

  test('tells of a post that is gone, or that visitors no longer meet', () => {
    assert.deepEqual(after((now) => now.posts.shift()), ['the post articles/a1.md is gone']);
    assert.deepEqual(after((now) => { now.posts[1].shown = false; }), ['the post articles/b2.md has another shown: false, not true']);
  });

  test('tells of a person who is gone, does not sign in with the same second factor, or may do less or more', () => {
    assert.deepEqual(after((now) => now.people.pop()), ['the person rut is gone']);
    assert.deepEqual(after((now) => { now.people[0].signsIn = false; }), ['the person adam has another signsIn: false, not true']);
    assert.deepEqual(after((now) => { now.people[1].writes = true; }), ['the person rut has another writes: true, not false']);
  });

  test('tells of a file of the site\'s own that changed, went or came, but one the path itself changes', () => {
    assert.deepEqual(after((now) => { now.files['src/layouts/Site.astro'] = 'dd'; }), ['the site\'s file src/layouts/Site.astro changed']);
    assert.deepEqual(after((now) => { delete now.files['.env']; }), ['the site\'s file .env is gone']);
    assert.deepEqual(after((now) => { now.files['compose.yaml'] = 'ee'; }), ['the site\'s file compose.yaml came with the raise']);
  });

  test('takes for no loss that the path names another major in the site\'s package.json, and nothing else done to it', () => {
    const naming = (now) => {
      now.files['package.json'] = 'ff';
      now.manifest.engines.konzilo = '0.44';
    };
    assert.deepEqual(after(naming), ['the site\'s file package.json changed']);
    assert.deepEqual(after(naming, { names: '0.44' }), []);
    assert.deepEqual(after(() => {}, { names: '0.44' }), ['the site\'s file package.json does not name 0.44']);
    const beyond = ['the site\'s file package.json changed in more than the major it names'];
    assert.deepEqual(after((now) => { naming(now); now.manifest.dependencies = {}; }, { names: '0.44' }), beyond);
    assert.deepEqual(after((now) => { naming(now); delete now.manifest.engines.node; }, { names: '0.44' }), beyond);
    assert.deepEqual(after((now) => { delete now.files['package.json']; now.manifest = null; }, { names: '0.44' }), ['the site\'s file package.json is gone']);
  });

  test('takes for no loss what the site\'s developer wrote in its files for the release, and nothing else done to them', () => {
    const written = { 'src/layouts/Site.astro': 'dd' };
    assert.deepEqual(after((now) => { now.files['src/layouts/Site.astro'] = 'dd'; }, { written }), []);
    assert.deepEqual(after((now) => { now.files['src/layouts/Site.astro'] = 'ee'; }, { written }), ['the site\'s file src/layouts/Site.astro changed']);
    assert.deepEqual(after(() => {}, { written }), ['the site\'s file src/layouts/Site.astro changed']);
    const step = { 'migrations/0001-name.js': 'ab' };
    assert.deepEqual(after((now) => { now.files['migrations/0001-name.js'] = 'ab'; }, { written: step }), []);
    assert.deepEqual(after((now) => { now.files['migrations/0001-name.js'] = 'cd'; }, { written: step }), ['the site\'s file migrations/0001-name.js changed']);
    assert.deepEqual(after(() => {}, { written: step }), ['the site\'s file migrations/0001-name.js is gone']);
  });

  test('takes for no loss what the release\'s own steps make of a file of the source, and nothing else done to it', () => {
    const brought = { 'settings.json': '3d' };
    assert.deepEqual(after((now) => { now.source['settings.json'] = '3d'; }, { brought }), []);
    assert.deepEqual(after((now) => { now.source['settings.json'] = '9f'; }, { brought }), ['the source file settings.json changed']);
    assert.deepEqual(after(() => {}, { brought }), ['the source file settings.json is as it was, though the release\'s own steps change it']);
    assert.deepEqual(after((now) => { now.source['articles/a1.md'] = '9f'; }, { brought }), ['the source file articles/a1.md changed', 'the source file settings.json is as it was, though the release\'s own steps change it']);
  });

  test('tells of a snapshot of the backup that is gone', () => {
    assert.deepEqual(after((now) => now.backup[0].snapshots.pop()), ['the backup destination /destination/site no longer holds the snapshot aa of 2026-01-02T03:00:00.000Z']);
  });

  test('is told of only where the site held something of each kind, so that an empty site proves nothing', () => {
    for (const kind of ['people', 'saves', 'posts', 'coming', 'met', 'originals', 'submissions', 'consentRecords', 'shares', 'forms', 'purges', 'backup']) assert.throws(() => lostIn({ ...held(), [kind]: [] }, held()), new RegExp(`held no ${kind}`));
    assert.throws(() => lostIn({ ...held(), source: {} }, held()), /held no source files/);
    assert.throws(() => lostIn({ ...held(), files: {} }, held()), /held no files/);
  });
});

describe('the services a site runs', () => {
  const wanted = { web: 'r/konzilo-web:0.44.0@sha256:11', forgejo: 'forgejo:17@sha256:22', backup: 'r/konzilo-backup:0.44.0@sha256:33', seed: 'r/konzilo:0.44.0@sha256:44' };
  const up = (image) => ({ image, status: 'running', exit: 0, health: null });
  const ended = (image, exit = 0) => ({ image, status: 'exited', exit, health: null });
  const running = () => ({ web: { ...up(wanted.web), health: 'healthy' }, forgejo: up(wanted.forgejo), seed: ended(wanted.seed) });
  const services = ['forgejo', 'seed', 'web'];
  const off = (change, more = {}) => {
    const now = running();
    change(now);
    return servicesOff({ running: now, before: running(), wanted, services, ...more });
  };

  test('are the release\'s, service by service, one that did its work once among them', () => {
    assert.deepEqual(off(() => {}), []);
  });

  test('are told of where a service runs another image, or is one the release has none for', () => {
    assert.deepEqual(off((now) => {
      now.web.image = 'r/konzilo-web:0.43.1@sha256:44';
      now.extra = up('x@sha256:55');
    }), [
      'extra runs x@sha256:55, and the release has no such service',
      'web runs r/konzilo-web:0.43.1@sha256:44, not r/konzilo-web:0.44.0@sha256:11',
    ]);
  });

  test('are told of where the release starts a service that is not there, one new in it among them', () => {
    assert.deepEqual(off((now) => { delete now.forgejo; }), ['forgejo does not run, though the release starts it']);
    assert.deepEqual(off(() => {}, { services: [...services, 'backup'] }), ['backup does not run, though the release starts it']);
  });

  test('are told of where a service has stopped, starts over and over, or says that it is not well', () => {
    assert.deepEqual(off((now) => { now.seed = ended(wanted.seed, 1); }), ['seed has ended with 1']);
    assert.deepEqual(off((now) => { now.forgejo = ended(wanted.forgejo); }), ['forgejo has ended, and ran before']);
    assert.deepEqual(off((now) => { now.forgejo.status = 'restarting'; }), ['forgejo is restarting']);
    assert.deepEqual(off((now) => { now.web.health = 'unhealthy'; }), ['web is unhealthy']);
    assert.deepEqual(off((now) => { now.web.status = 'created'; }), ['web is created']);
  });

  test('may lack a service the release has no more', () => {
    assert.deepEqual(servicesOff({ running: { web: running().web }, before: { ...running(), old: up('o@sha256:66') }, wanted, services: ['web'] }), []);
  });
});
