// The mails the update timer sends a site's Admins (ADR 0013): what the reader has to do, if
// anything, first, then what happened and what happens next, in the site's interface language, for a reader who is no
// developer. Why a trial failed is said in the words the *Publishing* page has for it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KINDS, updateMail } from '../src/update/timer-mail.js';

const ABOUT = { language: 'en', site: 'example.org', from: '1.4.2', version: '1.4.3', commands: { update: 'konzilo update', major: 'konzilo update --major 2', start: 'konzilo start', log: 'journalctl -u konzilo-auto-update' } };
const mail = (kind, given = {}) => updateMail(kind, { ...ABOUT, ...given });
// A mail's part for its reader, and the one after it for whoever runs the server, null where it has
// none.
const SERVER = '\n\nFor whoever runs the server:\n\n';
const partsOf = (kind, given) => {
  const [own, servers = null, ...more] = mail(kind, given).text.replace(/\n\nThis mail comes from the server that runs example\.org\..*\n$/, '').split(SERVER);
  assert.equal(more.length, 0);
  return { own, servers };
};

test('says that nothing need be done, that an update was made, from which release to which, and where its news is', () => {
  assert.deepEqual(mail('kept'), {
    language: 'en',
    subject: 'example.org now runs Konzilo 1.4.3',
    text: `You do not need to do anything.

The server has updated example.org from Konzilo 1.4.2 to Konzilo 1.4.3, and the site has started with the new version as it should.

What is new: https://github.com/konzilo/konzilo/releases/tag/v1.4.3

This mail comes from the server that runs example.org. It goes to every Admin of the site.
`,
  });
  const swedish = mail('kept', { language: 'sv' });
  assert.equal(swedish.language, 'sv');
  assert.equal(swedish.subject, 'example.org kör nu Konzilo 1.4.3');
  assert.match(swedish.text, /^Du behöver inte göra något\.\n\nServern har uppdaterat example\.org från Konzilo 1\.4\.2 till Konzilo 1\.4\.3, och webbplatsen har startat/);
});

const REFUSED = { post: { file: 'news/12.md', title: 'Our new office', address: '/news/our-new-office/' }, refusals: [{ block: { path: '2', name: 'image' }, line: 9, name: 'refusal.image-alt', values: {}, reason: 'English of the build', message: 'post 12, line 9: English of the build' }] };

test('asks first, of a trial that failed for what an editor can put right, that it is done, says why in the *Publishing* page\'s words, and gives the command that then installs it', () => {
  const { subject } = mail('failed', { worse: [REFUSED], said: 'news/12.md, which the live site shows, is refused: English of the build' });
  assert.equal(subject, 'example.org: Konzilo 1.4.3 was not installed');
  const { own, servers } = partsOf('failed', { worse: [REFUSED], said: 'news/12.md, which the live site shows, is refused: English of the build' });
  assert.match(own, /^Put right what you can in the editor: it is listed below\. Until then example\.org runs as before, with Konzilo 1\.4\.2, but without what the new version puts right\.\n\n/);
  assert.doesNotMatch(own, /do not need to do anything/);
  assert.match(own, /The site itself was never touched\./);
  assert.match(own, /\n\nYou can put this right in the editor:\n- ‘Our new office’ could not be published: block 2 \(image\): \S.*\n\n/);
  assert.match(own, /\n\nOnce that is done, ask whoever runs the server to install Konzilo 1\.4\.3: the command stands last in this mail\. The server does not try this version again by itself, but waits for the next one\.$/);
  assert.doesNotMatch(own, /English of the build|line 9|news\/12\.md/);
  assert.equal(servers, 'This command tries Konzilo 1.4.3 again, once what stopped it has been put right:\n\n  konzilo update');
  const swedish = mail('failed', { language: 'sv', worse: [REFUSED] }).text;
  assert.match(swedish, /^Rätta det som du kan rätta i redigeraren: det står i listan nedan\./);
  assert.match(swedish, /\n\nDet här kan du rätta i redigeraren:\n- ”Our new office” kunde inte publiceras: block 2 \(/);
  assert.doesNotMatch(swedish, /English of the build/);
});

test('tells what an editor can put right from what only the site\'s developer or the next version can, each in a list of its own, and whom to show the rest', () => {
  const worse = [{ addresses: ['/feed/'] }, REFUSED, { post: { file: 'pages/5.md', title: 'Hours', address: '/hours/' }, missing: true, refusals: [] }];
  const lists = /\n\nYou can put this right in the editor:\n- ‘Our new office’ could not be published: .*\n\nThis stopped the new version too, and is not put right in the editor:\n- These addresses would no longer lead anywhere: \/feed\/\n- ‘Hours’ would no longer be on the site\.\n\n/;
  const developer = partsOf('failed', { worse, builtIn: false }).own;
  assert.match(developer, lists);
  assert.match(developer, /\n\nShow this mail to the site’s developer too, for what is not put right in the editor\. Once all of it is done, ask whoever runs the server to install Konzilo 1\.4\.3: [^\n]*until the site’s files have changed or the next version is out\.$/);
  const none = partsOf('failed', { worse, builtIn: true }).own;
  assert.match(none, lists);
  assert.match(none, /\n\nOnce your part is done, show this mail to whoever runs the server\. Something that is not put right in the editor stopped the new version too, and may be put right only by the next one\./);
  assert.doesNotMatch(none, /developer/);
  // The same where the rest is only in the server's own words, which stand last.
  assert.match(partsOf('failed', { worse: [REFUSED, { rules: 'adapting config: unrecognized directive' }] }).own, /\n\nOnce your part is done, show this mail to whoever runs the server\. Something that is not put right in the editor/);
  const swedish = mail('failed', { language: 'sv', worse, builtIn: false }).text;
  assert.match(swedish, /\n\nDet här kan du rätta i redigeraren:\n- ”Our new office”.*\n\nDet här stoppade också den nya versionen och rättas inte i redigeraren:\n- De här adresserna [^]*\n\nVisa det här mejlet också för webbplatsens utvecklare/);
});

test('sends one of a trial that failed for what no editor can put right to the site\'s developer, where it has one, and asks nothing of its owner where it has none', () => {
  const worse = [{ addresses: ['/archive/'] }];
  const none = partsOf('failed', { worse, builtIn: true }).own;
  assert.match(none, /^You do not need to do anything\. example\.org runs as before, with Konzilo 1\.4\.2, but without what the new version puts right\.\n\n/);
  assert.match(none, /It waits for the next version\.$/);
  const developer = partsOf('failed', { worse, builtIn: false }).own;
  assert.match(developer, /^Show this mail to the site’s developer, who can see what is to be changed\./);
  assert.match(developer, /or for the site’s developer to change something in the site’s files\.$/);
});

test('leaves what only the server\'s own words say to whoever runs the server, below, and does not say that the copy came out worse where the trial never got that far', () => {
  const rules = { rules: 'adapting config: unrecognized directive' };
  const { own, servers } = partsOf('failed', { worse: [rules], builtIn: true });
  assert.doesNotMatch(own, /unrecognized directive/);
  assert.match(own, /^Show this mail to whoever runs the server, who can see what stopped the new version\./);
  assert.match(own, /\n\nWhy stands last in this mail, for whoever runs the server\.\n\n/);
  assert.match(servers, /^Why:\n- The server could not show the site .*: adapting config: unrecognized directive\n\nThis command shows the server’s log, which says more:\n\n {2}journalctl -u konzilo-auto-update\n\nThis command tries/);
  // With a post an editor can mend beside it.
  const both = partsOf('failed', { worse: [REFUSED, rules] });
  assert.match(both.own, /^Put right what you can in the editor[^]*Our new office/);
  assert.match(both.servers, /unrecognized directive/);
  const killed = partsOf('failed', { worse: [], said: 'the trial build ended with 137, as where the memory it may take is not enough' });
  assert.match(killed.own, /^Show this mail to whoever runs the server/);
  assert.match(killed.own, /did not get far enough to see whether the site works with it/);
  assert.doesNotMatch(killed.own, /came out worse|137/);
  assert.match(killed.servers, /^Why, in the server’s own words:\n- the trial build ended with 137/);
});

test('says each way a trial may be worse than the site, and no more than ten of them, an editor\'s apart from the server\'s', () => {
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
  // What an editor puts right first, and the server's own last.
  assert.match(lines[0], /^- ‘Hours’ would no longer be on the site: block 2 \(image\): \S/);
  assert.deepEqual(lines.slice(1), [
    '- ‘Prices’ would no longer be on the site.',
    '- ‘/people/’ would no longer be on the site.',
    '- ‘pages/7.md’ would no longer be on the site.',
    '- These addresses would no longer lead anywhere: /archive/, /old/',
    '- the build took too long and was stopped, so visitors still see the last version',
    '- The data source ‘prices’ could not be loaded, in the server’s own words: Cannot find module \'left-pad\'',
    '- The server could not show the site with the settings that the new version made, in the server’s own words: adapting config: unrecognized directive',
    '- The site’s content and accounts could not be brought forward to the new version, in the server’s own words: migration 306 failed',
    '- The site’s settings and submissions could not be brought forward to the new version, in the server’s own words: no such column: kept',
  ]);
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
    refused('design/design.json'),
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
    '- ‘Design’ could not be published: its own words',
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
  // For whoever runs the server, with the command that shows the log.
  const { own, servers } = partsOf('failed', { builtIn: true, worse: [{ page: '/prices/', weight: 3 }] });
  assert.match(own, /^Show this mail to whoever runs the server/);
  assert.match(servers, /^Why:\n- Something else [^]*:\n\n {2}journalctl -u konzilo-auto-update\n\nThis command tries/);
  assert.match(mail('failed', { language: 'sv', worse: [{ page: '/prices/', weight: 3 }] }).text, /\n- Något annat på webbplatsen skulle bli sämre, vilket serverns logg anger\.\n/);
});

test('gives the server\'s own words, as such, to whoever runs the server, and never a stack trace', () => {
  const stack = 'web is unhealthy: listen EACCES\n    at Server.setupListenHandle (node:net:1855:21)\n    at node:internal/main/run_main_module:36:49';
  const { subject } = mail('broughtBack', { said: stack });
  assert.equal(subject, 'example.org: the update to Konzilo 1.4.3 was undone');
  const { own, servers } = partsOf('broughtBack', { said: stack });
  assert.match(own, /^You do not need to do anything\. example\.org runs as before, with Konzilo 1\.4\.2, but without what the new version puts right\.\n\n/);
  assert.doesNotMatch(own, /EACCES/);
  assert.match(servers, /^Why, in the server’s own words:\n- web is unhealthy: listen EACCES\n\n/);
  assert.doesNotMatch(servers, /setupListenHandle/);
  assert.match(mail('broughtBack', { said: stack, language: 'sv' }).text, /\n\nTill den som driver servern:\n\nSkälet, med serverns egna ord på engelska:\n- web is unhealthy/);
  const long = mail('broughtBack', { said: 'x'.repeat(5000) }).text;
  assert.ok(long.length < 2000, 'a reason is cut where it is long');
  // A name of the core's the catalogues lack, as another release's, is said in the words it came in.
  assert.match(mail('failed', { worse: [{ reason: { name: 'failure.of-another-release', reason: 'its own words' } }] }).text, /\n- its own words\n/);
});

test('says first that a site may be down and who is to see to it now, and gives them the log and the command that brings it back', () => {
  const { subject } = mail('down', { said: 'web is unhealthy' });
  assert.equal(subject, 'example.org may be down: an update failed');
  const { own, servers } = partsOf('down', { said: 'web is unhealthy' });
  assert.match(own, /^The site may be down\. Ask whoever runs the server to see to it now: what they need stands last in this mail\.\n\n/);
  assert.match(own, /could not go back to Konzilo 1\.4\.2 either/);
  assert.match(own, /The server tries again by itself, a few times at the most\. You get a mail once the site runs again\.$/);
  assert.match(servers, /^Why, in the server’s own words:\n- web is unhealthy\n\n.*:\n\n {2}journalctl -u konzilo-auto-update\n\n.*:\n\n {2}konzilo start$/);
  // Where the update was of the site's files alone, no version is named that it already ran.
  const files = partsOf('down', { files: true, version: '1.4.2' }).own;
  assert.match(files, /a change to the site’s files that had been interrupted/);
  assert.doesNotMatch(files, /new version|1\.4\.2/);
});

test('says that the server has stopped trying to bring a site back, and that the site runs again once it does', () => {
  const left = mail('left', { said: 'no space left on device' });
  assert.equal(left.subject, 'example.org may be down, and the server has stopped trying');
  assert.match(left.text, /^The site may be down\. Ask whoever runs the server to see to it now/);
  assert.match(left.text, /It has stopped trying, so that it does not take down what may still answer\./);
  assert.match(left.text, /\n\n {2}konzilo start\n\n/);
  const again = mail('runsAgain', { version: '1.4.2' });
  assert.equal(again.subject, 'example.org runs again');
  assert.match(again.text, /^You do not need to do anything\.\n\nexample\.org, which may have been down, runs again, with Konzilo 1\.4\.2\.\n/);
  const restoring = mail('restoring');
  assert.equal(restoring.subject, 'example.org may be down: bringing it back was not finished');
  assert.match(restoring.text, /that was never finished\. Until it is, the server neither starts the site nor installs new versions\./);
  assert.match(restoring.text, /\n\n {2}konzilo start\n\n/);
});

test('says in the mode tell that a release waits, and how to take it', () => {
  const { subject, text } = mail('waits');
  assert.equal(subject, 'example.org: Konzilo 1.4.3 is ready to install');
  assert.match(text, /^When it suits you, ask whoever runs the server to install Konzilo 1\.4\.3: the command stands last in this mail\.\n\n/);
  assert.match(text, /releases\/tag\/v1\.4\.3/);
  assert.equal(partsOf('waits').servers, 'This command installs Konzilo 1.4.3:\n\n  konzilo update');
});

test('says of a new major who takes it: the owner where nobody develops the site, else its developer, and the command that then takes it', () => {
  const builtIn = mail('major', { version: '2.0.1', builtIn: true });
  assert.equal(builtIn.subject, 'example.org: Konzilo 2 is out, a new major version');
  assert.match(builtIn.text, /^When it suits you, ask whoever runs the server to install Konzilo 2: the command stands last in this mail\.\n\n/);
  assert.equal(partsOf('major', { version: '2.0.1', builtIn: true }).servers, 'This command installs Konzilo 2:\n\n  konzilo update --major 2');
  const own = mail('major', { version: '2.0.1', builtIn: false });
  assert.equal(own.subject, builtIn.subject);
  assert.match(own.text, /^Tell the site’s developer that Konzilo 2 is out\.\n\n/);
  assert.match(own.text, /developer first checks that the site works with it, and then names it in the site’s files/);
  assert.doesNotMatch(own.text, /design of its own|--major/, 'which a site with a repository may not have');
  assert.equal(partsOf('major', { version: '2.0.1', builtIn: false }).servers, 'This command installs Konzilo 2, once the site’s files name it:\n\n  konzilo update');
  assert.equal(mail('major', { version: '0.45.0', from: '0.44.1' }).subject, 'example.org: Konzilo 0.45 is out, a new major version');
});

test('says of an update that cannot be made yet what stops it, in the site\'s language, and who can put it right', () => {
  const said = 'the trial needs 2.1 GB on the disk, which has 0.8 GB left';
  assert.equal(mail('stuck', { what: 'room', said }).subject, 'example.org: Konzilo 1.4.3 cannot be installed yet');
  const room = partsOf('stuck', { what: 'room', said });
  assert.match(room.own, /^Ask whoever runs the server to make room on its disk\. .*\n\n.*cannot install it yet.*\n\nThe server goes on trying by itself, and you get a mail once the new version is installed\.$/);
  assert.equal(room.servers, `Why, in the server’s own words:\n- ${said}`);
  const firsts = ['room', 'memory', 'packages', 'backup', 'release', 'files', 'trial', null].map((what) => mail('stuck', { what, language: 'sv' }).text.split('\n\n')[0]);
  assert.equal(new Set(firsts).size, 8);
  assert.match(firsts[3], /säkerhetskopierar webbplatsen före varje uppdatering/);
  assert.match(mail('stuck', { what: 'trial' }).text, /^Ask whoever runs the server to see why the new version cannot be tried there\./);
  assert.equal(mail('stuck', { what: 'of-another-release' }).text.split('\n\n')[0], mail('stuck', {}).text.split('\n\n')[0]);
});

test('says of an update that was interrupted, and only a person can finish, the command that does', () => {
  const { subject, text } = mail('interrupted', { version: null, said: 'the backup would take the place of what was saved since' });
  assert.equal(subject, 'example.org: an update was interrupted');
  assert.match(text, /^Ask whoever runs the server to finish an update that was interrupted: what they need stands last in this mail\.\n\n/);
  assert.match(text, /It removes nothing that has been saved, unless it is told to:\n\n {2}konzilo start\n\n/);
});

test('says that the server has had no answer about new versions for a week, and what that keeps from the site', () => {
  const { subject, text } = mail('silent', { version: null, said: 'the release address https://example.org/releases did not answer: it answered 403' });
  assert.equal(subject, 'example.org: the server cannot see whether there is a new version');
  assert.match(text, /^Ask whoever runs the server to see why it gets no answer when it asks for new versions of Konzilo\.\n\nIt has had none for a week\./);
  assert.match(text, /\n- the release address https:\/\/example\.org\/releases did not answer: it answered 403\n/);
});

test('says that the line that installed the site is to be run again, and where the guide of the release in use has it', () => {
  const { subject, text } = mail('units');
  assert.equal(subject, 'example.org: the server’s setup needs to be renewed');
  assert.match(text, /^When it suits you, ask whoever runs the server to run the line that installed the site once more/);
  assert.match(text, /\n\n {2}https:\/\/github\.com\/konzilo\/konzilo\/blob\/v1\.4\.3\/compose\/README\.md#installing-a-site-by-one-line\n\n/);
});

test('writes every kind of mail in both languages, each placeholder filled', () => {
  for (const language of ['en', 'sv']) {
    for (const kind of KINDS) {
      const { subject, text } = mail(kind, { language, said: 'why' });
      assert.doesNotMatch(subject + text, /[{}]|undefined|null/, `${language} ${kind}`);
      assert.match(subject, /example\.org/);
      assert.ok(subject.length <= 78, `${language} ${kind}: a subject an inbox shows whole`);
assert.match(text, /^(You do not need to do anything|The site may be down\. Ask |Ask |Tell |Show |When it suits you|Du behöver inte göra något|Webbplatsen kan ligga nere\. Be |Be |Berätta |Visa |När det passar dig)/, `${language} ${kind}: what to do comes first`);
      assert.doesNotMatch(subject + text, /Forgejo|trial|container|repository|commit/i, `${language} ${kind}: no word of the server's own`);
    }
  }
});
