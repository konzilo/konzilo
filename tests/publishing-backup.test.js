// The *Publishing* page's part of the backup (ADR 0099), drawn on a React of a few lines from what
// the service answers an Admin: that the site has no destination, and which backup failed, when and
// why, in the interface's language, a reason in the catalogue's words alone and what restic said
// left to the backup's log.

import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { publishingPage } from '../src/cms/publishing/view.js';
import { aReact, find, textOf } from './lib/react.js';

const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
afterEach(() => {
  Object.assign(globalThis, waits);
  delete globalThis.fetch;
  delete globalThis.__SVELTIA_CMS_REACT__;
  useInterfaceLanguage('en');
});

// The page as it draws what the service answers, `backup`, in `language`.
async function drawn(backup, language = 'en') {
  useInterfaceLanguage(language);
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ posts: [], others: { refusals: [], warnings: [] }, backup }) });
  Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
  return draw(publishingPage({ site: 'https://www.example.com', collectionOf: (folder) => folder, credential: () => 'token anna' }));
}

const partOf = (tree) => find(tree, (element) => element.type === 'section' && element.props['data-backup'] !== undefined)[0];
const linesOf = (part) => find(part, (element) => element.type === 'li').map(textOf);
const FAILED = (reason, message) => ({ none: false, failing: [{ setting: 'KONZILO_BACKUP_1', destination: 'sftp:b@example.org:/a', at: '2026-12-17T03:00:30Z', reason, message }], refused: [] });

describe('the Publishing page\'s part of the backup', () => {
  test('says the site has no destination, in English and in Swedish', async () => {
    const english = partOf(await drawn({ none: true, failing: [], refused: [] }));
    assert.equal(textOf(find(english, (element) => element.type === 'h3')[0]), 'Backup');
    assert.deepEqual(linesOf(english), ['The site has no backup destination, so nothing of it is backed up. Whoever runs the server names one in the server’s settings.']);
    const swedish = partOf(await drawn({ none: true, failing: [], refused: [] }, 'sv'));
    assert.equal(textOf(find(swedish, (element) => element.type === 'h3')[0]), 'Säkerhetskopiering');
    assert.deepEqual(linesOf(swedish), ['Webbplatsen har inget mål för säkerhetskopior, så inget av den säkerhetskopieras. Den som driver servern anger ett i serverns inställningar.']);
  });

  test('says which backup failed, when, and why, in English and in Swedish', async () => {
    const [english] = linesOf(partOf(await drawn(FAILED('unreachable', 'dial tcp: i/o timeout'))));
    assert.match(english, /^The backup to sftp:b@example\.org:\/a failed on 17 December 2026 at \d\d:\d\d: it could not be reached$/, 'as the page says every other failure, with no full stop');
    const [swedish] = linesOf(partOf(await drawn(FAILED('unreachable', 'dial tcp: i/o timeout'), 'sv')));
    assert.match(swedish, /^Säkerhetskopieringen till sftp:b@example\.org:\/a misslyckades .*17 december 2026.*: den gick inte att nå$/);
  });

  test('leaves what restic said to the backup\'s log, in either language, with one colon in the sentence', async () => {
    for (const language of ['en', 'sv']) {
      const [line] = linesOf(partOf(await drawn(FAILED('restic', 'Fatal: unable to save snapshot: disk full'), language)));
      assert.doesNotMatch(line, /Fatal|disk full/, language);
      // The colons of the sentence itself, not the destination's nor the time's.
      const sentence = line.replace('sftp:b@example.org:/a', '').replace(/\d\d[.:]\d\d/, '');
      assert.equal(sentence.split(':').length - 1, 1, `${language}: ${line}`);
    }
  });

  test('says a reason of each kind in its own words, none of them the log\'s', async () => {
    for (const language of ['en', 'sv']) {
      const [other] = linesOf(partOf(await drawn(FAILED('broke', 'what the log says'), language)));
      for (const reason of ['key', 'unreachable', 'cut', 'held', 'lapsed', 'purge', 'rebuild', 'busy', 'building', 'no-release', 'broke']) {
        const [line] = linesOf(partOf(await drawn(FAILED(reason, 'what the log says'), language)));
        assert.doesNotMatch(line, /what the log says|\{reason\}|backup\.reason/, `${reason} ${language}`);
        if (reason !== 'broke') assert.notEqual(line, other, `${reason} ${language}: words of its own`);
      }
    }
  });
});
