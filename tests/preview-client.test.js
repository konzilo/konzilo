// What the preview's pane says to the service, and what it makes of the answers. No browser
// and no React: its timing is given, and so are its answers.

import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import { atMoment, previewClient } from '../src/cms/preview/client.js';
import { draftOf } from '../src/cms/preview/draft.js';
import { WAITS_LONG } from '../src/cms/preview/paths.js';

const ORIGIN = 'http://localhost:7004';

const json = (status, value) => ({ status, ok: status < 400, json: async () => value });

describe('the pane\'s client', () => {
  let calls;
  let answers;
  let states;
  let timers;
  let credential;

  const client = () => previewClient({
    origin: ORIGIN,
    credential: () => credential,
    changed: (state) => states.push(state),
    send: async (url, init) => {
      calls.push({ url, init });
      if (url.includes('/where')) {
        const told = answers.where.shift() ?? json(200, { status: 200, redirect: null, loop: false });
        if (told instanceof Error) throw told;
        return told;
      }
      const next = answers[url.endsWith('session') ? 'session' : 'draft'].shift();
      if (next instanceof Error) throw next;
      return next;
    },
    // The moment after which the pane says the wait is long is the timed tests' own.
    later: (work, ms) => {
      timers.push(ms === WAITS_LONG ? null : work);
      return timers.length;
    },
    cancel: (id) => {
      if (id) timers[id - 1] = null;
    },
  });
  const run = async () => {
    const waiting = timers.filter(Boolean);
    timers = [];
    for (const work of waiting) await work();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  };
  const draft = (title) => async () => ({ path: 'pages/a.md', fields: { title } });
  const drafts = () => calls.filter(({ url }) => url.endsWith('draft')).map(({ init }) => JSON.parse(init.body).fields.title);

  beforeEach(() => {
    calls = [];
    states = [];
    timers = [];
    credential = 'token abc';
    answers = { session: [json(200, {}), json(200, {})], draft: [json(200, { address: '/a/', refusals: [] }), json(200, { address: '/a/', refusals: [] }), json(200, { address: '/a/', refusals: [] })], where: [] };
  });

  test('starts by saying so', () => {
    assert.equal(client().state().phase, 'opening');
  });

  test('opens a session with the editor\'s credential, and sends a draft with its cookie', async () => {
    const one = client();
    one.update(draft('A'));
    await run();
    assert.equal(calls[0].url, `${ORIGIN}/_konzilo/preview/session`);
    assert.equal(calls[0].init.headers.authorization, 'token abc');
    assert.equal(calls[0].init.credentials, 'include');
    assert.equal(calls[1].url, `${ORIGIN}/_konzilo/preview/draft`);
    assert.equal(calls[1].init.credentials, 'include');
    assert.equal(calls[1].init.headers.authorization, undefined, 'a draft carries no token');
    assert.deepEqual(states.at(-1), { phase: 'shown', address: '/a/', refusals: [], marked: [], leads: null, stopped: null, moment: null, due: null, latest: null, longWait: false, drawn: false });
  });

  // The pane shows the moment the post being edited goes out, and asks at it where a link leads
  // (ADR 0032).
  test('keeps the moment the gate shows the draft at, and asks where an address leads at it', async () => {
    answers.draft = [json(200, { address: '/a/', refusals: [], moment: '2099-01-01T00:00:00Z' })];
    const one = client();
    one.update(draft('A'));
    await run();
    assert.equal(states.at(-1).moment, '2099-01-01T00:00:00Z');
    const where = calls.find(({ url }) => url.includes('/where'));
    assert.equal(new URL(where.url).searchParams.get('moment'), '2099-01-01T00:00:00Z');
    assert.equal(new URL(where.url).searchParams.get('to'), '/a/');
  });

  // A refused draft's last good page stays at its own moment, while the post, as its form has it,
  // goes out at another, where a tab says why it is refused.
  test('keeps the moment the post goes out at beside its page\'s, the same but where the gate says otherwise', async () => {
    const page = { address: '/a/', refusals: [], moment: '2099-01-01T00:00:00Z' };
    answers.draft = [json(200, page), json(200, { ...page, due: '2099-06-01T00:00:00Z' }), json(200, { ...page, due: null })];
    const one = client();
    for (const [title, due] of [['A', page.moment], ['B', '2099-06-01T00:00:00Z'], ['C', null]]) {
      one.update(draft(title));
      await run();
      assert.deepEqual([states.at(-1).moment, states.at(-1).due], [page.moment, due]);
    }
  });

  // The page in the frame is told of the last draft answered, and draws itself again where it is of
  // an earlier one (ADR 0032).
  test('keeps which files the preview showed as it answered the last draft whose page the frame has', async () => {
    const page = { address: '/a/', refusals: [], moment: null };
    const of = (turn) => ({ version: `v${turn}`, turn });
    answers.draft = [json(200, { ...page, of: of(1) }), json(200, { ...page, of: of(2) }), json(200, { ...page, address: null, of: of(3) }), json(200, { ...page, address: '/moved/', of: of(4) }), json(200, { ...page, of: of(5) }), json(200, page)];
    answers.where = [json(200, { status: 200, redirect: null, loop: false }), json(200, { status: null, redirect: { status: 301, to: '/b/' }, loop: false })];
    const one = client();
    for (const [title, latest, what] of [
      ['A', of(1)],
      ['B', of(2)],
      ['C', of(2), 'a draft with no page leaves the frame the page it has'],
      ['D', of(2), 'and so does one whose address leads elsewhere'],
      ['E', of(5)],
      ['F', of(5), 'an answer that does not say'],
    ]) {
      one.update(draft(title));
      await run();
      assert.deepEqual(states.at(-1).latest, latest, what ?? title);
    }
  });

  test('names a moment in the address of a page shown at it, and none for now', () => {
    assert.equal(atMoment('/a/', null), '/a/');
    assert.equal(atMoment('/a/', '2099-01-01T00:00:00Z'), '/a/?konzilo-moment=2099-01-01T00%3A00%3A00Z');
    assert.equal(atMoment('/a/?page=2#top', '2099-01-01T00:00:00Z'), '/a/?page=2&konzilo-moment=2099-01-01T00%3A00%3A00Z#top');
  });

  // A first page that takes a while the pane says so of in longer words: at once where the dev
  // server is starting, and else once it has waited a moment (ADR 0032).
  describe('while the first page is waited for', () => {
    const LONG = WAITS_LONG;
    let clocks;
    const timed = () => previewClient({
      origin: ORIGIN,
      credential: () => credential,
      changed: (state) => states.push(state),
      send: async (url) => {
        calls.push({ url });
        if (url.includes('/where')) return json(200, { status: 200, redirect: null, loop: false });
        return answers[url.endsWith('session') ? 'session' : 'draft'].shift();
      },
      later: (work, ms) => {
        clocks.push({ work, ms });
        return clocks.length;
      },
      cancel: (id) => {
        if (id) clocks[id - 1] = null;
      },
    });
    // Each timer that is due by `ms`, in the order set.
    const pass = async (ms) => {
      for (const due of clocks.filter((one) => one !== null && one.ms <= ms)) {
        clocks[clocks.indexOf(due)] = null;
        await due.work();
      }
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    };

    beforeEach(() => {
      clocks = [];
    });

    test('says nothing more within a moment', async () => {
      const one = timed();
      one.update(draft('A'));
      await pass(500);
      one.drawn();
      await pass(LONG);
      assert.equal(states.some(({ longWait }) => longWait), false);
      assert.equal(states.at(-1).phase, 'shown');
      assert.equal(states.at(-1).drawn, true);
    });

    test('says the wait is long at once where the session says the dev server is starting', async () => {
      answers.session = [json(200, { lasts: 3_600_000, starting: true })];
      answers.draft = [json(200, { address: '/a/', refusals: [] })];
      const one = timed();
      one.update(draft('A'));
      await pass(500);
      assert.equal(states.at(-1).phase, 'shown');
      assert.equal(states.at(-1).longWait, true, 'before a moment has passed');
      one.drawn();
      assert.equal(states.at(-1).longWait, false, 'the page is drawn');
      assert.equal(states.at(-1).drawn, true);
    });

    test('says the wait is long once a moment passes with the page not drawn, where the dev server already answers', async () => {
      answers.session = [json(200, { lasts: 3_600_000, starting: false })];
      answers.draft = [json(200, { address: '/a/', refusals: [] })];
      const one = timed();
      one.update(draft('A'));
      await pass(500);
      assert.equal(states.at(-1).phase, 'shown');
      assert.equal(states.at(-1).longWait, false, 'the page answered, and is being drawn');
      await pass(LONG);
      assert.equal(states.at(-1).longWait, true);
      one.drawn();
      assert.equal(states.at(-1).longWait, false, 'the page is drawn');
    });

    test('says the wait is long while the draft is not answered yet', async () => {
      let release;
      answers.draft = [new Promise((resolve) => {
        release = () => resolve(json(200, { address: '/a/', refusals: [] }));
      })];
      const one = timed();
      one.update(draft('A'));
      const sent = pass(500);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      await pass(LONG);
      assert.equal(states.at(-1).phase, 'opening');
      assert.equal(states.at(-1).longWait, true);
      release();
      await sent;
      assert.equal(states.at(-1).phase, 'shown');
      assert.equal(states.at(-1).longWait, true, 'until the page is drawn');
    });

    test('says no more of waiting once the preview is off', async () => {
      answers.session = [json(403, {})];
      const warned = console.warn;
      console.warn = () => {};
      try {
        const one = timed();
        one.update(draft('A'));
        await pass(500);
        await pass(LONG);
        assert.equal(states.at(-1).phase, 'off');
        assert.equal(states.at(-1).longWait, false);
      } finally {
        console.warn = warned;
      }
    });
  });

  test('waits for a pause, and sends only the newest', async () => {
    const one = client();
    one.update(draft('A'));
    one.update(draft('B'));
    one.update(draft('C'));
    assert.equal(calls.length, 0);
    await run();
    assert.deepEqual(drafts(), ['C']);
  });

  test('never sends two at once, and sends what came while one was out', async () => {
    let release;
    const one = previewClient({
      origin: ORIGIN,
      credential: () => credential,
      changed: (state) => states.push(state),
      later: (work, ms) => {
        if (ms !== WAITS_LONG) timers.push(work);
        return timers.length;
      },
      cancel: () => {},
      send: async (url, init) => {
        calls.push({ url, init });
        if (url.endsWith('session')) return json(200, {});
        if (url.includes('/where')) return json(200, { status: 200, redirect: null, loop: false });
        await new Promise((resolve) => {
          release = resolve;
        });
        return json(200, { address: '/a/', refusals: [] });
      },
    });
    one.update(draft('A'));
    const first = timers.shift();
    first();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    one.update(draft('B'));
    const second = timers.shift();
    second();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    assert.deepEqual(drafts(), ['A']);
    release();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    assert.deepEqual(drafts(), ['A', 'B']);
    release();
  });

  test('keeps the last address through a refusal that has none', async () => {
    const one = client();
    one.update(draft('A'));
    await run();
    answers.draft = [json(200, { address: null, refusals: [{ field: 'title', reason: 'a title' }] })];
    one.update(draft(''));
    await run();
    assert.deepEqual(states.at(-1), { phase: 'shown', address: '/a/', refusals: [{ field: 'title', reason: 'a title' }], marked: [], leads: null, stopped: null, moment: null, due: null, latest: null, longWait: false, drawn: false });
  });

  // A draft refused for blocks of its body alone is drawn with those blocks marked (ADR 0032).
  test('keeps the blocks the page marks, as the preview answers them, and none where it names none', async () => {
    const refusal = { field: null, block: { path: '2', name: 'section' }, reason: 'a setting' };
    answers.draft = [json(200, { address: '/a/', refusals: [refusal], marked: [{ path: '2', count: 1, before: true }] }), json(200, { address: '/a/', refusals: [refusal] }), json(200, { address: '/a/', refusals: [], marked: 'none' })];
    const one = client();
    one.update(draft('A'));
    await run();
    assert.deepEqual(states.at(-1).marked, [{ path: '2', count: 1, before: true }]);
    one.update(draft('B'));
    await run();
    assert.deepEqual(states.at(-1).marked, []);
    one.update(draft('C'));
    await run();
    assert.deepEqual(states.at(-1).marked, []);
  });

  // The preview remembers how a block last looked only while its form has been open.
  test('says of its drafts that the form has just been opened, until the preview has taken one', async () => {
    answers.draft = [json(500, {}), json(200, { address: '/a/', refusals: [] }), json(200, { address: '/a/', refusals: [] })];
    const sent = () => calls.filter(({ url }) => url.endsWith('draft')).map(({ init }) => JSON.parse(init.body).opened);
    const one = client();
    one.update(draft('A'));
    await run();
    one.update(draft('B'));
    await run();
    one.update(draft('C'));
    await run();
    assert.deepEqual(sent(), [true, true, undefined]);
  });

  test('opens a new session when one has ended, and sends the draft again', async () => {
    answers.draft = [json(401, {}), json(200, { address: '/a/', refusals: [] })];
    const one = client();
    one.update(draft('A'));
    await run();
    assert.deepEqual(drafts(), ['A', 'A']);
    assert.equal(calls.filter(({ url }) => url.endsWith('session')).length, 2);
    assert.equal(states.at(-1).phase, 'shown');
  });

  for (const [name, set] of [
    ['a session refused', () => { answers.session = [json(403, {})]; }],
    ['nobody signed in', () => { credential = null; }],
    ['a service that does not answer', () => { answers.session = [new Error('down')]; }],
    ['a draft that breaks', () => { answers.draft = [json(500, {})]; }],
    ['an answer it cannot read', () => { answers.draft = [json(200, 'not an answer')]; }],
  ]) {
    test(`says the preview is off at ${name}, and goes on trying`, async () => {
      set();
      const warned = console.warn;
      console.warn = () => {};
      try {
        const one = client();
        one.update(draft('A'));
        await run();
        assert.equal(states.at(-1).phase, 'off');
        credential = 'token abc';
        answers.session = [json(200, {})];
        answers.draft = [json(200, { address: '/a/', refusals: [] })];
        one.update(draft('B'));
        await run();
        assert.equal(states.at(-1).phase, 'shown');
      } finally {
        console.warn = warned;
      }
    });
  }

  // What follows the client beside its pane, as the open form's list of refusals does, is told
  // of each answer with the draft it answers, since the pane's state does not say which that was.
  test('tells whoever follows it of each draft answered, with its refusals, and that it is off, until they stop', async () => {
    const refusal = { field: null, block: { path: '2', name: 'section' }, line: 3, reason: 'A section holds a heading.' };
    answers.draft = [json(200, { address: '/a/', refusals: [refusal] }), json(500, {}), json(200, { address: '/a/', refusals: [] })];
    const one = client();
    const told = [];
    const stop = one.follow((answer) => told.push(answer === null ? null : [answer.draft.fields.title, answer.refusals]));
    one.update(draft('A'));
    await run();
    assert.deepEqual(told, [['A', [refusal]]]);
    const warned = console.warn;
    console.warn = () => {};
    try {
      one.update(draft('B'));
      await run();
    } finally {
      console.warn = warned;
    }
    assert.equal(told.at(-1), null, 'off');
    stop();
    one.update(draft('C'));
    await run();
    assert.equal(told.length, 2);
  });

  test('tells whoever follows it of the blocks the page marks for the draft answered, none where the answer names none', async () => {
    const refusal = { field: null, block: { path: '2.1', name: 'heading' }, line: 3, reason: 'A section holds one heading.' };
    answers.draft = [json(200, { address: '/a/', refusals: [refusal], marked: [{ path: '2', count: 1, before: true }] }), json(200, { address: '/a/', refusals: [refusal] })];
    const one = client();
    const told = [];
    one.follow(({ marked }) => told.push(marked));
    one.update(draft('A'));
    await run();
    one.update(draft('B'));
    await run();
    assert.deepEqual(told, [[{ path: '2', count: 1, before: true }], []]);
  });

  // The page that stands for a draft is drawn with its marks, and the pane tells it those it
  // should have with each answer (template.js).
  test('tells whoever follows it of the blocks the page that stands for the draft marks: the draft\'s own, or those of its last good page where it is not drawn', async () => {
    const refusal = { field: null, block: { path: '2.1', name: 'heading' }, line: 3, reason: 'A section holds one heading.' };
    const marked = [{ path: '2', count: 1, before: true }];
    answers.draft = [json(200, { address: '/a/', refusals: [refusal], marked }), json(200, { address: '/a/', refusals: [refusal], onPage: marked }), json(200, { address: '/a/', refusals: [] })];
    const one = client();
    const told = [];
    one.follow(({ marked: drawn, onPage }) => told.push([drawn, onPage]));
    for (const title of ['A', 'B', 'C']) {
      one.update(draft(title));
      await run();
    }
    assert.deepEqual(told, [[marked, marked], [[], marked], [[], []]]);
  });

  // A page still being read when an answer comes hears nothing of it, so a page that says it is
  // there is told its marks again: those of the last answer, but for while a draft waits for its
  // answer, when the page may be drawn from that draft already, with marks the pane does not know
  // yet, which the answer then tells it.
  test('gives the marks to tell a page that says it is there: those the last answer named, as the page is told them, and none before an answer or while a draft waits for one', async () => {
    const refusal = { field: null, block: { path: '2.1', name: 'heading' }, line: 3, reason: 'A section holds one heading.' };
    const marked = [{ path: '2', count: 1, before: true }];
    let release;
    answers.draft = [json(200, { address: '/a/', refusals: [refusal], marked }), new Promise((resolve) => {
      release = () => resolve(json(200, { address: '/a/', refusals: [refusal, refusal], onPage: [{ path: '2.1', count: 2, before: false }] }));
    })];
    const one = client();
    const told = [one.marksForPage()];
    one.update(draft('A'));
    await run();
    told.push(one.marksForPage());
    one.update(draft('B'));
    told.push(one.marksForPage());
    const sent = run();
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    told.push(one.marksForPage());
    release();
    await sent;
    told.push(one.marksForPage());
    assert.deepEqual(told, [null, [['1', 1, true]], [['1', 1, true]], null, [['1.0', 2, false]]]);
  });

  // A Save waits for the answer to the draft as it stands, which the pause would hold back.
  test('hurried, sends what waits at once, and for a while whatever comes, with no pause', async () => {
    const pauses = [];
    const one = previewClient({
      origin: ORIGIN,
      credential: () => credential,
      changed: (state) => states.push(state),
      send: async (url, init) => {
        calls.push({ url, init });
        if (url.includes('/where')) return json(200, { status: 200, redirect: null, loop: false });
        return url.endsWith('session') ? json(200, {}) : json(200, { address: '/a/', refusals: [] });
      },
      pause: 500,
      later: (work, ms) => {
        if (ms !== WAITS_LONG) pauses.push({ work, ms });
        return pauses.length;
      },
      cancel: (id) => {
        if (id) pauses[id - 1] = null;
      },
    });
    const soon = () => new Promise((resolve) => {
      setImmediate(resolve);
    });
    one.update(draft('A'));
    assert.deepEqual(pauses.map((timer) => timer?.ms), [500]);
    one.hurry(3000);
    await soon();
    await soon();
    assert.deepEqual(drafts(), ['A'], 'what waited is sent at once');
    one.update(draft('B'));
    assert.equal(pauses.at(-1).ms, 0, 'and what comes within the while has no pause');
    pauses.at(-1).work();
    await soon();
    await soon();
    assert.deepEqual(drafts(), ['A', 'B']);
    // The while has passed.
    pauses.find((timer) => timer?.ms === 3000).work();
    one.update(draft('C'));
    assert.equal(pauses.at(-1).ms, 500);
    one.close();
  });

  test('says nothing once closed', async () => {
    const one = client();
    one.update(draft('A'));
    one.close();
    await run();
    assert.deepEqual(states, []);
  });

  const lookups = () => calls.filter(({ url }) => url.includes('/where')).map(({ url }) => decodeURIComponent(url.split('?to=')[1]));

  describe('when the page\'s own address leads elsewhere', () => {
    test('looks where an address leads before it is shown, with its cookie', async () => {
      const one = client();
      one.update(draft('A'));
      await run();
      const asked = calls.find(({ url }) => url.includes('/where'));
      assert.equal(asked.url, `${ORIGIN}/_konzilo/preview/where?to=%2Fa%2F`);
      assert.equal(asked.init.credentials, 'include');
      assert.equal(states.at(-1).address, '/a/');
      assert.equal(states.at(-1).leads, null);
    });

    test('never asks the frame to go there, and says where it leads', async () => {
      answers.where = [json(200, { status: 200, redirect: { status: 301, to: '/b/' }, loop: false })];
      const one = client();
      one.update(draft('A'));
      await run();
      assert.equal(states.at(-1).address, null);
      assert.deepEqual(states.at(-1).leads, { address: '/a/', status: 301, to: '/b/', loop: false });
    });

    test('keeps the last good page, and asks once for each address, so nothing goes round', async () => {
      answers.draft = [json(200, { address: '/a/', refusals: [] }), json(200, { address: '/moved/', refusals: [] }), json(200, { address: '/moved/', refusals: [] }), json(200, { address: '/moved/', refusals: [] })];
      answers.where = [json(200, { status: 200, redirect: null, loop: false }), json(200, { status: null, redirect: null, loop: true })];
      const one = client();
      for (const title of ['A', 'B', 'C', 'D']) {
        one.update(draft(title));
        await run();
      }
      assert.equal(states.at(-1).address, '/a/');
      assert.deepEqual(states.at(-1).leads, { address: '/moved/', status: null, to: null, loop: true });
      assert.deepEqual(lookups(), ['/a/', '/moved/']);
    });

    test('shows the page again when its address stops leading elsewhere', async () => {
      answers.draft = [json(200, { address: '/moved/', refusals: [] }), json(200, { address: '/b/', refusals: [] })];
      answers.where = [json(200, { status: 200, redirect: { status: 301, to: '/b/' }, loop: false }), json(200, { status: 200, redirect: null, loop: false })];
      const one = client();
      one.update(draft('A'));
      await run();
      one.update(draft('B'));
      await run();
      assert.equal(states.at(-1).address, '/b/');
      assert.equal(states.at(-1).leads, null);
    });

    test('shows the page when it cannot tell, since the gate keeps the frame from following anything', async () => {
      answers.where = [new Error('away')];
      const one = client();
      one.update(draft('A'));
      await run();
      assert.equal(states.at(-1).address, '/a/');
      assert.equal(states.at(-1).leads, null);
      assert.equal(states.at(-1).phase, 'shown');
    });
  });

  describe('when the page tries to leave', () => {
    const fire = async (one) => {
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      return one;
    };

    test('says where a link goes, as an address on the site', async () => {
      const one = client();
      one.stopped({ to: `${ORIGIN}/x/?a=1#b`, how: 'link' });
      assert.deepEqual(states.at(-1).stopped, { to: '/x/?a=1#b', how: 'link', where: null });
      await fire(one);
      assert.deepEqual(lookups(), ['/x/?a=1']);
      assert.deepEqual(states.at(-1).stopped, { to: '/x/?a=1#b', how: 'link', where: { status: 200, redirect: null, loop: false } });
    });

    // A page shown with a source file asked for as its post (ADR 0098): where a link on it leads
    // is asked with the same file, so that the dev server goes on showing what the pane shows.
    test('asks where a link goes with the file the pane\'s page is shown with', async () => {
      answers.draft = [json(200, { address: '/a/?konzilo-version=articles-coming%2Fcccccccccccc', refusals: [] })];
      const one = client();
      one.update(draft('A'));
      await run();
      assert.equal(states.at(-1).address, '/a/?konzilo-version=articles-coming%2Fcccccccccccc');
      one.stopped({ to: `${ORIGIN}/x/?a=1#b`, how: 'link' });
      assert.deepEqual(states.at(-1).stopped, { to: '/x/?a=1#b', how: 'link', where: null });
      await fire(one);
      assert.deepEqual(lookups(), ['/a/?konzilo-version=articles-coming%2Fcccccccccccc', '/x/?a=1&konzilo-version=articles-coming%2Fcccccccccccc']);
    });

    test('adds what it finds there', async () => {
      answers.where = [json(200, { status: 200, redirect: { status: 302, to: '/y/' }, loop: false })];
      const one = client();
      one.stopped({ to: `${ORIGIN}/x/`, how: 'link' });
      await fire(one);
      assert.deepEqual(states.at(-1).stopped.where.redirect, { status: 302, to: '/y/' });
    });

    test('names an address on another site whole, and asks nothing of it', async () => {
      const one = client();
      one.stopped({ to: 'https://example.com/x/', how: 'link' });
      await fire(one);
      assert.deepEqual(states.at(-1).stopped, { to: 'https://example.com/x/', how: 'link', where: null });
      assert.deepEqual(lookups(), []);
    });

    test('asks nothing of where a form is sent, which only takes what is sent', async () => {
      const one = client();
      one.stopped({ to: `${ORIGIN}/_konzilo/forms/a`, how: 'form' });
      await fire(one);
      assert.equal(states.at(-1).stopped.to, '/_konzilo/forms/a');
      assert.deepEqual(lookups(), []);
    });

    test('a step in the browser\'s history has no address', async () => {
      const one = client();
      one.stopped({ to: '', how: 'history' });
      await fire(one);
      assert.deepEqual(states.at(-1).stopped, { to: '', how: 'history', where: null });
      assert.deepEqual(lookups(), []);
    });

    test('goes away by itself, and only the newest counts', async () => {
      const one = client();
      one.stopped({ to: `${ORIGIN}/x/`, how: 'link' });
      await fire(one);
      one.stopped({ to: `${ORIGIN}/y/`, how: 'link' });
      assert.equal(timers.filter(Boolean).length, 1, 'the first one\'s time is over');
      await run();
      assert.equal(states.at(-1).stopped, null);
    });

    test('a slow answer about an earlier link changes nothing', async () => {
      let answerFirst;
      const one = previewClient({
        origin: ORIGIN,
        credential: () => credential,
        changed: (state) => states.push(state),
        later: () => 0,
        cancel: () => {},
        send: (url) => (url.includes('%2Fx%2F')
          ? new Promise((resolve) => {
            answerFirst = resolve;
          })
          : Promise.resolve(json(200, { status: 404, redirect: null, loop: false }))),
      });
      one.stopped({ to: `${ORIGIN}/x/`, how: 'link' });
      one.stopped({ to: `${ORIGIN}/y/`, how: 'link' });
      await fire(one);
      answerFirst(json(200, { status: 410, redirect: null, loop: false }));
      await fire(one);
      assert.equal(states.at(-1).stopped.to, '/y/');
      assert.equal(states.at(-1).stopped.where.status, 404);
    });

    test('says what it knows when nobody can say more', async () => {
      answers.where = [new Error('away')];
      const one = client();
      one.stopped({ to: `${ORIGIN}/x/`, how: 'link' });
      await fire(one);
      assert.deepEqual(states.at(-1).stopped, { to: '/x/', how: 'link', where: null });
    });

    test('takes nothing else from a page', async () => {
      const one = client();
      for (const told of [null, 'text', {}, { to: 5, how: 'link' }, { to: `${ORIGIN}/x/`, how: 'anything' }, { to: 'not an address', how: 'link' }, { to: `${ORIGIN}/${'x'.repeat(5000)}`, how: 'link' }]) one.stopped(told);
      assert.deepEqual(states, []);
      assert.deepEqual(calls, []);
    });

    test('says nothing once closed', async () => {
      const one = client();
      one.stopped({ to: `${ORIGIN}/x/`, how: 'link' });
      const count = states.length;
      one.close();
      await fire(one);
      assert.equal(states.length, count);
    });
  });
});

describe('a draft as the pane sends it', () => {
  const read = async () => ({ type: 'image/png', arrayBuffer: async () => new TextEncoder().encode('bytes').buffer });

  test('lies in its collection\'s folder, in its language\'s on a site in several', async () => {
    assert.equal((await draftOf({ collection: 'pages', id: 'abc', data: {} })).path, 'pages/abc.md');
    assert.equal((await draftOf({ collection: 'pages', id: 'abc', tag: 'sv-SE', data: {} })).path, 'pages/sv-SE/abc.md');
  });

  test('takes data as Sveltia may hold it', async () => {
    const data = { toJS: () => ({ title: 'A' }) };
    assert.deepEqual((await draftOf({ collection: 'pages', id: 'abc', data })).fields, { title: 'A' });
  });

  test('carries an unsaved image along, under a name of its own, wherever it lies', async () => {
    const address = 'blob:http://localhost:7002/1a2b-3c';
    const { fields, images } = await draftOf({ collection: 'pages', id: 'abc', data: { title: 'A', image: { src: address, alt: 'x' }, list: [address, '/media/kept.png'] } }, read);
    assert.deepEqual(fields, { title: 'A', image: { src: '/media/preview-1a2b-3c.png', alt: 'x' }, list: ['/media/preview-1a2b-3c.png', '/media/kept.png'] });
    assert.deepEqual(images, [{ name: 'preview-1a2b-3c.png', data: Buffer.from('bytes').toString('base64') }]);
  });
});
