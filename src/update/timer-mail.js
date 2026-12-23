// The mails the update timer sends a site's Admins (ADR 0013), in the site's interface language (ADR
// 0066), for an owner who is no developer: each says what happened, whether anything must be done,
// and what happens next, and names a command only where one is needed, for whoever runs the server.
// Why a trial beside the site failed is said as the *Publishing* page says why a post or a build
// was refused (src/refusals.js); any other reason is the server's own words, in English, and said
// to be. No mail holds a stack trace: the server's log has it.

import { catalogueFor, labelIn, text } from '../catalogues.js';
import { majorOf } from '../launcher/pick.js';
import { placeIn, reasonIn, wordsIn } from '../refusals.js';

// Where a release's news is read: its notes, which are its section of the changelog.
const NEWS = 'https://github.com/konzilo/konzilo/releases/tag/v';

// What stands in an update's way, and who can put it right, by the refusal's name.
const STUCK = {
  room: 'updateMail.stuckRoom',
  packages: 'updateMail.stuckPackages',
  backup: 'updateMail.stuckBackup',
  release: 'updateMail.stuckRelease',
  files: 'updateMail.stuckFiles',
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
const EDITORS = { 'settings.json': 'form.settings', 'services.json': 'form.services', 'redirects.json': 'redirects.page' };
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

// The mail of the kind `kind` in `language`, { subject, text, language }:
//   kept         the update was made
//   failed       the new version failed its trial, the site never touched
//   broughtBack  it was started, and the version before brought back
//   down         bringing that back failed too
//   waits        in the mode `tell`, a release waits
//   major        a newer major is out, which the timer never takes
//   stuck        the update cannot be made yet, for the reason `what`
//   interrupted  an update that was stopped cannot be finished without a person
//
// `site`: the public site's name. `from`: the release the site runs, or ran. `version`: the other.
// `worse`: what would be worse, as a TrialFailure has it, or `said`, the server's own words, where
// there is a reason. `builtIn`: whether the site runs the built-in templates and has no repository,
// so that its owner takes a major. `what`: the name of what refuses the update, as an UpdateRefusal
// has it (refusals.js), or null. `commands`: { update, major, start, log }, each whole, as whoever
// runs the server types it.
export function updateMail(kind, { language: given, site, from, version, worse = null, said = null, builtIn = false, what = null, commands }) {
  const language = catalogueFor(given);
  const values = { site, from, version, major: version ? majorOf(version) : null };
  const say = (name, more) => text(language, name, { ...values, ...more });
  const reasons = worse?.length > 0 ? worseIn(language, worse) : [];
  const own = reasons.length === 0 ? ownWords(said) : null;
  const why = reasons.length > 0 ? [`${say('updateMail.why')}\n${reasons.map((line) => `- ${line}`).join('\n')}`] : own ? [`${say('updateMail.whyServer')}\n- ${own}`] : [];
  const command = (name) => `  ${commands[name]}`;
  const news = say('updateMail.news', { link: `${NEWS}${version}` });
  const notAgain = [...why, say('updateMail.nothingToDoFailed'), say('updateMail.sooner'), command('update')];
  const mails = {
    kept: () => [say('updateMail.keptSubject'), say('updateMail.kept'), say('updateMail.nothingToDo'), news],
    failed: () => [say('updateMail.failedSubject'), say('updateMail.failed'), ...notAgain],
    broughtBack: () => [say('updateMail.broughtBackSubject'), say('updateMail.broughtBack'), ...notAgain],
    down: () => [say('updateMail.downSubject'), say('updateMail.down'), say('updateMail.downDo'), command('log'), say('updateMail.downNext'), ...why],
    waits: () => [say('updateMail.waitsSubject'), say('updateMail.waits'), say('updateMail.waitsDo'), command('update'), news],
    major: () => [say('updateMail.majorSubject'), say('updateMail.major'), ...(builtIn ? [say('updateMail.majorBuiltIn'), command('major')] : [say('updateMail.majorDeveloper')]), news],
    stuck: () => [say('updateMail.stuckSubject'), say('updateMail.stuck'), say(STUCK[what] ?? 'updateMail.stuckOther'), ...why, say('updateMail.stuckNext')],
    interrupted: () => [say('updateMail.interruptedSubject'), say('updateMail.interrupted'), ...why, say('updateMail.interruptedDo'), command('start')],
  };
  const [subject, ...paragraphs] = mails[kind]();
  return { subject, text: `${[...paragraphs, say('updateMail.from')].join('\n\n')}\n`, language };
}
