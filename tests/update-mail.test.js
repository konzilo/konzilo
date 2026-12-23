// The mails the update timer sends a site's Admins (ADR 0013): what happened, whether anything must
// be done, and what happens next, in the site's interface language, for a reader who is no
// developer. Why a trial failed is said in the words the *Publishing* page has for it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { updateMail } from '../src/update/timer-mail.js';

const ABOUT = { language: 'en', site: 'example.org', from: '1.4.2', version: '1.4.3', commands: { update: 'konzilo update', major: 'konzilo update --major 2', start: 'konzilo start', log: 'journalctl -u konzilo-auto-update' } };
const mail = (kind, given = {}) => updateMail(kind, { ...ABOUT, ...given });

test('says that an update was made, from which release to which, that nothing need be done, and where its news is', () => {
  assert.deepEqual(mail('kept'), {
    language: 'en',
    subject: 'example.org now runs Konzilo 1.4.3',
    text: `The server has updated example.org from Konzilo 1.4.2 to Konzilo 1.4.3. It tried the new version beside the site first, and the site answers as it did before.

You do not need to do anything.

What is new: https://github.com/konzilo/konzilo/releases/tag/v1.4.3

This mail comes from the server that runs example.org, and goes to every Admin of the site.
`,
  });
  const swedish = mail('kept', { language: 'sv' });
  assert.equal(swedish.language, 'sv');
  assert.equal(swedish.subject, 'example.org kör nu Konzilo 1.4.3');
  assert.match(swedish.text, /^Servern har uppdaterat example\.org från Konzilo 1\.4\.2 till Konzilo 1\.4\.3\..*\n\nDu behöver inte göra något\.\n/);
});

const REFUSED = { post: { file: 'news/12.md', title: 'Our new office', address: '/news/our-new-office/' }, refusals: [{ block: { path: '2', name: 'image' }, line: 9, name: 'refusal.image-alt', values: {}, reason: 'English of the build', message: 'post 12, line 9: English of the build' }] };

test('says of a trial that failed why, in the *Publishing* page\'s words, and that the site was never touched', () => {
  const { subject, text } = mail('failed', { worse: [REFUSED], said: 'news/12.md, which the live site shows, is refused: English of the build' });
  assert.equal(subject, 'example.org: Konzilo 1.4.3 was not installed');
  assert.match(text, /The site itself was never touched, and runs as before with Konzilo 1\.4\.2\./);
  assert.match(text, /\n\nWhy:\n- ‘Our new office’ could not be published: block 2 \(image\): \S.*\n\n/);
  assert.doesNotMatch(text, /English of the build|line 9|news\/12\.md/);
  assert.match(text, /You do not need to do anything\. The server does not try Konzilo 1\.4\.3 again by itself, but waits for the next version, or for the site’s developer to change something in the site\./);
  assert.match(text, /\n\n {2}konzilo update\n\n/);
  const swedish = mail('failed', { language: 'sv', worse: [REFUSED] }).text;
  assert.match(swedish, /\n\nSkälet:\n- ”Our new office” kunde inte publiceras: block 2 \(/);
  assert.doesNotMatch(swedish, /English of the build/);
});

test('says each way a trial may be worse than the site, and no more than ten of them', () => {
  const worse = [
    { post: { file: 'pages/4.md', title: 'Prices', address: '/prices/' }, missing: true, refusals: [] },
    { post: { file: 'pages/5.md', title: 'Hours', address: '/hours/' }, missing: true, refusals: REFUSED.refusals },
    { post: { file: 'pages/6.md', title: null, address: '/people/' }, missing: true, refusals: [] },
    { post: { file: 'pages/7.md', title: null, address: null }, missing: true, refusals: [] },
    { addresses: ['/archive/', '/old/'] },
    { reason: { name: 'failure.took-too-long', values: {}, reason: 'x' } },
    { source: 'prices', message: 'Cannot find module \'left-pad\'\n    at resolve (node:internal:1:1)' },
    { rules: 'adapting config: unrecognized directive' },
    { data: 'forgejo', message: 'migration 306 failed' },
    { data: 'service', message: 'no such column: kept' },
  ];
  const lines = mail('failed', { worse }).text.split('\n').filter((line) => line.startsWith('- '));
  assert.deepEqual(lines.toSpliced(1, 1), [
    '- ‘Prices’ would no longer be on the site.',
    '- ‘/people/’ would no longer be on the site.',
    '- ‘pages/7.md’ would no longer be on the site.',
    '- These addresses would no longer lead anywhere: /archive/, /old/',
    '- the build took too long and was stopped, so visitors still see the last version',
    '- The data source ‘prices’ could not be loaded, in the server’s own words: Cannot find module \'left-pad\'',
    '- The web server did not take the new version’s rules for the site, in its own words: adapting config: unrecognized directive',
    '- The site’s content and accounts, which Forgejo keeps, could not be brought forward to the new version, in the server’s own words: migration 306 failed',
    '- The site’s settings and submissions could not be brought forward to the new version, in the server’s own words: no such column: kept',
  ]);
  assert.match(lines[1], /^- ‘Hours’ would no longer be on the site: block 2 \(image\): \S/);
  const swedish = mail('failed', { worse, language: 'sv' }).text;
  assert.equal(swedish.split('\n').filter((line) => line.startsWith('- ')).length, 10);
  assert.match(swedish, /\n- Datakällan ”prices” gick inte att läsa in, med serverns egna ord på engelska: Cannot find module 'left-pad'\n/);
  const many = mail('failed', { worse: Array.from({ length: 13 }, (_, at) => ({ post: { file: `news/${at}.md`, title: `Post ${at + 1}`, address: null }, missing: true, refusals: [] })) }).text;
  assert.match(many, /‘Post 10’.*\n- and 3 more\n\n/);
  assert.doesNotMatch(many, /Post 11/);
  const addresses = mail('failed', { worse: [{ addresses: Array.from({ length: 12 }, (_, at) => `/page-${at + 1}/`) }] }).text;
  assert.match(addresses, /\/page-10\/ and 2 more\n/);
});

test('names a file that is no post\'s as an Admin knows it, and says no more of its reasons than there is room for', () => {
  const refused = (file, more = {}) => ({ file, refusals: [{ file, reason: 'its own words', ...more }] });
  const dataset = { name: 'prices', label: 'Price list' };
  const worse = [
    refused('settings.json', { setting: 'search.publisher.kind' }),
    refused('menus/main.json', { entry: 2 }),
    refused('menus/sv-SE/main.json'),
    refused('redirects.json', { entry: 3 }),
    refused('services.json'),
    refused('datasets/prices.csv', { dataset, row: 'chair' }),
    refused('categories/news.json'),
  ];
  const linesOf = (language, given) => mail('failed', { language, worse: given }).text.split('\n').filter((line) => line.startsWith('- '));
  assert.deepEqual(linesOf('en', worse), [
    '- ‘Site settings’ could not be published: the setting search.publisher.kind: its own words',
    '- ‘Menus: main’ could not be published: entry 2: its own words',
    '- ‘Menus: sv-SE/main’ could not be published: its own words',
    '- ‘Redirects’ could not be published: entry 3: its own words',
    '- ‘Services’ could not be published: its own words',
    '- ‘Price list’ could not be published: the row chair: its own words',
    '- ‘categories/news.json’ could not be published: its own words',
  ]);
  assert.equal(linesOf('sv', worse)[3], '- ”Omdirigeringar” kunde inte publiceras: post 3: its own words');
  const rows = { file: 'datasets/prices.csv', refusals: Array.from({ length: 4000 }, (_, at) => ({ file: 'datasets/prices.csv', dataset, reason: `no price ${at + 1}` })) };
  assert.match(linesOf('en', [rows])[0], /^- ‘Price list’ could not be published: no price 1; .*; no price 10; and 3990 more$/);
});

// The newer version tries itself, and may find a thing the version in use, which writes the mail,
// has no words for.
test('says of a thing it has no words for that there is one, and where the server tells it', () => {
  assert.match(mail('failed', { worse: [{ page: '/prices/', weight: 3 }] }).text, /\n- Something else on the site would be worse, which the server’s log names\.\n/);
  assert.match(mail('failed', { language: 'sv', worse: [{ page: '/prices/', weight: 3 }] }).text, /\n- Något annat på webbplatsen skulle bli sämre, vilket serverns logg anger\.\n/);
});

test('gives the server\'s own words, as such, where a reason has none of its own, and never a stack trace', () => {
  const stack = 'web is unhealthy: listen EACCES\n    at Server.setupListenHandle (node:net:1855:21)\n    at node:internal/main/run_main_module:36:49';
  const { subject, text } = mail('broughtBack', { said: stack });
  assert.equal(subject, 'example.org is back on Konzilo 1.4.2');
  assert.match(text, /\n\nWhy, in the server’s own words:\n- web is unhealthy: listen EACCES\n\n/);
  assert.doesNotMatch(text, /setupListenHandle/);
  assert.match(mail('broughtBack', { said: stack, language: 'sv' }).text, /\n\nSkälet, med serverns egna ord på engelska:\n- web is unhealthy/);
  const long = mail('broughtBack', { said: 'x'.repeat(5000) }).text;
  assert.ok(long.length < 2000, 'a reason is cut where it is long');
  // A name of the core's the catalogues lack, as another release's, is said in the words it came in.
  assert.match(mail('failed', { worse: [{ reason: { name: 'failure.of-another-release', reason: 'its own words' } }] }).text, /\n- its own words\n/);
  assert.doesNotMatch(mail('failed', {}).text, /Why/);
});

test('says that a site may be down, what to do about it now, and that the server goes on trying', () => {
  const { subject, text } = mail('down', { said: 'web is unhealthy' });
  assert.equal(subject, 'example.org may be down: an update failed');
  assert.match(text, /could not put Konzilo 1\.4\.2 back either/);
  assert.match(text, /\n\n {2}journalctl -u konzilo-auto-update\n\n/);
  assert.doesNotMatch(text, /do not need to do anything/);
});

test('says in the mode tell that a release waits, and how to take it', () => {
  const { subject, text } = mail('waits');
  assert.equal(subject, 'New version for example.org: Konzilo 1.4.3');
  assert.match(text, /\n\n {2}konzilo update\n\n/);
  assert.match(text, /releases\/tag\/v1\.4\.3/);
});

test('says of a new major who takes it: the owner on the built-in design, else the site\'s developer', () => {
  const builtIn = mail('major', { version: '2.0.1', builtIn: true });
  assert.equal(builtIn.subject, 'example.org: Konzilo 2 is out, a new major version');
  assert.match(builtIn.text, /\n\n {2}konzilo update --major 2\n\n/);
  const own = mail('major', { version: '2.0.1', builtIn: false });
  assert.equal(own.subject, builtIn.subject);
  assert.match(own.text, /developer checks the site against Konzilo 2 first, and then names it in the site’s files/);
  assert.doesNotMatch(own.text, /konzilo update/);
  assert.equal(mail('major', { version: '0.45.0', from: '0.44.1' }).subject, 'example.org: Konzilo 0.45 is out, a new major version');
});

test('says of an update that cannot be made yet what stops it, in the site\'s language, and who can put it right', () => {
  const room = mail('stuck', { what: 'room', said: 'the trial needs 2.1 GB on the disk, which has 0.8 GB left' });
  assert.equal(room.subject, 'example.org: Konzilo 1.4.3 cannot be installed yet');
  assert.match(room.text, /too little room on the server.* Ask whoever runs the server to make room\.\n\nWhy, in the server’s own words:\n- the trial needs 2\.1 GB on the disk, which has 0\.8 GB left\n\n/);
  assert.match(room.text, /goes on trying by itself, and you get a mail once the new version is installed/);
  const said = ['room', 'packages', 'backup', 'release', 'files', null].map((what) => mail('stuck', { what, language: 'sv' }).text.split('\n\n')[1]);
  assert.equal(new Set(said).size, 6);
  assert.match(said[2], /säkerhetskopierar webbplatsen före varje uppdatering/);
  assert.equal(mail('stuck', { what: 'of-another-release' }).text.split('\n\n')[1], mail('stuck', {}).text.split('\n\n')[1]);
});

test('says of an update that was interrupted, and only a person can finish, the command that does', () => {
  const { subject, text } = mail('interrupted', { version: null, said: 'the backup would take the place of what was saved since' });
  assert.equal(subject, 'example.org: an update was interrupted');
  assert.match(text, /\n\n {2}konzilo start\n\n/);
});

test('writes every kind of mail in both languages, each placeholder filled', () => {
  for (const language of ['en', 'sv']) {
    for (const kind of ['kept', 'failed', 'broughtBack', 'down', 'waits', 'major', 'stuck', 'interrupted']) {
      const { subject, text } = mail(kind, { language, said: 'why' });
      assert.doesNotMatch(subject + text, /[{}]|undefined|null/, `${language} ${kind}`);
      assert.match(subject, /example\.org/);
      assert.ok(subject.length <= 78, `${language} ${kind}: a subject an inbox shows whole`);
    }
  }
});
