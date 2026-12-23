// A WebDriver client of the suite's own (the W3C's WebDriver, a REST interface), over Node's fetch,
// for an installed browser that Playwright does not drive: Safari, whose driver is Apple's
// safaridriver (ADR 0014). It is as much of one as the check in installed browsers needs
// (check.js), in Playwright's words, so that the suite signs in and saves through it as it does
// through Playwright (acceptance/lib/editor.js, acceptance/lib/saved.js).
//
// A session's commands go to one window at a time, so each page's go through one queue, which first
// turns the driver to the page's window. What a page shows is read by a script in the page, and
// each press and each key is the driver's own, as a person's.

import { waits } from '../lib/waits.js';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
// The keys a page's press() takes, as WebDriver writes them.
const KEYS = { Enter: '\uE007' };
const WITHIN = 30_000;
const EVERY = 150;
// A window as large as the editor's elsewhere in the suite, its own bars beside.
const WINDOW = { width: 1400, height: 1000 };
// The longest one command may take, a page's load among them.
const COMMAND = 90_000;
// What a driver says of an element that the page drew anew, or laid something over, meanwhile.
const AGAIN = new Set(['stale element reference', 'element click intercepted', 'element not interactable']);
const GONE = 'no such window';

const pause = (ms) => new Promise((go) => {
  setTimeout(go, ms);
});

// A driver's own refusal of a command: `code`, the protocol's word for it, and the driver's words.
export class DriverError extends Error {
  constructor({ error, message }) {
    super(`${error}: ${message}`);
    this.name = 'DriverError';
    this.code = error;
  }
}

// What the driver at `address` answers the command `method` `path`.
export async function command(address, method, path, body = {}) {
  const answer = await fetch(`${address}${path}`, {
    method,
    ...(method === 'POST' ? { headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(waits(COMMAND)),
  });
  const { value } = await answer.json();
  if (!answer.ok) throw new DriverError(value);
  return value;
}

// In the page: the elements that `what` names, { css } or { role, name } or { text }, in the page's
// order, but where `all` says otherwise those a person sees alone. A name is what the element is
// labelled by, else its label's or its own words, without what is hidden from a screen reader,
// such as an icon's name.
const FIND = function find(what, all) {
  const ROLES = {
    button: 'button, [role=button], input[type=submit], input[type=button]',
    heading: 'h1, h2, h3, h4, h5, h6, [role=heading]',
    radio: 'input[type=radio], [role=radio]',
    textbox: 'input:not([type]), input[type=text], textarea, [role=textbox]',
  };
  const plain = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const words = (node) => {
    if (node.nodeType === 3) return node.data;
    if (node.nodeType !== 1 || node.getAttribute('aria-hidden') === 'true' || ['SCRIPT', 'STYLE'].includes(node.nodeName)) return '';
    return [...node.childNodes].map(words).join('');
  };
  const nameOf = (element) => {
    const by = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => element.ownerDocument.getElementById(id)).filter(Boolean);
    if (by.length > 0) return plain(by.map(words).join(' '));
    return plain(element.getAttribute('aria-label')) || plain([...(element.labels ?? [])].map(words).join(' ')) || plain(words(element));
  };
  const matches = (text, { is, exact, pattern, flags }) => {
    if (pattern !== undefined) return new RegExp(pattern, flags).test(text);
    return exact ? text === is : text.toLowerCase().includes(is.toLowerCase());
  };
  const shown = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
  let found = [...document.querySelectorAll(what.css ?? ROLES[what.role] ?? 'body *')];
  if (what.name) found = found.filter((element) => matches(nameOf(element), what.name));
  if (what.text) {
    // The innermost element that holds the whole of the text.
    const holds = (element) => matches(plain(words(element)), what.text);
    found = found.filter((element) => holds(element) && ![...element.children].some(holds));
  }
  return all ? found : found.filter(shown);
};

const asWords = (words, exact) => (words instanceof RegExp ? { pattern: words.source, flags: words.flags } : { is: words, exact });
const said = ({ css, role, name, text }) => {
  const quoted = (one) => (one.pattern === undefined ? `"${one.is}"` : `/${one.pattern}/${one.flags}`);
  if (css) return css;
  return role ? `the ${role}${name ? ` ${quoted(name)}` : ''}` : `text ${quoted(text)}`;
};

// A session of the driver at `address` with a browser of `capabilities`: { browser, context, page,
// watch }, as acceptance/lib/editor.js's openEditor() gives one, each with what of Playwright's the
// check uses. WebDriver tells nothing of what a page logs or asks for, so nothing is watched.
export async function openSession(address, capabilities) {
  const { sessionId, capabilities: given } = await command(address, 'POST', '/session', { capabilities: { alwaysMatch: capabilities } });
  const ask = (method, path, body) => command(address, method, `/session/${sessionId}${path}`, body);

  let queue = Promise.resolve();
  const inOrder = (work) => {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  };
  let current = await ask('GET', '/window');
  await ask('POST', '/window/rect', WINDOW);
  const inWindow = (handle, work) => inOrder(async () => {
    if (current !== handle) {
      current = null;
      await ask('POST', '/window', { handle });
      current = handle;
    }
    return work();
  });
  const windows = () => inOrder(() => ask('GET', '/window/handles'));

  // What `look()` gives once it gives something, asked again until `timeout` has passed.
  const until = async (what, look, { timeout: named, where } = {}) => {
    const timeout = waits(named ?? WITHIN);
    const deadline = Date.now() + timeout;
    let why = null;
    for (;;) {
      try {
        const found = await look();
        if (found) return found;
      } catch (error) {
        if (!AGAIN.has(error.code)) throw error;
        why = error;
      }
      if (Date.now() >= deadline) {
        const at = where ? await where().catch(() => null) : null;
        throw new Error(`waited ${timeout} ms in vain for ${what}${at ? ` at ${at}` : ''}`, { cause: why });
      }
      await pause(EVERY);
    }
  };

  const pageOf = (handle) => {
    const run = (work, ...args) => inWindow(handle, () => ask('POST', '/execute/sync', { script: `return (${work}).apply(null, arguments);`, args }));
    const url = () => inWindow(handle, () => ask('GET', '/url'));

    const locatorOf = (what) => {
      const first = ({ enabled = false } = {}) => run(`function (what, enabled) {
        const [element] = (${FIND})(what, false);
        return element && !(enabled && (element.disabled || element.getAttribute('aria-disabled') === 'true')) ? element : null;
      }`, what, enabled);
      const count = () => run(`function (what) { return (${FIND})(what, true).length; }`, what);
      // Does `work` with the path of the element, once it is shown and enabled, and again where the
      // page changed it meanwhile.
      const on = (work, { timeout } = {}) => until(said(what), async () => {
        const element = await first({ enabled: true });
        if (!element) return false;
        await work(`/element/${element[ELEMENT]}`, element);
        return true;
      }, { timeout, where: url });
      const send = (path, text) => inWindow(handle, () => ask('POST', `${path}/value`, { text }));
      const locator = {
        first: () => locator,
        count,
        waitFor: async ({ state = 'visible', timeout } = {}) => {
          await until(`${said(what)}${state === 'detached' ? ' to go' : ''}`, async () => (state === 'detached' ? await count() === 0 : await first() !== null), { timeout, where: url });
        },
        click: async (options) => {
          await on((path) => inWindow(handle, () => ask('POST', `${path}/click`)), options);
        },
        fill: async (text, options) => {
          await on(async (path, element) => {
            await inWindow(handle, () => ask('POST', `${path}/clear`));
            await send(path, text);
            const holds = await run((field) => field.value ?? field.textContent, element);
            if (holds !== text) throw new Error(`${said(what)} holds ${JSON.stringify(holds)}, not ${JSON.stringify(text)}, once it was typed`);
          }, options);
        },
        // A key may send the window away, before the driver has answered for it.
        press: async (key, options) => {
          await on((path) => send(path, KEYS[key]).catch((error) => {
            if (error.code !== GONE) throw error;
          }), options);
        },
      };
      return locator;
    };

    return {
      url,
      goto: async (address) => {
        await inWindow(handle, () => ask('POST', '/url', { url: address }));
      },
      evaluate: (work, arg = null) => run(work, arg),
      locator: (css) => locatorOf({ css }),
      getByRole: (role, { name, exact = false } = {}) => locatorOf({ role, ...(name === undefined ? {} : { name: asWords(name, exact) }) }),
      getByText: (text, { exact = false } = {}) => locatorOf({ text: asWords(text, exact) }),
      waitForTimeout: pause,
      waitForURL: async (pattern, { timeout } = {}) => {
        await until(`an address like ${pattern}`, async () => pattern.test(await url()), { timeout, where: url });
      },
      // A page's one event: `close`, once its window is no more.
      waitForEvent: async (event, { timeout } = {}) => {
        if (event !== 'close') throw new Error(`no event ${event} of a page here`);
        await until('its window to close', async () => !(await windows()).includes(handle), { timeout });
      },
    };
  };

  return {
    browser: {
      version: () => given.browserVersion,
      close: () => inOrder(() => ask('DELETE', '')),
    },
    context: {
      // A context's one event: `page`, a window that was not there before.
      waitForEvent: async (event, { timeout } = {}) => {
        if (event !== 'page') throw new Error(`no event ${event} of a context here`);
        const before = await windows();
        return pageOf(await until('a new window', async () => (await windows()).find((one) => !before.includes(one)), { timeout }));
      },
    },
    page: pageOf(current),
    watch: () => {},
  };
}
