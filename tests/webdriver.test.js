// The WebDriver client by which the check in installed browsers drives Safari
// (acceptance/installed/webdriver.js, ADR 0014), against a stand-in for a driver: an HTTP server that
// speaks as much of the W3C's WebDriver protocol as the client asks, its windows pages of jsdom's, in
// which the client's own scripts run. What Safari itself makes of a click is the check's to prove.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, describe, test } from 'node:test';

import { JSDOM } from 'jsdom';

import { DriverError, openSession } from '../acceptance/installed/webdriver.js';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const ENTER = '\uE007';

// The pages the windows hold, by their address.
const PAGES = {
  'http://editor.test/': `<!doctype html><title>Editor</title>
    <button id="sign-in"><span aria-hidden="true">login</span> Sign In with Forgejo</button>
    <button hidden>Save</button>
    <button>Save and leave</button>
    <button id="save">Save</button>
    <label for="name">Working name</label><input id="name" value="Old name">
    <span id="word">Main</span> <span id="more">headline</span><textarea aria-labelledby="word more"></textarea>
    <div role="radio" aria-label="Published" id="published"></div>
    <p>Entry <b>saved.</b></p>`,
  'http://git.test/': '<!doctype html><title>Sign in</title><form><input id="user_name"></form>',
  'http://git.test/search': '<!doctype html><title>Search</title><form><input id="words"></form>',
  'http://git.test/login': '<!doctype html><title>Sign in</title><form><input id="user_name" value="old"><input id="password" type="password"><button>Sign in</button></form>',
  'http://git.test/two_factor': '<!doctype html><title>Two factors</title><form><input name="passcode" autocomplete="one-time-code"></form>',
};

describe('a WebDriver client of the suite\'s own', () => {
  let driver;
  let address;
  // What the stand-in holds: its windows by handle, the one commands go to, each command it was
  // given, what its next commands answer in place of doing anything, and its elements.
  let held;

  const windowAt = (url) => {
    const dom = new JSDOM(PAGES[url], { url, runScripts: 'outside-only' });
    // jsdom lays nothing out, so that an element is shown here where nothing hides it.
    dom.window.Element.prototype.getClientRects = function rects() { return this.closest('[hidden]') ? [] : [{}]; };
    return dom.window;
  };
  const failure = (error, message = error) => Object.assign(new Error(message), { failure: { error, message, stacktrace: '' } });
  const element = (id) => {
    const found = held.elements.get(id);
    if (!found.isConnected) throw failure('stale element reference');
    return found;
  };
  const toWire = (value, window) => {
    if (value instanceof window.Element) {
      const id = `e${held.elements.size + 1}`;
      held.elements.set(id, value);
      return { [ELEMENT]: id };
    }
    return value ?? null;
  };
  const COMMANDS = [
    ['POST', /^\/session$/, ({ capabilities }) => {
      if (held.refuses) throw failure('session not created', held.refuses);
      return { sessionId: 's1', capabilities: { ...capabilities.alwaysMatch, browserVersion: '27.2' } };
    }],
    ['DELETE', /^\/session\/s1$/, () => {
      held.ended = true;
      return null;
    }],
    ['GET', /\/window\/handles$/, () => [...held.windows.keys()]],
    ['GET', /\/window$/, () => held.current],
    ['POST', /\/window\/rect$/, (rect) => rect],
    ['POST', /\/window$/, ({ handle }) => {
      if (!held.windows.has(handle)) throw failure('no such window');
      held.current = handle;
      return null;
    }],
    ['POST', /\/url$/, ({ url }) => {
      held.windows.set(held.current, windowAt(url));
      return null;
    }],
    ['GET', /\/url$/, () => held.windows.get(held.current).location.href],
    ['POST', /\/timeouts$/, () => null],
    ['POST', /\/cookie$/, ({ cookie }) => {
      held.cookies.push(cookie);
      return null;
    }],
    ['GET', /\/cookie$/, () => held.cookies],
    ['POST', /\/execute\/sync$/, ({ script, args }) => {
      const window = held.windows.get(held.current);
      if (!window) throw failure('no such window');
      const given = args.map((one) => (one?.[ELEMENT] ? element(one[ELEMENT]) : one));
      return toWire(new window.Function(script)(...given), window);
    }],
    ['POST', /\/element\/(\w+)\/click$/, (body, id) => {
      element(id).click();
      return null;
    }],
    ['POST', /\/element\/(\w+)\/clear$/, (body, id) => {
      element(id).value = '';
      return null;
    }],
    ['POST', /\/element\/(\w+)\/value$/, ({ text }, id) => {
      if (text === ENTER) held.entered(element(id));
      else element(id).value += text;
      return null;
    }],
  ];

  before(async () => {
    driver = createServer(async (request, response) => {
      const body = Buffer.concat(await request.toArray()).toString();
      const answer = (status, value) => {
        response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ value }));
      };
      held.asked.push(`${request.method} ${request.url.replace('/session/s1', '')}`);
      if (held.silent?.test(request.url)) return undefined;
      try {
        const next = held.asked.at(-1).endsWith('/click') ? held.clicks.shift() : undefined;
        if (next) throw failure(next);
        for (const [method, path, work] of COMMANDS) {
          const match = method === request.method && path.exec(request.url);
          if (match) return answer(200, work(body ? JSON.parse(body) : {}, match[1]));
        }
        throw failure('unknown command', `${request.method} ${request.url}`);
      } catch (error) {
        if (!error.failure) throw error;
        return answer(500, error.failure);
      }
    });
    await new Promise((listening) => {
      driver.listen(0, '127.0.0.1', listening);
    });
    address = `http://127.0.0.1:${driver.address().port}`;
  });
  after(() => new Promise((closed) => {
    driver.close(closed);
    driver.closeAllConnections();
  }));
  beforeEach(() => {
    held = { windows: new Map([['w1', windowAt('http://editor.test/')]]), current: 'w1', asked: [], elements: new Map(), clicks: [], entered: () => {}, refuses: null, silent: null, cookies: [], ended: false };
  });

  const open = () => openSession(address, { browserName: 'safari' });
  const inEditor = () => held.windows.get('w1').document;

  test('opens a session, says which version answers, goes to an address, and ends the session', async () => {
    const session = await open();
    assert.equal(session.browser.version(), '27.2');
    await session.page.goto('http://git.test/');
    assert.equal(await session.page.url(), 'http://git.test/');
    await session.browser.close();
    assert.equal(held.ended, true);
  });

  test('says in the driver\'s own words why no session came', async () => {
    held.refuses = "Could not create a session: You must enable 'Allow remote automation' in the Developer section of Safari Settings to control Safari via WebDriver.";
    await assert.rejects(open(), (error) => error instanceof DriverError && error.code === 'session not created' && error.message.includes('Allow remote automation'));
  });

  test('finds what a person sees by its role and its name, never what is hidden, and presses it', async () => {
    const { page } = await open();
    const pressed = [];
    for (const one of inEditor().querySelectorAll('button, [role=radio]')) one.addEventListener('click', () => pressed.push(one.id));
    await page.getByRole('button', { name: /Forgejo/ }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('radio', { name: 'Published', exact: true }).click();
    assert.deepEqual(pressed, ['sign-in', 'save', 'published']);
  });

  test('fills a field named by its label or by other words of the page, in place of what it held', async () => {
    const { page } = await open();
    await page.getByRole('textbox', { name: 'Working name' }).fill('New name');
    await page.getByRole('textbox', { name: 'Main headline' }).fill('A headline');
    assert.deepEqual([inEditor().querySelector('#name').value, inEditor().querySelector('textarea').value], ['New name', 'A headline']);
  });

  test('says so where a field does not hold what was typed into it', async () => {
    const { page } = await open();
    Object.defineProperty(inEditor().querySelector('#name'), 'value', { get: () => 'Old', set: () => {} });
    await assert.rejects(page.getByRole('textbox', { name: 'Working name' }).fill('New name'), /holds "Old", not "New name"/);
  });

  test('waits for text across elements to come and to go, and says what it waited for in vain, and where', async () => {
    const { page } = await open();
    await page.getByText('Entry saved.').first().waitFor();
    setTimeout(() => inEditor().querySelector('p').remove(), 300);
    await page.getByText('Entry saved.').first().waitFor({ state: 'detached' });
    await assert.rejects(page.getByText('Entry saved.').waitFor({ timeout: 300 }), /waited 300 ms in vain for text "Entry saved\." at http:\/\/editor\.test\//);
  });

  test('presses again where the page drew the element anew, or something lay over it, and no other fault', async () => {
    const { page } = await open();
    let presses = 0;
    inEditor().querySelector('#save').addEventListener('click', () => {
      presses += 1;
    });
    held.clicks = ['stale element reference', 'element click intercepted'];
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal(presses, 1);
    held.clicks = ['javascript error'];
    await assert.rejects(page.getByRole('button', { name: 'Save', exact: true }).click(), (error) => error.code === 'javascript error');
  });

  test('waits for a button to be enabled before it presses it', async () => {
    const { page } = await open();
    const save = inEditor().querySelector('#save');
    save.disabled = true;
    let presses = 0;
    save.addEventListener('click', () => {
      presses += 1;
    });
    setTimeout(() => {
      save.disabled = false;
    }, 300);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal(presses, 1);
  });

  test('drives a window the page opens beside the page itself, until the window closes itself', async () => {
    const { page, context } = await open();
    inEditor().querySelector('#sign-in').addEventListener('click', () => held.windows.set('w2', windowAt('http://git.test/search')));
    const [popup] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: /Forgejo/ }).click()]);
    const closed = popup.waitForEvent('close');
    await popup.waitForURL(/git\.test/);
    await popup.locator('#words').fill('lamps');
    assert.equal(held.windows.get('w2').document.querySelector('#words').value, 'lamps');
    assert.equal(await page.url(), 'http://editor.test/');
    // The key that sends the form away takes the window with it, before the driver has answered.
    held.entered = () => {
      held.windows.delete('w2');
      throw failure('no such window');
    };
    await popup.locator('#words').press('Enter');
    await closed;
    assert.equal(await page.url(), 'http://editor.test/');
  });

  // Safari's AutoFill offers what it knows for a sign-in's fields, takes Enter for a yes, and asks the
  // person, on their screen, to unlock their passwords. So no such field is ever touched.
  test('refuses to touch a field that AutoFill knows, or anything in its form', async () => {
    const { page } = await open();
    for (const [url, fields] of [['http://git.test/login', ['#user_name', '#password', 'button']], ['http://git.test/two_factor', ['input[name=passcode]']], ['http://git.test/', ['#user_name']]]) {
      await page.goto(url);
      for (const css of fields) {
        const field = page.locator(css);
        for (const touch of [() => field.click(), () => field.fill('anna'), () => field.press('Enter'), () => field.pressSequentially('anna')]) {
          await assert.rejects(touch(), /signs in, and is not touched here/, `${url} ${css}`);
        }
      }
    }
    assert.deepEqual(held.asked.filter((one) => /\/(?:value|clear|click)$/.test(one)), []);
  });

  test('types key by key after what a field holds, and empties it by filling it with nothing', async () => {
    const { page } = await open();
    const name = page.getByRole('textbox', { name: 'Working name' });
    await name.fill('');
    await name.pressSequentially('New name', { delay: 30 });
    assert.equal(held.windows.get('w1').document.querySelector('#name').value, 'New name');
  });

  test('gives the site shown cookies, and tells which it holds', async () => {
    const { page, context } = await open();
    await page.goto('http://git.test/');
    await context.addCookies([{ name: 'session', value: 'abc', path: '/', httpOnly: true, secure: false, sameSite: 'Lax' }]);
    assert.deepEqual(held.cookies, [{ name: 'session', value: 'abc', path: '/', httpOnly: true, secure: false, sameSite: 'Lax' }]);
    assert.deepEqual((await context.cookies()).map(({ name }) => name), ['session']);
  });

  test('names the command a driver does not answer, and asks it nothing more but the session\'s end, once', async () => {
    const session = await openSession(address, { browserName: 'safari' }, { within: 300 });
    held.silent = /\/url$/;
    await assert.rejects(session.page.goto('http://git.test/'), /the driver did not answer POST \/url within 300 ms/);
    held.silent = null;
    await assert.rejects(session.page.url(), /did not answer POST \/url/);
    await assert.rejects(session.browser.close(), /did not answer POST \/url/);
    assert.deepEqual([held.asked.slice(-2), held.ended], [['POST /url', 'DELETE '], true]);
  });

  test('runs a function in the page with what it is given, and gives what it gives', async () => {
    const { page } = await open();
    assert.equal(await page.evaluate((words) => `${document.title} ${words}`, 'here'), 'Editor here');
  });
});
