// The mails the update timer sends a site's Admins (ADR 0013), in the site's interface language (ADR
// 0066), for an owner who is no developer: each says what the reader has to do, if anything, first,
// then what happened and what happens next, in no word of the server's own; what whoever runs the
// server needs, the server's own words and a command, stands last, under a line of its own.
// Why a trial beside the site failed is said as the *Publishing* page says why a post or a build
// was refused (src/refusals.js); any other reason is the server's own words, in English, and said
// to be. No mail holds a stack trace: the server's log has it.

import { catalogueFor, labelIn, text } from '../catalogues.js';
import { majorOf } from '../launcher/pick.js';
import { placeIn, reasonIn, wordsIn } from '../refusals.js';

// Where a release's news is read: its notes, which are its section of the changelog.
const NEWS = 'https://github.com/konzilo/konzilo/releases/tag/v';

// Where the guide of the release `version` gives the line that installs a site.
const guideOf = (version) => `https://github.com/konzilo/konzilo/blob/v${version}/compose/README.md#installing-a-site-by-one-line`;

// What stands in an update's way, and who can put it right, by the refusal's name.
const STUCK = {
  room: 'updateMail.stuckRoom',
  memory: 'updateMail.stuckMemory',
  packages: 'updateMail.stuckPackages',
  backup: 'updateMail.stuckBackup',
  release: 'updateMail.stuckRelease',
  files: 'updateMail.stuckFiles',
  trial: 'updateMail.stuckTrial',
};

// How many reasons a mail gives, and how long one of the server's own may be.
const REASONS = 10;
const LONGEST = 400;

// A reason in `language` by its name, else, where these catalogues lack it, as one of another
// release's, in the words it came in.
function known(shown, words) {
  try {
    return shown();
  } catch {
    return words;
  }
}

// A refusal of a post in `language`, as its publish status shows it: where in the post, and why.
// The line of its source file says nothing to an editor.
function refusalIn(language, refusal) {
  const reason = known(() => reasonIn(language, refusal), refusal.reason ?? refusal.message ?? '');
  const place = placeIn(language, { ...refusal, line: undefined });
  return place ? `${place}: ${reason}` : reason;
}

// The server's own words `said`, their first paragraph, on one line, with no stack trace, cut where
// they are long; or null where there are none.
function ownWords(said) {
  const [first = ''] = String(said ?? '').split(/\n\s*\n/);
  const words = first.split('\n').filter((line) => !/^\s+at /.test(line)).map((line) => line.trim()).filter(Boolean).join(' ');
  if (words === '') return null;
  return words.length > LONGEST ? `${words.slice(0, LONGEST).trimEnd()} …` : words;
}

// The files that are no post's, by the names the editor has for them.
const EDITORS = { 'settings.json': 'form.settings', 'services.json': 'form.services', 'redirects.json': 'redirects.page', 'design/design.json': 'design.page' };
function fileIn(language, { file, refusals }) {
  if (Object.hasOwn(EDITORS, file)) return text(language, EDITORS[file]);
  const menu = /^menus\/(.+)\.json$/.exec(file);
  if (menu) return text(language, 'about.part', { group: text(language, 'form.menus'), part: menu[1] });
  const dataset = refusals.find((one) => one.dataset)?.dataset;
  return dataset ? labelIn(dataset.label, language) : file;
}

// The first few of a refused post's or file's refusals, and how many more it has.
function refusalsIn(language, refusals = []) {
  const count = refusals.length - REASONS;
  return [...refusals.slice(0, REASONS).map((refusal) => refusalIn(language, refusal)), ...(count > 0 ? [text(language, 'updateMail.worseMore', { count })] : [])].join('; ');
}

// What would be worse with the new version, a line each: `worse` as a TrialFailure has it, the
// entries of src/trial/verdict.js, which are the new version's, so that one may be of a kind this has
// no words for. What a program said is quoted, and said to be its own words.
function worseIn(language, worse) {
  const say = (name, values) => text(language, name, values);
  const lines = worse.map((one) => {
    if (one.post) {
      const title = one.post.title ?? one.post.address ?? one.post.file;
      const reasons = refusalsIn(language, one.refusals);
      if (!one.missing) return say('updateMail.worsePost', { title, reasons });
      return reasons ? say('updateMail.worseMissingWhy', { title, reasons }) : say('updateMail.worseMissing', { title });
    }
    if (one.file !== undefined) return say('updateMail.worsePost', { title: fileIn(language, one), reasons: refusalsIn(language, one.refusals) });
    if (one.addresses) {
      const addresses = one.addresses.slice(0, REASONS).join(', ');
      const count = one.addresses.length - REASONS;
      return count > 0 ? say('updateMail.worseAddressesMore', { addresses, count }) : say('updateMail.worseAddresses', { addresses });
    }
    if (one.reason) return known(() => wordsIn(language, one.reason), one.reason.reason ?? '');
    if (one.source !== undefined) return say('updateMail.worseSource', { source: one.source, said: ownWords(one.message) ?? '' });
    if (one.rules !== undefined) return say('updateMail.worseRules', { said: ownWords(one.rules) ?? '' });
    if (one.data === 'forgejo') return say('updateMail.worseForgejo', { said: ownWords(one.message) ?? '' });
    if (one.data === 'service') return say('updateMail.worseService', { said: ownWords(one.message) ?? '' });
    return say('updateMail.worseOther');
  }).filter(Boolean);
  return lines.length <= REASONS ? lines : [...lines.slice(0, REASONS), say('updateMail.worseMore', { count: lines.length - REASONS })];
}

// Whether an entry of `worse` is one the site's editors know, from the *Publishing* page or the site
// itself; of any other the server's own words, or its log, say what it is, which is for whoever runs it.
const isEditors = ({ post, file, addresses, reason }) => Boolean(post || file !== undefined || addresses || reason);

// Whether an entry of `worse` is one an editor puts right, a post or another file of the content's
// that is refused, each refusal saying what to do; not an address or a post the new version has lost.
const isMended = ({ refusals }) => refusals?.length > 0;

// Each kind of mail: `subject`, the name of its subject's text; `own`, the part for its reader, which
// begins with what the reader has to do, if anything; and `servers`, the part for whoever runs the
// server. Each is made with `say`, which gives a text of the catalogue's by its name, `how`, a sentence
// and the command it is about, `own`, the server's own words, `listed`, some of what a trial found
// worse, under the head of the name given, and `about`, what updateMail() was given.
//
//   kept         an update was made
//   failed       the new version failed its trial, the site never touched
//   broughtBack  it was started, and the version before brought back
//   down         bringing that back failed too, and is tried again
//   left         it has failed too often, and is tried no more
//   runsAgain    a site that may have been down is up again
//   restoring    a person's restore or import was left unfinished
//   waits        in the mode `tell`, a release waits
//   major        a newer major is out, which the timer never takes
//   stuck        the update cannot be made yet, for the reason `what`
//   interrupted  an update that was stopped cannot be finished without a person
//   silent       the release address has not answered for a week
//   units        the timer's units are older than the release in use wants
const MAILS = {
  kept: ({ say, news }) => ({ subject: 'updateMail.keptSubject', own: [say('updateMail.nothingToDo'), say('updateMail.kept'), news] }),
  failed: ({ say, how, own, listed, about: { worse, builtIn } }) => {
    const servers = listed(worse.filter((one) => !isEditors(one)));
    const mends = worse.some(isMended);
    const rest = worse.filter((one) => isEditors(one) && !isMended(one));
    const editors = mends ? [...listed(worse.filter(isMended), 'updateMail.whyMend'), ...listed(rest, 'updateMail.whyRest')] : listed(rest);
    const mended = rest.length > 0 && !builtIn ? 'updateMail.mendedDeveloper' : rest.length > 0 || servers.length > 0 ? 'updateMail.mendedServer' : 'updateMail.mended';
    const untried = worse.length === 0;
    return {
      subject: 'updateMail.failedSubject',
      own: [
        say(mends ? 'updateMail.failedMend' : untried || servers.length > 0 ? 'updateMail.failedServer' : builtIn ? 'updateMail.asBefore' : 'updateMail.failedDeveloper'),
        say(untried ? 'updateMail.failedUntried' : 'updateMail.failed'),
        ...editors,
        ...(editors.length === 0 ? [say('updateMail.whyLast')] : []),
        say(mends ? mended : builtIn ? 'updateMail.notAgain' : 'updateMail.notAgainDeveloper'),
      ],
      servers: [...(untried ? own : servers), ...(servers.length > 0 ? [how('updateMail.logDo', 'log')] : []), how('updateMail.againDo', 'update')],
    };
  },
  broughtBack: ({ say, how, own, about: { builtIn } }) => ({ subject: 'updateMail.broughtBackSubject', own: [say('updateMail.asBefore'), say('updateMail.broughtBack'), say(builtIn ? 'updateMail.notAgain' : 'updateMail.notAgainDeveloper')], servers: [...own, how('updateMail.againDo', 'update')] }),
  down: ({ say, how, own, about: { files } }) => ({ subject: 'updateMail.downSubject', own: [say('updateMail.downDo'), say(files ? 'updateMail.downFiles' : 'updateMail.down'), say('updateMail.downNext')], servers: [...own, how('updateMail.logDo', 'log'), how('updateMail.startDo', 'start')] }),
  left: ({ say, how, own }) => ({ subject: 'updateMail.leftSubject', own: [say('updateMail.downDo'), say('updateMail.left'), say('updateMail.leftNext')], servers: [...own, how('updateMail.logDo', 'log'), how('updateMail.startDo', 'start')] }),
  runsAgain: ({ say }) => ({ subject: 'updateMail.runsAgainSubject', own: [say('updateMail.nothingToDo'), say('updateMail.runsAgain')] }),
  restoring: ({ say, how }) => ({ subject: 'updateMail.restoringSubject', own: [say('updateMail.downDo'), say('updateMail.restoring'), say('updateMail.leftNext')], servers: [how('updateMail.restoringDo', 'start')] }),
  waits: ({ say, how, news }) => ({ subject: 'updateMail.waitsSubject', own: [say('updateMail.waitsDo'), say('updateMail.waits'), news], servers: [how('updateMail.updateDo', 'update')] }),
  major: ({ say, how, news, about: { builtIn } }) => (builtIn
    ? { subject: 'updateMail.majorSubject', own: [say('updateMail.majorBuiltInDo'), say('updateMail.majorBuiltIn'), news], servers: [how('updateMail.majorDo', 'major')] }
    : { subject: 'updateMail.majorSubject', own: [say('updateMail.majorDeveloperDo'), say('updateMail.majorDeveloper'), news], servers: [how('updateMail.majorNamedDo', 'update')] }),
  stuck: ({ say, own, about: { what } }) => ({ subject: 'updateMail.stuckSubject', own: [say(STUCK[what] ?? 'updateMail.stuckOther'), say('updateMail.stuck'), say('updateMail.stuckNext')], servers: own }),
  interrupted: ({ say, how, own }) => ({ subject: 'updateMail.interruptedSubject', own: [say('updateMail.interruptedDo'), say('updateMail.interrupted')], servers: [...own, how('updateMail.finishDo', 'start')] }),
  silent: ({ say, own }) => ({ subject: 'updateMail.silentSubject', own: [say('updateMail.silentDo'), say('updateMail.silent')], servers: own }),
  units: ({ say, about: { version } }) => ({ subject: 'updateMail.unitsSubject', own: [say('updateMail.unitsDo'), say('updateMail.units')], servers: [say('updateMail.unitsHow'), `  ${guideOf(version)}`] }),
};
export const KINDS = Object.freeze(Object.keys(MAILS));

// The mail of the kind `kind`, one of KINDS, { subject, text, language }, in the site's interface
// language `language`, of the site `site`, which runs or ran the release `from`, and the release
// `version`, or none known, null. `files`: whether the update was of the site's files alone.
// `builtIn`: whether nobody develops the site, which runs the built-in templates and follows no
// repository. `what`: the name of the refusal that stands in the way (refusals.js). `worse`: what
// failed a trial, as a TrialFailure has it. `said`: the server's own words of what stopped it.
// `commands`: { update, major, start, log }, each whole, as whoever runs the server types it.
export function updateMail(kind, { language: given, site, from, version, files = false, builtIn = false, what = null, worse = [], said = '', commands }) {
  const language = catalogueFor(given);
  const major = version ? majorOf(version) : '';
  const say = (name, values = {}) => text(language, name, { site, from, version: version ?? '', major, ...values });
  const listOf = (head, lines) => (lines.length > 0 ? [`${say(head)}\n${lines.map((line) => `- ${line}`).join('\n')}`] : []);
  const { subject, own, servers = [] } = MAILS[kind]({
    say,
    how: (name, command) => `${say(name)}\n\n  ${commands[command]}`,
    own: listOf('updateMail.whyServer', [ownWords(said)].filter(Boolean)),
    listed: (some, head = 'updateMail.why') => listOf(head, worseIn(language, some)),
    news: say('updateMail.news', { link: `${NEWS}${version}` }),
    about: { version, files, builtIn, what, worse },
  });
  return { subject: say(subject), text: `${[...own, ...(servers.length > 0 ? [say('updateMail.forServer'), ...servers] : []), say('updateMail.from')].join('\n\n')}\n`, language };
}
