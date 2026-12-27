// What keeps a page in the live preview's pane where it is, in each browser engine, with the
// real gate and the real guard, and a site and an editor that are small programs of this test:
// every way a page can try to load something else, what the pane is told of it, and what a page
// may still do, and how it is drawn again in place. preview.test.js has it in a real site.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, test } from 'node:test';

import { previewGuard } from '../src/astro/preview-guard.js';
import { previewRedraw } from '../src/astro/preview-redraw.js';
import { DRAFT_PATH, LATEST_MESSAGE, LEAVING_MESSAGE, SESSION_PATH, STOPPED_MESSAGE } from '../src/cms/preview/paths.js';
import { SANDBOX } from '../src/cms/preview/template.js';
import { previewGate } from '../src/preview/gate.js';
import { ENGINES } from './lib/editor.js';
import { framesWhile, isBlank } from './lib/frames.js';
import { runnerStandIn } from './lib/runner.js';
import { until } from './lib/waits.js';

const listen = (server) => new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});

const pageWith = (title, head = '') => `<!doctype html><html><head><script>(${previewGuard})(${JSON.stringify(STOPPED_MESSAGE)});</script>${head}<title>${title}</title></head><body>
<h1 id="top">${title}</h1>
<a id="link" href="/other/">Another page</a>
<a id="out" href="https://example.com/">Another site</a>
<a id="mail" href="mailto:a@example.com">Mail</a>
<a id="blank" href="/other/" target="_blank">A new tab</a>
<a id="named" href="/other/" target="somewhere">A named window</a>
<a id="whole" href="/other/" target="_top">The whole window</a>
<a id="around" href="/other/" target="_parent">The frame around</a>
<a id="self" href="/work/">This page</a>
<a id="fragment" href="#top">A part of this page</a>
<a id="handled" href="/other/">A link the page handles</a>
<a id="scripted" href="/other/">A link the page sends on from</a>
<svg width="100" height="30"><a id="drawn" href="/other/"><text y="20">A drawn link</text></a></svg>
<div id="host"></div>
<map name="areas"><area id="area" shape="rect" coords="0,0,10,10" href="/other/"></map>
<form id="post" method="post" action="/other/"><button id="send">Send</button><button id="send-there" formaction="/there/">Send there</button></form>
<form id="get" method="get" action="/search/"><input name="q" value="x"><button id="find">Find</button></form>
<form id="handled-form" method="post" action="/other/"><button id="send-handled">Send, handled</button></form>
<script>
document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<a id="shaded" href="/other/">A link in a shadow tree</a>';
document.getElementById('handled').addEventListener('click', (event) => {
  event.preventDefault();
  window.handled = true;
});
document.getElementById('scripted').addEventListener('click', (event) => {
  event.preventDefault();
  location.href = '/there/';
});
document.getElementById('handled-form').addEventListener('submit', (event) => {
  event.preventDefault();
  window.handled = true;
});
</script>
</body></html>`;

// A page the dev server draws again, with the core's scripts as the live preview has them, which
// comes a moment after it is asked for, its head before its body, as a dev server's does.
const later = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});
const drawnPage = async (outgoing, time) => {
  await later(150);
  outgoing.writeHead(200, { 'Content-Type': 'text/html' });
  outgoing.write(`<!doctype html><html><head><script>(${previewGuard})(${JSON.stringify(STOPPED_MESSAGE)});\n(${previewRedraw})(${JSON.stringify(LEAVING_MESSAGE)});</script><title>Drawn</title>
<style>body { margin: 0; font: 20px/1.5 sans-serif; } header { height: 120px; background: #933; color: #fff; } main { height: 3000px; background: linear-gradient(#246, #642); color: #fff; }</style>
</head><body><header><h1>Drawn ${time}</h1></header>`);
  await later(100);
  outgoing.end(`<main>${'Words on a page drawn again. '.repeat(200)}</main></body></html>`);
};

// A page whose copies after the first are not drawn until their stylesheet comes, which the test
// may hold back, as a page of a slow dev server waits for its styles: time for the frame to change
// size between the page that goes and the page that comes. It says whether a transition came, and
// whether it still fades two frames on, which a skipped one does not.
const heldPage = (time) => `<!doctype html><html><head><script>(${previewGuard})(${JSON.stringify(STOPPED_MESSAGE)});\n(${previewRedraw})(${JSON.stringify(LEAVING_MESSAGE)});
addEventListener('pagereveal', (event) => {
  window.came = Boolean(event.viewTransition);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    window.fading = document.documentElement.getAnimations({ subtree: true }).some(({ effect }) => effect?.pseudoElement?.startsWith('::view-transition'));
  }));
});</script>${time > 1 ? '<link rel="stylesheet" href="/held.css">' : ''}<title>Held</title>
<style>body { margin: 0; font: 20px/1.5 sans-serif; } main { height: 3000px; background: linear-gradient(#246, #642); color: #fff; }</style>
</head><body><h1>Held ${time}</h1><a id="link" href="/other/">Another page</a><main>${'Words on a page drawn again. '.repeat(200)}</main></body></html>`;

describe('a page in the preview\'s pane', () => {
  let gate;
  let site;
  let gateServer;
  let forgejo;
  let admin;
  let preview;
  let adminOrigin;
  let asked;
  let moved;
  // The held page's stylesheet: who waits to hear it asked for, and what it waits for, each time
  // it is asked for, as a browser may ask twice.
  let sheetAsked = () => {};
  let sheetGoes = Promise.resolve();
  // The held page at its new address: who waits to hear it asked for, and what its answer waits for.
  let newAsked = () => {};
  let newGoes = Promise.resolve();
  // Which files the preview shows, as its runner names them.
  let shows = '';

  before(async () => {
    forgejo = createServer((_incoming, outgoing) => {
      outgoing.writeHead(200, { 'Content-Type': 'application/json' });
      outgoing.end(JSON.stringify({ permissions: { push: true } }));
    });
    site = createServer((incoming, outgoing) => {
      const { pathname, search } = new URL(incoming.url, 'http://x');
      asked.push(pathname);
      if (pathname === '/moved/' || (pathname === '/work/' && moved)) {
        outgoing.writeHead(301, { Location: '/other/' });
        return outgoing.end();
      }
      if (pathname === '/drawn/') return drawnPage(outgoing, asked.filter((one) => one === pathname).length);
      if (pathname === '/held/') {
        const page = heldPage(asked.filter((one) => one === pathname).length);
        const comes = search === '?at=new' ? newGoes : Promise.resolve();
        if (search === '?at=new') newAsked();
        return comes.then(() => {
          outgoing.writeHead(200, { 'Content-Type': 'text/html' });
          outgoing.end(page);
        });
      }
      if (pathname === '/held.css') {
        sheetAsked();
        return sheetGoes.then(() => {
          outgoing.writeHead(200, { 'Content-Type': 'text/css' });
          outgoing.end('h1 { color: #933; }');
        });
      }
      outgoing.writeHead(200, { 'Content-Type': 'text/html' });
      const shown = { '/work/': ['This page'], '/refreshing/': ['A page that refreshes', '<meta http-equiv="refresh" content="1;url=/other/">'] }[pathname] ?? ['Another page'];
      return outgoing.end(pageWith(...shown));
    });
    admin = createServer((_incoming, outgoing) => {
      outgoing.writeHead(200, { 'Content-Type': 'text/html' });
      outgoing.end(`<!doctype html><iframe id="frame" sandbox="${SANDBOX}" style="display: block; border: 0; width: 800px; height: 600px; background: #fff"></iframe><input id="field" aria-label="A field of the form"><script>
        window.told = [];
        addEventListener('message', ({ data, source }) => {
          if (source === document.getElementById('frame').contentWindow && data.type === ${JSON.stringify(STOPPED_MESSAGE)}) told.push({ to: data.to, how: data.how });
        });
      </script>`);
    });
    gateServer = createServer((incoming, outgoing) => gate.request(incoming, outgoing));
    const [forgejoPort, sitePort, adminPort, gatePort] = await Promise.all([forgejo, site, admin, gateServer].map(listen));
    adminOrigin = `http://localhost:${adminPort}`;
    preview = `http://localhost:${gatePort}`;
    gate = previewGate({
      origin: preview,
      adminOrigin,
      forgejo: `http://127.0.0.1:${forgejoPort}`,
      repository: 'a/source',
      cookieName: 'a_preview',
      runner: runnerStandIn({ versionNow: () => shows }),
      dev: { port: sitePort, ensure: async () => {}, ready: () => true, changing: async (work) => work() },
    });
  });

  after(async () => {
    for (const server of [forgejo, site, admin, gateServer]) {
      server.closeAllConnections();
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }
  });

  for (const engine of Object.keys(ENGINES)) {
    describe(`in ${engine}`, () => {
      let browser;
      let page;
      // What a page in the frame, or the editor around it, left unhandled.
      const errors = [];

      before(async () => {
        browser = await ENGINES[engine].launch();
        page = await (await browser.newContext({ viewport: { width: 1000, height: 800 } })).newPage();
        page.on('pageerror', (error) => errors.push(error.message));
      });
      after(() => browser?.close());

      const frame = () => page.frameLocator('#frame');
      const inFrame = (work, argument) => frame().locator('html').evaluate(work, argument);
      // The frame, on a page marked, so that a new document shows, with a step in the window's
      // history behind it to be taken.
      const open = async (path = '/work/') => {
        await page.goto(`${adminOrigin}/?before`);
        await page.goto(`${adminOrigin}/`);
        assert.equal(await page.evaluate(async ([url]) => (await fetch(url, { method: 'POST', credentials: 'include', headers: { authorization: 'token a' } })).status, [`${preview}${SESSION_PATH}`]), 200);
        asked = [];
        moved = false;
        await page.evaluate((src) => {
          document.getElementById('frame').src = src;
        }, `${preview}${path}`);
        await frame().locator('h1').waitFor();
        await inFrame(() => {
          window.kept = true;
        });
      };
      // What the guard tells of an attempt it stops comes as it stops it, and a second word of one
      // within moments; nothing tells that no more will come, so the page is given a little longer.
      const settled = () => page.waitForTimeout(400);
      const told = () => page.evaluate(() => window.told);
      const toldBy = async (count) => {
        for (let waited = 0; waited < 3000 && (await told()).length < count; waited += 50) await page.waitForTimeout(50);
        await settled();
        return told();
      };
      const stayed = async () => {
        assert.equal(await inFrame(() => window.kept), true, 'the same document is in the frame');
        assert.equal(await page.url(), `${adminOrigin}/`, 'the editor around it has not moved');
      };
      const stopped = async (how, to, attempt) => {
        await open();
        await attempt();
        assert.deepEqual(await toldBy(1), [{ how, to: to.includes(':') ? to : `${preview}${to}` }]);
        await stayed();
      };
      const click = (selector, options) => () => frame().locator(selector).click(options);
      const run = (code) => () => inFrame(code);
      // WebKit, as Playwright drives it on macOS, sets the middle button on a press by way of a
      // CGEvent, whose point is the screen's; while the display is off, as through a run at night,
      // the press comes back at another point, and the page meets no press at all, so nothing is
      // the guard's to stop. Where the press did not reach the link, the link is sent the auxclick a
      // press with the middle button ends in, so that the guard is still held to what it meets.
      const middle = async (t) => {
        await inFrame(() => {
          window.pressed = false;
          document.getElementById('link').addEventListener('mousedown', () => {
            window.pressed = true;
          });
        });
        await frame().locator('#link').click({ button: 'middle' });
        if (await inFrame(() => window.pressed) !== false) return;
        t.diagnostic(`${engine} gave the link no press with the middle button, so it is sent the auxclick one ends in`);
        await inFrame(() => document.getElementById('link').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true, composed: true })));
      };

      const LINKS = {
        'a link': ['link', '/other/', click('#link')],
        'a link in a shadow tree': ['link', '/other/', click('#shaded')],
        'a drawn link': ['link', '/other/', click('#drawn')],
        'a link in an image map': ['link', '/other/', run(() => document.getElementById('area').click())],
        'a link to another site': ['link', 'https://example.com/', click('#out')],
        'a link to an email address': ['link', 'mailto:a@example.com', click('#mail')],
        'a link to a new tab': ['window', '/other/', click('#blank')],
        'a link to a named window': ['window', '/other/', click('#named')],
        'a link to the whole window': ['link', '/other/', click('#whole')],
        'a link to the frame around': ['link', '/other/', click('#around')],
        'a link with the middle button': ['link', '/other/', middle],
        'a link to this page again': ['link', '/work/', click('#self')],
        'a link the page sends on from': ['script', '/there/', click('#scripted')],
        'a form that posts': ['form', '/other/', click('#send')],
        'a form that gets': ['form', '/search/', click('#find')],
        'a button with an action of its own': ['form', '/there/', click('#send-there')],
        'a form posted from a script': ['form', '/other/', run(() => document.getElementById('post').submit())],
        'an assignment to `location`': ['script', '/other/', run(() => {
          location.href = '/other/';
        })],
        'location.assign': ['script', '/other/', run(() => location.assign('/other/'))],
        'location.replace': ['script', '/other/', run(() => location.replace('/other/'))],
        'location.replace to this page with another query': ['script', '/work/?another', run(() => location.replace('/work/?another'))],
        'a form posted to this page from a script': ['form', '/work/', run(() => {
          const form = document.getElementById('post');
          form.action = '/work/';
          form.submit();
        })],
        'a script off to another site': ['script', 'https://example.com/', run(() => {
          location.href = 'https://example.com/';
        })],
        'a new window from a script': ['window', '/other/', run(() => window.open('/other/'))],
      };
      for (const [name, [how, to, attempt]] of Object.entries(LINKS)) {
        test(`stays, and tells, at ${name}`, (t) => stopped(how, to, () => attempt(t)));
      }

      test('stays, and tells, at a refresh in a tag', async () => {
        await open('/refreshing/');
        assert.deepEqual(await toldBy(1), [{ how: 'script', to: `${preview}/other/` }]);
        await stayed();
        assert.equal(asked.includes('/other/'), false);
      });

      const STEPS = { 'history.back()': () => history.back(), 'history.forward()': () => history.forward(), 'history.go(-1)': () => history.go(-1) };
      for (const [name, step] of Object.entries(STEPS)) {
        test(`stays, with the editor around it, at ${name}`, async () => {
          await open();
          await inFrame(step);
          assert.deepEqual(await toldBy(1), [{ how: 'history', to: '' }]);
          await stayed();
        });
      }

      test('gives a script its usual answer to a window it cannot have', async () => {
        await open();
        assert.equal(await inFrame(() => window.open('/other/')), null);
      });

      test('asks nothing of the place it was kept from', async () => {
        await open();
        await frame().locator('#link').click();
        await toldBy(1);
        assert.equal(asked.includes('/other/'), false);
      });

      test('tells of a click each time, as it is a person who clicks', async () => {
        await open();
        await frame().locator('#link').click();
        await frame().locator('#link').click();
        assert.equal((await toldBy(2)).length, 2);
      });

      test('tells of a script that keeps trying once, and goes on showing the page', async () => {
        await open();
        await inFrame(() => {
          for (let time = 0; time < 50; time += 1) location.href = '/other/';
        });
        await settled();
        assert.equal((await told()).length, 1);
        await stayed();
      });

      test('tells a few times of a script that tries one new address after another, and then no more', async () => {
        await open();
        await inFrame(() => {
          for (let time = 0; time < 50; time += 1) location.href = `/other/${time}/`;
        });
        await settled();
        assert.equal((await told()).length, 5);
        await stayed();
      });

      test('goes to a part of itself', async () => {
        await open();
        await frame().locator('#fragment').click();
        await settled();
        assert.equal(await inFrame(() => location.hash), '#top');
        assert.deepEqual(await told(), []);
        await stayed();
      });

      test('changes its own address without loading anything', async () => {
        await open();
        await inFrame(() => {
          history.pushState({}, '', '/work/#pushed');
          location.hash = 'there';
        });
        await settled();
        assert.deepEqual(await told(), []);
        await stayed();
      });

      test('leaves to the page what the page handles itself', async () => {
        await open();
        await frame().locator('#handled').click();
        await frame().locator('#send-handled').click();
        await settled();
        assert.equal(await inFrame(() => window.handled), true);
        assert.deepEqual(await told(), []);
        await stayed();
      });

      test('reloads, as a dev server has it do to show a change', async () => {
        await open();
        await inFrame(() => location.reload());
        await settled();
        await frame().locator('h1', { hasText: 'This page' }).waitFor();
        assert.equal(await inFrame(() => window.kept), undefined, 'a new document');
        assert.deepEqual(await told(), []);
      });

      test('replaces itself with its own address, as the preview has it do to draw a change', async () => {
        await open('/work/?draft=1');
        await inFrame(() => location.replace(location.href));
        await settled();
        await frame().locator('h1', { hasText: 'This page' }).waitFor();
        assert.equal(await inFrame(() => window.kept), undefined, 'a new document');
        assert.equal(await inFrame(() => location.pathname + location.search), '/work/?draft=1');
        assert.deepEqual(await told(), []);
        assert.equal(await page.url(), `${adminOrigin}/`, 'the editor around it has not moved');
      });

      test('is drawn again in place, at the scroll it had, and with no blank frame where the browser has view transitions across documents', async () => {
        await open('/drawn/');
        await frame().locator('main').waitFor();
        await inFrame(() => window.scrollTo(0, 600));
        assert.equal(await inFrame(() => window.scrollY), 600);
        const before = await frame().locator('h1').textContent();
        const frames = await framesWhile(page, page.locator('#frame'), async () => {
          // As the dev server's own script has it do to show a change.
          await inFrame(() => location.reload());
          await frame().locator('h1').filter({ hasNotText: before }).waitFor();
          // The frames a while after the page shows are caught too, as a blank one would come as
          // the document is swapped or its transition ends, which nothing on the page tells of.
          await page.waitForTimeout(800);
        });
        assert.equal(await inFrame(() => window.scrollY), 600);
        assert.deepEqual(await told(), []);
        assert.ok(frames.length > 0, 'frames were caught');
        // Without them, the page is reloaded on the white behind it, and never goes transparent.
        const transitions = await inFrame(() => 'CSSViewTransitionRule' in window);
        const blank = frames.filter(isBlank);
        if (transitions) assert.deepEqual(blank, []);
        else assert.deepEqual(blank.filter(({ brightness }) => brightness < 250), []);
      });

      // The pane's notes above the frame come and go with the answers, and a person may change the
      // window's size, while a page is being drawn again: a transition then skipped only leaves
      // the fade out.
      test('is drawn again where its frame changes size before the new page is drawn, with no error, at the scroll it had, answering, and the form keeps the keyboard', async () => {
        await open('/held/');
        await inFrame(() => window.scrollTo(0, 600));
        // Drawn again once first, as the pane draws its page again at every change, since WebKit
        // makes no transition for the first page drawn again in a browser just started.
        sheetGoes = Promise.resolve();
        await inFrame(() => location.reload());
        await frame().locator('h1', { hasText: 'Held 2' }).waitFor();
        await settled();
        await page.locator('#field').fill('Words being typed');
        const heard = new Promise((resolve) => {
          sheetAsked = resolve;
        });
        let letGo;
        sheetGoes = new Promise((resolve) => {
          letGo = resolve;
        });
        const from = errors.length;
        try {
          await inFrame(() => location.reload());
          await heard;
          await page.evaluate(() => {
            document.getElementById('frame').style.height = '640px';
          });
        } finally {
          letGo();
        }
        await frame().locator('h1', { hasText: 'Held 3' }).waitFor();
        await settled();
        assert.deepEqual(errors.slice(from), [], 'nothing left unhandled');
        const { came, fading } = await inFrame(() => ({ came: window.came ?? false, fading: window.fading ?? false }));
        if (await inFrame(() => 'CSSViewTransitionRule' in window)) assert.deepEqual({ came, fading }, { came: true, fading: false }, 'a transition came, and was skipped');
        assert.equal(await inFrame(() => window.scrollY), 600);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'field', 'the form\'s field keeps the keyboard');
        await page.keyboard.type(' and more');
        assert.equal(await page.locator('#field').inputValue(), 'Words being typed and more');
        await frame().locator('#link').click();
        assert.deepEqual(await toldBy(1), [{ how: 'link', to: `${preview}/other/` }], 'the page answers a click');
      });

      // The pane sends its frame to a post's new moment as the dev server has the page drawn again
      // for the same draft. Where the new address cuts that short, Chromium has the page go twice,
      // the first time under a transition it then skips; should the page be drawn again before the
      // address comes, there is another try.
      test('is sent to another address by its pane as it goes to be drawn again, with no error, and the page there shows', async () => {
        const from = errors.length;
        let went = [];
        for (let tries = 0; tries < 5 && went.length < 2; tries += 1) {
          await open('/held/?at=old');
          // Drawn again once first, as above.
          sheetGoes = Promise.resolve();
          await inFrame(() => location.reload());
          await frame().locator('h1', { hasText: 'Held 2' }).waitFor();
          await settled();
          await page.evaluate((there) => {
            window.went = [];
            addEventListener('message', ({ data }) => {
              if (data?.type !== 'goes') return;
              window.went.push(data.under);
              if (window.went.length === 1) document.getElementById('frame').src = there;
            });
          }, `${preview}/held/?at=new`);
          await inFrame(() => {
            addEventListener('onpageswap' in window ? 'pageswap' : 'pagehide', ({ viewTransition }) => parent.postMessage({ type: 'goes', under: Boolean(viewTransition) }, '*'));
            location.reload();
          });
          await settled();
          await settled();
          await until('the page at the new address', async () => await inFrame(() => location.search).catch(() => null) === '?at=new', { within: 10_000, every: 50 });
          await frame().locator('h1', { hasText: 'Held' }).waitFor();
          went = await page.evaluate(() => window.went);
          if (engine !== 'chromium') break;
        }
        await settled();
        assert.deepEqual(errors.slice(from), [], 'nothing left unhandled');
        if (engine === 'chromium') assert.deepEqual(went, [true, true], 'the new address cut a transition short');
      });

      // The other order: the dev server has the page drawn again, for the draft that comes after the
      // one that gave the post its address, as the page at that address has yet to come. The page
      // would be drawn again at the address it leaves, and the frame would stay there.
      test('goes where its pane has sent it, though it is told to be drawn again on the way', async () => {
        await open('/held/?at=old');
        sheetGoes = Promise.resolve();
        const heard = new Promise((resolve) => {
          newAsked = resolve;
        });
        let letGo;
        newGoes = new Promise((resolve) => {
          letGo = resolve;
        });
        const from = errors.length;
        try {
          await page.evaluate(([to, type]) => {
            const sent = document.getElementById('frame');
            sent.src = to;
            sent.contentWindow.postMessage({ type, to }, '*');
          }, [`${preview}/held/?at=new`, LEAVING_MESSAGE]);
          await heard;
          await inFrame(() => location.reload());
          await settled();
        } finally {
          letGo();
        }
        await until('the page at the new address', async () => await inFrame(() => location.search).catch(() => null) === '?at=new', { within: 10_000, every: 50 });
        await settled();
        assert.equal(await inFrame(() => location.search), '?at=new', 'and it stays there');
        assert.deepEqual(errors.slice(from), [], 'nothing left unhandled');
        // Drawn again there as any page is.
        const before = await frame().locator('h1').textContent();
        await inFrame(() => location.reload());
        await frame().locator('h1').filter({ hasNotText: before }).waitFor();
        assert.equal(await inFrame(() => location.search), '?at=new');
      });

      // The dev server has a page drawn again over a channel the page opens once it has been read, so
      // a page whose channel opens late never hears of the draft shown before that. Here the pages
      // have no such channel at all, and the pane's word alone tells them.
      const answered = async (version) => {
        shows = version;
        const { of } = await page.evaluate(async (url) => (await fetch(url, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: 'pages/a.md', fields: { title: 'A' } }) })).json(), `${preview}${DRAFT_PATH}`);
        return of;
      };
      const tell = (of, path) => page.evaluate(([to, type, latest]) => document.getElementById('frame').contentWindow.postMessage({ type, to, ...latest }, '*'), [`${preview}${path}`, LATEST_MESSAGE, of]);
      const times = (path) => asked.filter((one) => one === path).length;

      test('drawn before the last draft was answered is drawn again, once, at the scroll it had, and one that shows that draft is left as it is', async () => {
        shows = 'first';
        await open('/drawn/');
        await frame().locator('main').waitFor();
        await inFrame(() => window.scrollTo(0, 600));
        await tell(await answered('first'), '/drawn/');
        await settled();
        assert.equal(times('/drawn/'), 1, 'it shows that already');
        const from = errors.length;
        const latest = await answered('second');
        await tell(latest, '/drawn/');
        await frame().locator('h1', { hasText: 'Drawn 2' }).waitFor();
        await frame().locator('main').waitFor();
        // As the pane tells each page that says it is there.
        await tell(latest, '/drawn/');
        await settled();
        await settled();
        assert.equal(times('/drawn/'), 2, 'and no more');
        assert.equal(await inFrame(() => window.scrollY), 600);
        assert.deepEqual(await told(), []);
        assert.deepEqual(errors.slice(from), [], 'nothing left unhandled');
      });

      test('that comes back as it was goes round in no reloads, however often it is told', async () => {
        shows = 'first';
        await open('/work/');
        const latest = await answered('second');
        // As where a copy of the page is answered in its place.
        shows = 'first';
        for (let time = 0; time < 4; time += 1) {
          await tell(latest, '/work/');
          await settled();
        }
        assert.equal(times('/work/'), 2);
      });

      test('goes where its pane has sent it, though it is told on the way of the draft the page there is to show', async () => {
        shows = 'first';
        await open('/held/?at=old');
        sheetGoes = Promise.resolve();
        const heard = new Promise((resolve) => {
          newAsked = resolve;
        });
        let letGo;
        newGoes = new Promise((resolve) => {
          letGo = resolve;
        });
        const from = errors.length;
        let latest;
        try {
          await page.evaluate(([to, type]) => {
            const sent = document.getElementById('frame');
            sent.src = to;
            sent.contentWindow.postMessage({ type, to }, '*');
          }, [`${preview}/held/?at=new`, LEAVING_MESSAGE]);
          await heard;
          // The page at the new address is of the files before.
          latest = await answered('second');
          await tell(latest, '/held/?at=new');
          await inFrame(() => location.reload());
          await tell(latest, '/held/?at=new');
          await settled();
          assert.equal(times('/held/'), 2, 'the page it leaves is not drawn again');
        } finally {
          letGo();
        }
        await until('the page at the new address', async () => await inFrame(() => location.search).catch(() => null) === '?at=new', { within: 10_000, every: 50 });
        newGoes = Promise.resolve();
        await frame().locator('h1', { hasText: 'Held 2' }).waitFor();
        await tell(latest, '/held/?at=new');
        await frame().locator('h1', { hasText: 'Held 3' }).waitFor();
        await tell(latest, '/held/?at=new');
        await settled();
        await settled();
        assert.equal(times('/held/'), 3, 'and the page there is drawn again once');
        assert.equal(await inFrame(() => location.search), '?at=new');
        assert.deepEqual(errors.slice(from), [], 'nothing left unhandled');
      });

      test('stays when a reload would redirect, and follows nothing', async () => {
        await open();
        moved = true;
        await inFrame(() => location.reload());
        await settled();
        await stayed();
        assert.equal(asked.includes('/other/'), false);
        assert.deepEqual(await told(), []);
      });

      test('stays empty when the first thing a frame is asked for redirects', async () => {
        await page.goto(`${adminOrigin}/`);
        asked = [];
        await page.evaluate((src) => {
          document.getElementById('frame').src = src;
        }, `${preview}/moved/`);
        await settled();
        assert.equal(asked.includes('/moved/'), true);
        assert.equal(asked.includes('/other/'), false);
        assert.equal(await frame().locator('h1').count(), 0);
      });

      test('in a tab of its own goes wherever it is sent, as there is no pane to keep', async () => {
        const tab = await page.context().newPage();
        try {
          await tab.goto(`${preview}/work/`);
          await tab.locator('#link').click();
          await tab.waitForURL(`${preview}/other/`);
          await tab.goto(`${preview}/moved/`);
          assert.equal(tab.url(), `${preview}/other/`);
        } finally {
          await tab.close();
        }
      });
    });
  }
});
