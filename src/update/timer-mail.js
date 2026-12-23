// The mails the update timer sends a site's Admins (ADR 0013), in the site's interface language (ADR
// 0066), for an owner who is no developer: each says what the reader has to do, if anything, first,
// then what happened and what happens next, in no word of the server's own, and gives a command only
// where one is needed, for whoever runs the server.
// Why a trial beside the site failed is said as the *Publishing* page says why a post or a build
// was refused (src/refusals.js); any other reason is the server's own words, in English, and said
// to be. No mail holds a stack trace: the server's log has it.

import { catalogueFor, text } from '../catalogues.js';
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

// What would be worse with the new version, a line each: `worse` as a TrialFailure has it, the
// entries of src/trial/verdict.js. What a program said is quoted, and said to be its own words.
function worseIn(language, worse) {
  const say = (name, values) => text(language, name, values);
  const lines = worse.map((one) => {
    if (one.post) {
      const title = one.post.title ?? one.post.address ?? one.post.file;
      const reasons = (one.refusals ?? []).map((refusal) => refusalIn(language, refusal)).join('; ');
      if (!one.missing) return say('updateMail.worsePost', { title, reasons });
      return reasons ? say('updateMail.worseMissingWhy', { title, reasons }) : say('updateMail.worseMissing', { title });
    }
    if (one.addresses) {
      const addresses = one.addresses.slice(0, REASONS).join(', ');
      const count = one.addresses.length - REASONS;
      return count > 0 ? say('updateMail.worseAddressesMore', { addresses, count }) : say('updateMail.worseAddresses', { addresses });
    }
    if (one.reason) return known(() => wordsIn(language, one.reason), one.reason.reason ?? '');
    if (one.source !== undefined) return say('updateMail.worseSource', { source: one.source, said: ownWords(one.message) ?? '' });
    if (one.rules !== undefined) return say('updateMail.worseRules', { said: ownWords(one.rules) ?? '' });
    return say(one.data === 'forgejo' ? 'updateMail.worseForgejo' : 'updateMail.worseService', { said: ownWords(one.message) ?? '' });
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
  const notAgain = [...why, say('updateMail.notAgain'), say('updateMail.sooner'), command('update')];
  // Each its subject, then its paragraphs, what the reader has to do first.
  const mails = {
    kept: () => [say('updateMail.keptSubject'), say('updateMail.nothingToDo'), say('updateMail.kept'), news],
    failed: () => [say('updateMail.failedSubject'), say('updateMail.asBefore'), say('updateMail.failed'), ...notAgain],
    broughtBack: () => [say('updateMail.broughtBackSubject'), say('updateMail.asBefore'), say('updateMail.broughtBack'), ...notAgain],
    down: () => [say('updateMail.downSubject'), say('updateMail.downDo'), command('log'), say('updateMail.down'), say('updateMail.downNext'), ...why],
    waits: () => [say('updateMail.waitsSubject'), say('updateMail.waitsDo'), command('update'), say('updateMail.waits'), news],
    major: () => [say('updateMail.majorSubject'), ...(builtIn ? [say('updateMail.majorBuiltInDo'), command('major'), say('updateMail.majorBuiltIn')] : [say('updateMail.majorDeveloperDo'), say('updateMail.majorDeveloper')]), news],
    stuck: () => [say('updateMail.stuckSubject'), say(STUCK[what] ?? 'updateMail.stuckOther'), say('updateMail.stuck'), ...why, say('updateMail.stuckNext')],
    interrupted: () => [say('updateMail.interruptedSubject'), say('updateMail.interruptedDo'), command('start'), say('updateMail.interrupted'), ...why],
  };
  const [subject, ...paragraphs] = mails[kind]();
  return { subject, text: `${[...paragraphs, say('updateMail.from')].join('\n\n')}\n`, language };
}
