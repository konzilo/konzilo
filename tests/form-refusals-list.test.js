// The editor's one list of the open form's refusals (ADR 0097): those of each body that stand on
// a block, as the live preview answered the draft with, a site's reasons among them, and where
// the preview gives no answer, the early check's alone; and at Save, the refusals of the bodies as
// they stand, waited for within a short limit. No browser: its timing and its answers are given.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { blockMark, refusalsList, SETTLES_WITHIN } from '../src/cms/form-refusals/list.js';
import { answersInto } from '../src/cms/preview/answers.js';

// A refusal as the early check gives one (format/body.js).
const refused = (path, line, more = {}) => ({ path, name: 'section', line, reason: { name: 'refusal.directive-value', values: { attribute: 'surface', value: 'loud' } }, ...more });
// A refusal as the live preview answers a draft with one (preview/runner.js).
const answered = (path, line, more = {}) => ({ field: null, block: { path, name: 'section' }, line, reason: 'A section holds a heading.', ...more });

const settled = () => new Promise((resolve) => {
  setTimeout(resolve, 0);
});
// A check that gives each body's refusals as `byBody` has them, and counts how often it ran.
const checking = (byBody) => {
  const check = async (body) => {
    check.ran.push(body);
    return byBody[body] ?? [];
  };
  check.ran = [];
  return check;
};
// Timers held, to be run by hand.
const clock = () => {
  const timers = [];
  return { later: (work, ms) => timers.push({ work, ms }), cancel: (id) => {
    if (id) timers[id - 1] = null;
  }, run: () => {
    for (const timer of timers.splice(0)) timer?.work();
  }, timers };
};

describe('the open form\'s list of refusals', () => {
  test('holds the early check\'s refusals of the body, each on its block, where no preview answers', async () => {
    const list = refusalsList();
    const told = [];
    list.watch(() => told.push(list.refusals().length));
    list.form({ bodies: [{ locale: null, body: 'A' }], check: checking({ A: [refused('3', 9, { attribute: 'surface', written: { line: 9, column: 12, length: 14 }, acts: [{ act: 'unset', path: '3', attribute: 'surface' }] }), refused('1', 2, { reason: 'A site\'s own words.', label: { en: 'Band', sv: 'Band' } })] }) });
    assert.deepEqual(list.refusals(), [], 'none until the check has answered');
    await settled();
    assert.deepEqual(list.refusals(), [
      { locale: null, field: null, block: { path: '1', name: 'section', label: { en: 'Band', sv: 'Band' } }, line: 2, reason: 'A site\'s own words.' },
      {
        locale: null,
        field: null,
        block: { path: '3', name: 'section' },
        line: 9,
        attribute: 'surface',
        written: { line: 9, column: 12, length: 14 },
        acts: [{ act: 'unset', path: '3', attribute: 'surface' }],
        name: 'refusal.directive-value',
        values: { attribute: 'surface', value: 'loud' },
        reason: 'the site cannot publish the setting ‘surface’ with the value ‘loud’; choose another',
      },
    ]);
    assert.deepEqual(told, [2], 'whoever watches is told once the list has changed');
    assert.deepEqual(list.of(null), list.refusals());
  });

  test('holds what the preview answered the draft with, a site\'s own reasons among them, and no refusal that stands on no block', async () => {
    const list = refusalsList();
    list.form({ bodies: [{ locale: null, body: 'A' }], check: checking({ A: [refused('3', 9)] }) });
    await settled();
    const preview = list.preview();
    assert.deepEqual(list.refusals().map((one) => one.block.path), ['3'], 'the early check\'s until the preview has answered');
    preview.answered({ locale: null, body: 'A', refusals: [answered('3', 9, { name: 'refusal.directive-value', values: { attribute: 'surface', value: 'loud' } }), answered('2', 4), { field: { name: 'title', label: 'Title' }, name: 'refusal.required', values: {}, reason: 'a title is needed' }] });
    assert.deepEqual(list.refusals(), [
      { locale: null, ...answered('2', 4) },
      { locale: null, ...answered('3', 9, { name: 'refusal.directive-value', values: { attribute: 'surface', value: 'loud' } }) },
    ]);
  });

  test('holds the blocks the page marks for the preview\'s answer, by the language of its body, and none where the preview answers none', async () => {
    const list = refusalsList();
    const told = [];
    list.watch(() => told.push(list.marked().length));
    list.form({ bodies: [{ locale: 'en-GB', body: 'English' }, { locale: 'sv-SE', body: 'Svenska' }], check: checking({ English: [refused('2.1', 4)], Svenska: [] }) });
    await settled();
    assert.deepEqual(list.marked(), [], 'the early check says nothing of the page');
    const preview = list.preview();
    preview.answered({ locale: 'en-GB', body: 'English', refusals: [answered('2.1', 4)], marked: [{ path: '2', count: 1, before: true }] });
    assert.deepEqual(list.marked(), [{ locale: 'en-GB', path: '2', count: 1, before: true }]);
    // The same refusals, on a page that marks another block: whoever watches is told.
    const before = told.length;
    preview.answered({ locale: 'en-GB', body: 'English', refusals: [answered('2.1', 4)], marked: [{ path: '1', count: 1, before: false }] });
    assert.equal(told.length, before + 1);
    assert.deepEqual(list.marked(), [{ locale: 'en-GB', path: '1', count: 1, before: false }]);
    preview.answered({ locale: 'en-GB', body: 'English', refusals: [answered('2.1', 4)] });
    assert.deepEqual(list.marked(), [], 'an answer that marks none');
    preview.answered({ locale: 'en-GB', body: 'English', refusals: [answered('2.1', 4)], marked: [{ path: '2', count: 1, before: true }] });
    preview.off();
    assert.deepEqual(list.marked(), []);
  });

  test('keeps the preview\'s last answer while a newer body waits for its own, and goes by the early check once the preview is off or gone', async () => {
    const list = refusalsList();
    const check = checking({ A: [refused('3', 9)], B: [] });
    list.form({ bodies: [{ locale: null, body: 'A' }], check });
    const preview = list.preview();
    preview.answered({ locale: null, body: 'A', refusals: [answered('2', 4), answered('3', 9)] });
    list.form({ bodies: [{ locale: null, body: 'B' }], check });
    await settled();
    assert.deepEqual(list.refusals().map((one) => one.block.path), ['2', '3'], 'a moment behind, as the page is');
    preview.answered({ locale: null, body: 'B', refusals: [answered('2', 4)] });
    assert.deepEqual(list.refusals().map((one) => one.block.path), ['2']);
    preview.off();
    assert.deepEqual(list.refusals(), [], 'the early check\'s alone');
    preview.answered({ locale: null, body: 'B', refusals: [answered('2', 4)] });
    assert.deepEqual(list.refusals().map((one) => one.block.path), ['2'], 'a preview that answers again');
    preview.close();
    assert.deepEqual(list.refusals(), []);
    assert.deepEqual(check.ran, ['A', 'B'], 'a body is checked once');
  });

  test('holds the bodies of every language the form holds, each language\'s refusals from whichever answers for it', async () => {
    const list = refusalsList();
    const check = checking({ English: [refused('1', 1)], Svenska: [refused('4', 7), refused('2', 3)] });
    list.form({ bodies: [{ locale: 'en-GB', body: 'English' }, { locale: 'sv-SE', body: 'Svenska' }], check });
    await settled();
    // The pane shows one language's page.
    list.preview().answered({ locale: 'en-GB', body: 'English', refusals: [answered('1', 1), answered('5', 8)] });
    assert.deepEqual(list.refusals().map((one) => [one.locale, one.block.path]), [['en-GB', '1'], ['en-GB', '5'], ['sv-SE', '2'], ['sv-SE', '4']]);
    assert.deepEqual(list.of('sv-SE').map((one) => one.block.path), ['2', '4']);
    list.form(null);
    assert.deepEqual(list.refusals(), [], 'no form is open');
  });

  test('tells whoever watches only when the list has changed, until they stop', async () => {
    const list = refusalsList();
    let told = 0;
    const stop = list.watch(() => {
      told += 1;
    });
    const check = checking({ A: [refused('3', 9)] });
    list.form({ bodies: [{ locale: null, body: 'A' }], check });
    await settled();
    list.form({ bodies: [{ locale: null, body: 'A' }], check });
    await settled();
    assert.equal(told, 1);
    stop();
    list.form(null);
    assert.equal(told, 1);
  });

  describe('at Save', () => {
    test('gives the preview\'s answer to the body as it stands, hurried and waited for', async () => {
      const list = refusalsList();
      let hurried = 0;
      const preview = list.preview({ hurry: () => {
        hurried += 1;
      } });
      preview.answered({ locale: null, body: 'A', refusals: [answered('2', 4)] });
      const check = checking({ B: [refused('3', 9)] });
      let given = null;
      void list.settled([{ locale: null, body: 'B' }], check).then((answer) => {
        given = answer;
      });
      await settled();
      assert.equal(given, null, 'the answer to an older draft is none to this one');
      assert.equal(hurried, 1);
      preview.answered({ locale: null, body: 'B', refusals: [answered('2', 4), answered('1', 2)] });
      await settled();
      assert.deepEqual(given, [{ locale: null, body: 'B', refusals: [{ locale: null, ...answered('1', 2) }, { locale: null, ...answered('2', 4) }] }]);
      assert.deepEqual(check.ran, [], 'the early check is not asked where the preview answered');
      // An answer already given to that body is taken at once.
      assert.deepEqual((await list.settled([{ locale: null, body: 'B' }], check))[0].refusals.length, 2);
      assert.equal(hurried, 1);
    });

    test('goes by the early check alone where no answer comes within the limit, where the preview goes off, and where none is open', async () => {
      const time = clock();
      const list = refusalsList({ limit: 3000, later: time.later, cancel: time.cancel });
      const check = checking({ B: [refused('3', 9)] });
      const early = [{ locale: null, body: 'B', refusals: [{ locale: null, field: null, block: { path: '3', name: 'section' }, line: 9, name: 'refusal.directive-value', values: { attribute: 'surface', value: 'loud' }, reason: 'the site cannot publish the setting ‘surface’ with the value ‘loud’; choose another' }] }];
      assert.deepEqual(await list.settled([{ locale: null, body: 'B' }], check), early, 'no preview');

      const preview = list.preview();
      let given = null;
      void list.settled([{ locale: null, body: 'B' }], check).then((answer) => {
        given = answer;
      });
      await settled();
      assert.equal(given, null, 'a preview that has answered nothing yet may still');
      assert.deepEqual(time.timers.map((timer) => timer?.ms), [3000]);
      time.run();
      await settled();
      assert.deepEqual(given, early, 'the limit has passed');

      given = null;
      void list.settled([{ locale: null, body: 'B' }], check).then((answer) => {
        given = answer;
      });
      await settled();
      preview.off();
      await settled();
      assert.deepEqual(given, early, 'the preview is off');
    });

    test('waits for no preview that shows another language, and lets through what the early check could not check', async () => {
      const list = refusalsList();
      list.preview().answered({ locale: 'en-GB', body: 'English', refusals: [] });
      const failing = async () => {
        throw new Error('no reader');
      };
      const warn = console.warn;
      console.warn = () => {};
      try {
        assert.deepEqual(await list.settled([{ locale: 'sv-SE', body: 'Svenska' }], async () => null), [{ locale: 'sv-SE', body: 'Svenska', refusals: [] }]);
        assert.deepEqual(await list.settled([{ locale: 'sv-SE', body: 'Svenska' }], failing), [{ locale: 'sv-SE', body: 'Svenska', refusals: [] }]);
      } finally {
        console.warn = warn;
      }
    });
  });

  test('says whether what it holds is the answer to a body as it stands, and tells whoever watches when it comes to be', async () => {
    const list = refusalsList();
    const told = [];
    list.watch(() => told.push(list.answeredFor('B')));
    const check = checking({ A: [refused('1', 1)], B: [refused('1', 1)] });
    list.form({ bodies: [{ locale: null, body: 'A' }], check });
    assert.equal(list.answeredFor('A'), false, 'not before the early check has run');
    await settled();
    assert.equal(list.answeredFor('A'), true);
    assert.equal(list.answeredFor('B'), false, 'a body the form does not hold');
    list.form({ bodies: [{ locale: null, body: 'B' }], check });
    assert.equal(list.answeredFor('B'), false, 'the refusals it holds are still those of the body before');
    await settled();
    assert.equal(list.answeredFor('B'), true);
    assert.equal(told.at(-1), true, 'told, though the refusals are the same as before');
    // A preview that answers goes before the early check.
    const preview = list.preview();
    preview.answered({ locale: null, body: 'A', refusals: [] });
    assert.equal(list.answeredFor('B'), false, 'the preview has answered the body before');
    preview.answered({ locale: null, body: 'B', refusals: [] });
    assert.equal(list.answeredFor('B'), true);
    preview.off();
    assert.equal(list.answeredFor('B'), true, 'the early check\'s answer again');
  });

  test('says so for each language\'s body by itself, where two languages hold the same text', async () => {
    const list = refusalsList();
    let told = 0;
    list.watch(() => {
      told += 1;
    });
    const check = checking({});
    const only = (tag) => (locale) => locale === tag;
    list.form({ bodies: [{ locale: 'sv', body: 'A' }, { locale: 'en', body: 'A' }], check });
    await settled();
    assert.deepEqual([list.answeredFor('A', only('sv')), list.answeredFor('A', only('en'))], [true, true]);
    // The preview answers for English, and then for English's new body: Swedish goes by the early check still.
    const preview = list.preview();
    preview.answered({ locale: 'en', body: 'A', refusals: [] });
    list.form({ bodies: [{ locale: 'sv', body: 'A' }, { locale: 'en', body: 'B' }], check });
    await settled();
    assert.deepEqual([list.answeredFor('B', only('en')), list.answeredFor('B', only('sv')), list.answeredFor('B')], [false, false, false]);
    preview.answered({ locale: 'en', body: 'B', refusals: [] });
    assert.deepEqual([list.answeredFor('B', only('en')), list.answeredFor('B', only('sv'))], [true, false]);
    // Swedish comes to hold the same text, and is told when its own answer is in.
    list.form({ bodies: [{ locale: 'sv', body: 'B' }, { locale: 'en', body: 'B' }], check });
    assert.equal(list.answeredFor('B', only('sv')), false, 'the answer to English\'s is none to Swedish\'s');
    const before = told;
    await settled();
    assert.equal(list.answeredFor('B', only('sv')), true);
    assert.equal(told, before + 1, 'told, though another language\'s body of the same text was answered before');
  });

  test('asked anew, has the form read again and each preview send its newest draft with no pause', () => {
    const list = refusalsList();
    const done = [];
    const stop = list.asked(() => done.push('read'));
    list.preview({ hurry: () => done.push('hurried') });
    list.again();
    assert.deepEqual(done, ['read', 'hurried']);
    stop();
    list.again();
    assert.deepEqual(done, ['read', 'hurried', 'hurried']);
  });
});

test('the mark of the block a refusal stands on, its path as the page and the fields count it, from 0', () => {
  assert.equal(blockMark('2.1'), '1.0');
  assert.equal(blockMark('12'), '11');
  assert.equal(blockMark('footnote a'), null, 'a footnote\'s text is no block of the page\'s');
  assert.equal(blockMark(undefined), null);
});

test('a live preview\'s answers go into the list, each by its draft\'s language and body, until the pane is gone', async () => {
  const list = refusalsList();
  let follower = null;
  const done = [];
  const client = {
    follow(given) {
      follower = given;
      return () => done.push('stopped');
    },
    hurry: (span) => done.push(`hurried for ${span}`),
  };
  const gone = answersInto(list, client);
  list.form({ bodies: [{ locale: 'sv-SE', body: 'Svenska' }, { locale: 'en-GB', body: 'English' }], check: async () => [] });
  follower({ draft: { path: 'pages/sv-SE/a1b2c3d4e5f6.md', fields: { title: 'Hem', body: 'Svenska' }, images: [] }, refusals: [answered('2', 4)], marked: [{ path: '2', count: 1, before: false }], onPage: [] });
  assert.deepEqual(list.refusals().map((one) => [one.locale, one.block.path]), [['sv-SE', '2']]);
  assert.deepEqual(list.marked(), [{ locale: 'sv-SE', path: '2', count: 1, before: false }], 'with the blocks the page marks');
  // A site in one language keeps its files in no language's folder.
  list.form({ bodies: [{ locale: null, body: 'One' }], check: async () => [] });
  follower({ draft: { path: 'pages/a1b2c3d4e5f6.md', fields: { body: 'One' }, images: [] }, refusals: [answered('1', 1)], marked: [], onPage: [] });
  assert.deepEqual(list.refusals().map((one) => [one.locale, one.block.path]), [[null, '1']]);
  list.again();
  assert.deepEqual(done, [`hurried for ${SETTLES_WITHIN}`]);
  follower(null);
  assert.deepEqual(list.refusals(), [], 'off');
  follower({ draft: { path: 'pages/a1b2c3d4e5f6.md', fields: { body: 'One' }, images: [] }, refusals: [answered('1', 1)], marked: [], onPage: [] });
  gone();
  assert.deepEqual(list.refusals(), []);
  assert.deepEqual(done.at(-1), 'stopped');
});
