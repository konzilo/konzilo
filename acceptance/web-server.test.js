// The public host's web server with the Markdown alternates of a release (ADR 0047): real Caddy of
// the pinned build, with the core's own Caddyfile, serving releases as the host makes them, from
// a build's pages, its `_markdown` and the rules a build gives. The site's admin path leads to the
// editor's address, at the root and under each language's prefix (ADR 0093). A page with an alternate links it
// and the files its row has on, varies by Accept, and answers with the alternate where the request
// prefers Markdown, by the dev server's rule, prefersMarkdown(); a publish that adds or removes an
// alternate needs no reload. A visitor's request it passes on to a server of the core's own reaches
// it, though that server's connection stood idle as long as Node's own idle timeout (ADR 0044). One
// container, without Compose, and one beside it for that server, each removed by its name.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { takeTurn } from '../scripts/turn.js';
import { prefersMarkdown } from '../src/astro/markdown-alternates.js';
import { releases } from '../src/build/release.js';
import { markdownMarks, releaseDocuments, webRules } from '../src/build/web-server.js';
import { headersFile } from '../src/astro/security-headers.js';
import { DOCUMENT_HEADERS, documentTypeHeaders } from '../src/format/documents.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The machine's one turn, before anything starts, where the run has none (scripts/turn.js).
await takeTurn();

const pinned = (key) => execFileSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).trim();
const IMAGE = `caddy:${pinned('CADDY')}-alpine@sha256:${pinned('CADDY_DIGEST')}`;
const NODE_IMAGE = `node:${pinned('NODE_RELEASE')}-bookworm-slim@sha256:${pinned('NODE_DIGEST')}`;
const ORIGIN = 'https://www.example.com';
const NAME = `konzilo-web-server-${process.pid}`;
// The editor's address, as Compose gives the web server it.
const ADMIN_ORIGIN = 'http://localhost:9001';

// A stand-in for `visitors`, the service's role behind the public host, made by the core's own
// proxiedServer(), whose module this test reads and hands it, so that a change to it runs this
// test again (src/proxied-server.js), in the web server's network: it answers every request
// 204, and is busy for a moment around the time Node's own idle timeout, createServer()'s
// default, would end the connection a request with `first` came on, as a server is now and then.
// A request that comes in that moment waits in the connection, unread: a server that ends the
// connection at the moment's end, idle as it has read nothing, throws it away, and the web server,
// which sent it, answers it 502. Each answer says whether its request waited so.
const STAND_IN_PORT = 4200;
const BUSY_BEFORE = 100;
const PROXIED_SERVER = `data:text/javascript,${encodeURIComponent(readFileSync(join(core, 'src/proxied-server.js'), 'utf8'))}`;
const STAND_IN = `
import { Server } from 'node:http';
import { proxiedServer } from ${JSON.stringify(PROXIED_SERVER)};
const plain = new Server();
const idle = plain.keepAliveTimeout + (plain.keepAliveTimeoutBuffer ?? 0);
let ended = null;
proxiedServer({}, (request, response) => {
  const at = performance.now();
  const waited = ended !== null && at >= ended && at - ended < 20;
  request.resume();
  request.on('end', () => {
    if (new URL(request.url, 'http://stand-in').searchParams.has('first')) {
      ended = null;
      response.on('finish', () => setTimeout(() => setImmediate(() => {
        const until = performance.now() + ${2 * BUSY_BEFORE};
        while (performance.now() < until);
        ended = performance.now();
      }), idle - ${BUSY_BEFORE}));
    }
    response.writeHead(204, { 'X-Waited': String(waited) }).end();
  });
}).listen(${STAND_IN_PORT}, '127.0.0.1', () => console.log(JSON.stringify({ idle })));
`;

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

// A build's pages, by their paths, and its `_markdown`: the start page and two pages with an
// alternate, one at an address beyond ASCII, a page at /index/, and a page with none.
const page = (words) => `<!doctype html><html><head><title>${words}</title></head><body><main>${words}</main></body></html>\n`;
const BUILT = {
  'index.html': page('The start page'),
  'index.md': '# The start page\n',
  'about/index.html': page('About'),
  'about.md': '# About\n',
  'index/index.html': page('An index'),
  'index/index.md': '# An index\n',
  'öppet/index.html': page('Öppet'),
  'öppet.md': '# Öppet\n',
  'notes/jotting/index.html': page('A jotting'),
  'notes/jotting.md': '# A jotting\n',
  'llms.txt': '# The site\n',
  'llms-full.txt': '# The site\n',
  '404.html': page('Not found'),
};
const LIST = '/ /index.md /llms.txt /llms-full.txt\n/about/ /about.md /llms.txt\n/index/ /index/index.md /llms-full.txt\n/%C3%B6ppet/ /%C3%B6ppet.md\n';

const ALTERNATE = (address) => `<${ORIGIN}${address}>; rel="alternate"; type="text/markdown"`;
const LLMS = `<${ORIGIN}/llms.txt>; rel="related"; type="text/plain"`;
const LLMS_FULL = `<${ORIGIN}/llms-full.txt>; rel="related"; type="text/plain"`;
const CANONICAL = (address) => `<${ORIGIN}${address}>; rel="canonical"`;

// Headers built from ranges of these, seeded, so that each run asks the same.
function acceptHeaders(count) {
  let seed = 47;
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const types = ['text/markdown', 'text/x-markdown', 'text/html', 'application/xhtml+xml', 'text/*', 'application/*', '*/*', 'TEXT/Markdown', 'Text/HTML', 'text/plain', 'q', ''];
  const parameters = ['q=0.5', 'q=1', 'q=0', 'q=1.0', 'q=0.123', 'q=0.1234', 'q=1.5', 'q', 'q =0.3', 'q= 0.7', 'Q=0.9', 'level=1', 'q=.5', 'q=0.', 'q=1.', 'q=0.9 x', 'q==1', 'qq=1', 'q=1.000', 'q\t=\t0.2'];
  const space = () => pick(['', ' ', '  ', '\t']);
  return Array.from({ length: count }, () => {
    const ranges = Array.from({ length: random() < 0.1 ? 30 + Math.floor(random() * 6) : 1 + Math.floor(random() * 5) }, () => {
      const range = space() + pick(types) + space();
      return range + Array.from({ length: Math.floor(random() * 3) }, () => `;${space()}${pick(parameters)}${space()}`).join('');
    });
    return ranges.join(',').trim();
  });
}

describe('the public host\'s web server', () => {
  let folder;
  let live;
  let site;
  let editor;
  let count = 0;

  // A release made of a build's files, as the builder makes it (src/build/build.js), and then made
  // what the web server serves, in a volume of Docker's, as in Compose: a folder this machine
  // shares with a container shows a link replaced by a rename late, if at all.
  // `documents`: its `_documents`, with `headers` and `redirects`, its `_headers` and `_redirects`;
  // `adminPaths`: the addresses of the site's admin path, as the builder hands them over.
  const publish = (files, list, { headers = '', redirects = '', documents = '', adminPaths = [] } = {}) => {
    const built = join(folder, `built-${(count += 1)}`);
    for (const [path, contents] of Object.entries({ ...files, _markdown: list })) {
      mkdirSync(dirname(join(built, path)), { recursive: true });
      writeFileSync(join(built, path), contents);
    }
    const holds = (path) => statSync(join(built, path), { throwIfNoEntry: false })?.isFile() === true;
    const name = `release-${count}`;
    const listed = releaseDocuments(documents, holds);
    live.publish(built, name, webRules({ origin: ORIGIN, headers, redirects, documents: listed, adminPaths }), markdownMarks(list, holds), { documents: listed });
    execFileSync('docker', ['exec', NAME, 'mkdir', '-p', '/srv/site/releases', '/srv/site/by-rules'], { stdio: 'pipe' });
    execFileSync('docker', ['cp', join(folder, 'site/releases', name), `${NAME}:/srv/site/releases/${name}`], { stdio: 'pipe' });
    // The link by which its rules name its pages, as the release made it, before `current`.
    const key = readdirSync(join(folder, 'site/by-rules')).find((one) => readlinkSync(join(folder, 'site/by-rules', one)) === join('..', 'releases', name));
    execFileSync('docker', ['exec', NAME, 'ln', '-sfn', `../releases/${name}`, `/srv/site/by-rules/${key}`], { stdio: 'pipe' });
    execFileSync('docker', ['exec', NAME, 'ln', '-sfn', `releases/${name}`, '/srv/site/current'], { stdio: 'pipe' });
  };

  before(async () => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-web-server-')));
    mkdirSync(join(folder, 'site'));
    live = releases(join(folder, 'site'));
    const port = await freePort();
    site = `http://127.0.0.1:${port}`;
    const adminPort = await freePort();
    editor = `http://127.0.0.1:${adminPort}`;
    // The visitors' kinds at a stand-in in the web server's own network, below.
    const ports = [...['SITE', 'ADMIN', 'GIT', 'PREVIEW'].flatMap((host, at) => ['--env', `KONZILO_PORT_${host}=${at === 0 ? port : 9000 + at}`]), '--env', `KONZILO_ADMIN_ORIGIN=${ADMIN_ORIGIN}`, '--env', `KONZILO_PEER_VISITORS=http://127.0.0.1:${STAND_IN_PORT}`];
    execFileSync('docker', ['run', '--detach', '--rm', '--name', NAME, '--publish', `127.0.0.1:${port}:${port}`, '--publish', `127.0.0.1:${adminPort}:9001`, ...ports,
      '--volume', `${NAME}:/srv/site`, '--volume', `${join(core, 'compose/web/Caddyfile')}:/etc/caddy/Caddyfile:ro`,
      IMAGE, 'caddy', 'run', '--config', '/etc/caddy/Caddyfile', '--adapter', 'caddyfile', '--watch'], { stdio: 'pipe' });
    publish(BUILT, LIST);
    // Once it has taken the release's rules, which it looks for each second.
    const deadline = Date.now() + 60_000;
    for (;;) {
      try {
        if ((await fetch(`${site}/`)).headers.has('link')) break;
      } catch {
        // Not answering yet.
      }
      if (Date.now() > deadline) throw new Error(`the web server did not answer:\n${spawnSync('docker', ['logs', NAME], { encoding: 'utf8' }).stderr}`);
      await new Promise((go) => setTimeout(go, 250));
    }
  });

  after(() => {
    spawnSync('docker', ['rm', '--force', NAME], { stdio: 'ignore' });
    spawnSync('docker', ['volume', 'rm', NAME], { stdio: 'ignore' });
    rmSync(folder, { recursive: true, force: true });
  });

  // The web server closes each kept connection that waits for a request as it reloads, as it takes
  // a release's rules. A request that goes out on one just then gets no answer, and a browser sends
  // it again on a new connection, as this does. One that fails on a new connection, or once its
  // answer has begun, it does not send again, and neither does this.
  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (error.cause?.code !== 'UND_ERR_SOCKET' || !(error.cause.socket?.bytesRead > 0)) throw error;
      return fetch(url, init);
    }
  };

  // An answer's type, its Link values, the fields it varies by and its text.
  const asked = async (address, { accept, method = 'GET' } = {}) => {
    const response = await get(`${site}${address}`, { method, headers: accept === undefined ? {} : { accept }, redirect: 'manual' });
    const links = response.headers.get('link')?.split(/, (?=<)/) ?? [];
    const varies = response.headers.get('vary')?.split(/,\s*/) ?? [];
    return { status: response.status, type: response.headers.get('content-type'), links, varies, text: await response.text() };
  };
  // Once the web server has taken a release's rules, by which it finds the release's pages: `there()`, asked again and again,
  // gives whether it has.
  const taken = async (there) => {
    const deadline = Date.now() + 30_000;
    while (!await there()) {
      assert.ok(Date.now() < deadline, 'the web server did not take the release');
      await new Promise((go) => setTimeout(go, 250));
    }
  };
  const reloads = () => (spawnSync('docker', ['logs', NAME], { encoding: 'utf8' }).stderr.match(/config file changed; reloading/g) ?? []).length;

  test('links a page\'s alternate, then the files its row has on, varies by Accept, and links the page from its alternate', async () => {
    for (const [address, links] of [
      ['/', [ALTERNATE('/index.md'), LLMS, LLMS_FULL]],
      ['/about/', [ALTERNATE('/about.md'), LLMS]],
      ['/about/?from=a-link', [ALTERNATE('/about.md'), LLMS]],
      ['/index/', [ALTERNATE('/index/index.md'), LLMS_FULL]],
      ['/%C3%B6ppet/', [ALTERNATE('/%C3%B6ppet.md')]],
    ]) {
      const answer = await asked(address);
      assert.deepEqual([answer.status, answer.type, answer.links], [200, 'text/html; charset=utf-8', links], address);
      assert.ok(answer.varies.includes('Accept'), address);
      assert.deepEqual((await asked(address, { method: 'HEAD' })).links, links, `${address}, asked with HEAD`);
    }
    for (const [address, page, text] of [['/about.md', '/about/', '# About\n'], ['/index.md', '/', '# The start page\n'], ['/index/index.md', '/index/', '# An index\n'], ['/%C3%B6ppet.md', '/%C3%B6ppet/', '# Öppet\n']]) {
      const answer = await asked(address);
      assert.deepEqual([answer.status, answer.type, answer.links, answer.text], [200, 'text/markdown; charset=utf-8', [CANONICAL(page)], text], address);
      assert.ok(!answer.varies.includes('Accept'), address);
    }
  });

  test('answers a page\'s own address with its alternate only where the request prefers Markdown', async () => {
    const ranges = (count) => [...Array.from({ length: count - 1 }, () => 'text/plain;q=0.1'), 'text/markdown'].join(',');
    for (const [accept, markdown] of [
      ['text/markdown', true],
      ['text/x-markdown', true],
      ['text/html;q=0.8, text/markdown;q=0.9', true],
      [ranges(32), true],
      ['text/html, text/markdown', false],
      ['*/*', false],
      [ranges(33), false],
      [`text/markdown;x=${'a'.repeat(1025 - 'text/markdown;x='.length)}`, false],
      ['text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', false],
      [undefined, false],
    ]) {
      const answer = await asked('/about/', { accept });
      assert.equal(answer.status, 200, accept);
      assert.equal(answer.type, markdown ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8', accept);
      assert.deepEqual(answer.links, markdown ? [CANONICAL('/about/')] : [ALTERNATE('/about.md'), LLMS], accept);
      assert.ok(answer.varies.includes('Accept'), accept);
      if (markdown) assert.equal(answer.text, '# About\n', accept);
    }
    const head = await asked('/', { accept: 'text/markdown', method: 'HEAD' });
    assert.deepEqual([head.status, head.type, head.links, head.text], [200, 'text/markdown; charset=utf-8', [CANONICAL('/')], '']);
  });

  test('weighs every header as the dev server does', async () => {
    const differ = [];
    let markdown = 0;
    for (const accept of acceptHeaders(600)) {
      const answer = await asked('/about/', { accept });
      const caddy = answer.type.startsWith('text/markdown');
      if (caddy) markdown += 1;
      if (caddy !== prefersMarkdown(accept)) differ.push(accept);
    }
    assert.deepEqual(differ, []);
    assert.ok(markdown > 50, `${markdown} of them prefer Markdown`);
  });

  test('gives a page without an alternate none of it, nor an address no page has', async () => {
    for (const accept of [undefined, 'text/markdown']) {
      const answer = await asked('/notes/jotting/', { accept });
      assert.deepEqual([answer.status, answer.type, answer.links], [200, 'text/html; charset=utf-8', []], accept);
      assert.ok(!answer.varies.includes('Accept'), accept);
    }
    // A Markdown file of the release that is no alternate is a file, linking nothing.
    assert.deepEqual((await asked('/notes/jotting.md')).links, []);
    const missing = await asked('/missing/', { accept: 'text/markdown' });
    assert.deepEqual([missing.status, missing.links], [404, []]);
    assert.ok(!missing.varies.includes('Accept'));
    assert.deepEqual((await asked('/llms.txt')).links, []);
  });

  test('changes its answers with a publish that adds or removes an alternate, without a reload', async () => {
    const before = reloads();
    publish(BUILT, '/ /index.md /llms.txt /llms-full.txt\n/notes/jotting/ /notes/jotting.md /llms.txt\n');
    assert.deepEqual((await asked('/notes/jotting/')).links, [ALTERNATE('/notes/jotting.md'), LLMS]);
    assert.equal((await asked('/notes/jotting/', { accept: 'text/markdown' })).text, '# A jotting\n');
    const about = await asked('/about/', { accept: 'text/markdown' });
    assert.deepEqual([about.type, about.links], ['text/html; charset=utf-8', []]);
    assert.deepEqual((await asked('/about.md')).links, []);
    // The web server looks for a change of its configuration each second.
    await new Promise((go) => setTimeout(go, 3000));
    assert.equal(reloads(), before);
  });

  // The web server takes a release's rules a second or two after `current` has moved: its rules
  // name its own pages (src/build/release.js), so that a page moved and the rule that leads to it
  // go live together, and no request meets the new pages with the rules before.
  test('takes a release\'s pages and its rules together, never one without the other', async () => {
    const rest = Object.fromEntries(Object.entries(BUILT).filter(([path]) => !path.startsWith('notes/jotting')));
    publish({ ...rest, 'notes/renamed/index.html': BUILT['notes/jotting/index.html'] }, LIST, { redirects: '/notes/jotting/ /notes/renamed/ 301\n' });
    const deadline = Date.now() + 30_000;
    for (;;) {
      const renamed = (await asked('/notes/renamed/')).status;
      const old = (await asked('/notes/jotting/')).status;
      assert.notDeepEqual([renamed, old], [200, 404], 'the new pages with the rules before');
      if (renamed === 200 && old === 301) break;
      assert.ok(Date.now() < deadline, `the web server did not take the release: ${renamed}, ${old}`);
      await new Promise((go) => setTimeout(go, 20));
    }
  });

  // ADR 0051: a release's documents, each with its section's headers in place of the pages' it
  // names, and its hash as a strong ETag, which file_server compares a conditional request with.
  // A document's old address leads to it, one no longer named answers 410, and one never named
  // 404, none of them with a document's headers.
  describe('with documents', () => {
    const REPORT = '%PDF-1.7\nThe annual report.\n%%EOF\n';
    const CORRECTED = '%PDF-1.7\nThe annual report, corrected.\n%%EOF\n';
    const CHART = '\x89PNG\r\n\x1a\nA price chart.';
    const HASH = 'a1'.repeat(32);
    const NEW_HASH = 'b2'.repeat(32);
    const CHART_HASH = 'c3'.repeat(32);
    const PAGE_POLICY = "default-src 'self'; frame-ancestors 'self'";
    const HEADERS = headersFile([['X-Content-Type-Options', 'nosniff'], ['Content-Security-Policy', PAGE_POLICY], ['X-Frame-Options', 'SAMEORIGIN'], ['Referrer-Policy', 'strict-origin-when-cross-origin']], [DOCUMENT_HEADERS, documentTypeHeaders('pdf'), documentTypeHeaders('png')]);
    const REDIRECTS = '/documents/annual-report-2026.pdf /documents/annual-report.pdf 301\n/documents/withdrawn.pdf 410\n';
    const released = (report, hash) => publish({ ...BUILT, 'documents/annual-report.pdf': report, 'documents/price-chart.png': CHART }, LIST, { headers: HEADERS, redirects: REDIRECTS, documents: `/documents/annual-report.pdf ${hash}\n/documents/price-chart.png ${CHART_HASH}\n` });
    // Once the web server has taken the release's rules, which give the document this ETag.
    const taken = async (hash) => {
      const deadline = Date.now() + 30_000;
      while ((await get(`${site}/documents/annual-report.pdf`).catch(() => null))?.headers.get('etag') !== `"${hash}"`) {
        assert.ok(Date.now() < deadline, `the web server did not take the ETag ${hash}`);
        await new Promise((go) => setTimeout(go, 250));
      }
    };

    before(async () => {
      released(REPORT, HASH);
      await taken(HASH);
    });

    test('serves a document with its own headers, the pages\' it does not name, and its ETag, and the pages keep theirs', async () => {
      const response = await get(`${site}/documents/annual-report.pdf`);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), REPORT);
      for (const [name, value] of DOCUMENT_HEADERS.headers) assert.equal(response.headers.get(name), value.replace(':splat', 'annual-report.pdf'), name);
      assert.equal(response.headers.get('Content-Type'), 'application/pdf');
      assert.equal(response.headers.get('ETag'), `"${HASH}"`);
      assert.equal(response.headers.get('X-Frame-Options'), 'SAMEORIGIN');
      assert.equal(response.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
      const page = await get(`${site}/about/`);
      assert.equal(page.headers.get('Content-Security-Policy'), PAGE_POLICY);
      assert.equal(page.headers.get('Content-Disposition'), null);
      assert.notEqual(page.headers.get('ETag'), `"${HASH}"`);
    });

    test('serves an image document with its own type and every other document header', async () => {
      const response = await get(`${site}/documents/price-chart.png`);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), CHART);
      assert.equal(response.headers.get('Content-Type'), 'image/png');
      for (const [name, value] of DOCUMENT_HEADERS.headers) assert.equal(response.headers.get(name), value.replace(':splat', 'price-chart.png'), name);
      assert.equal(response.headers.get('ETag'), `"${CHART_HASH}"`);
      assert.equal((await get(`${site}/documents/price-chart.png`, { headers: { 'If-None-Match': `"${CHART_HASH}"` } })).status, 304);
    });

    test('answers a request that has its ETag 304, and one with another the document', async () => {
      const again = await get(`${site}/documents/annual-report.pdf`, { headers: { 'If-None-Match': `"${HASH}"` } });
      assert.equal(again.status, 304);
      assert.equal(again.headers.get('ETag'), `"${HASH}"`);
      const other = await get(`${site}/documents/annual-report.pdf`, { headers: { 'If-None-Match': '"something-else"' } });
      assert.equal(other.status, 200);
    });

    test('answers an old address 301, one no longer named 410 and one never named 404, as pages, not documents', async () => {
      const moved = await get(`${site}/documents/annual-report-2026.pdf`, { redirect: 'manual' });
      assert.deepEqual([moved.status, moved.headers.get('Location')], [301, '/documents/annual-report.pdf']);
      for (const [address, status] of [['/documents/withdrawn.pdf', 410], ['/documents/never.pdf', 404]]) {
        const answer = await get(`${site}${address}`);
        assert.equal(answer.status, status, address);
        assert.match(answer.headers.get('Content-Type'), /^text\/html/, address);
        assert.equal(answer.headers.get('Content-Security-Policy'), PAGE_POLICY, address);
        assert.equal(answer.headers.get('Content-Disposition'), null, address);
      }
    });

    test('keeps a corrected document\'s address and changes its ETag, so that a cached copy is never shown', async () => {
      released(CORRECTED, NEW_HASH);
      await taken(NEW_HASH);
      const response = await get(`${site}/documents/annual-report.pdf`, { headers: { 'If-None-Match': `"${HASH}"` } });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), CORRECTED);
      assert.equal((await get(`${site}/documents/annual-report.pdf`, { headers: { 'If-None-Match': `"${NEW_HASH}"` } })).status, 304);
    });
  });
  // ADR 0036: a pattern is held against the path as the browser sent it, and its groups are handed over so; where none
  // answers it so, against the path with its percent signs read. It answers last, also after what is gone.
  test('leads by a redirect pattern as the browser sent the address', async () => {
    publish(BUILT, LIST, { redirects: ['/old/gone/ 410', '/old/list?page=2 410', '^/old/(.*)$ /new/$1 301', '^/g%C3%A4st/([^/]+)/$ /$1/ 302', '^/room\\s(\\d+)$ /rooms/$1 301', '^/shut(.*)$ 410', ''].join('\n') });
    const answer = async (address) => {
      const response = await get(`${site}${address}`, { redirect: 'manual' });
      await response.arrayBuffer();
      return [response.status, response.headers.get('location')];
    };
    const deadline = Date.now() + 30_000;
    while ((await answer('/old/about/'))[1] !== '/new/about/') {
      assert.ok(Date.now() < deadline, 'the web server did not take the release');
      await new Promise((go) => setTimeout(go, 250));
    }
    for (const sent of ['x%20y', 'r%C3%A4v/', 'r%c3%a4v/', 'r%E4v', 'a%3Fb', 'a%2Fb', 'a%23b', '100%25', 'a%3Fb?c=%20d']) assert.deepEqual(await answer(`/old/${sent}`), [301, `/new/${sent}`], sent);
    assert.deepEqual(await answer('/g%C3%A4st/anna%20b/?from=a-link'), [302, '/anna%20b/?from=a-link']);
    assert.deepEqual(await answer('/room%2012'), [301, '/rooms/12']);
    for (const address of ['/old/gone/', '/old/list?page=2', '/shut%20down']) assert.deepEqual(await answer(address), [410, null], address);
  });

  // ADR 0034, ADR 0036: a pattern answers last, below every file of the release and the reserved prefix; the first in the
  // list that matches the path, as it was sent or read, answers; and a visitor's query goes before the target's place on
  // the page.
  test('answers by a redirect pattern where nothing else is, the first in the list that matches, and puts the query before the place on the page', async () => {
    publish({ ...BUILT, 'news/index.rss': '<rss/>', '_konzilo/consent/x.js': '1' }, LIST, { redirects: ['/to/place/ /about/#prices 301', '^/room\\s(\\d+)$ /rooms/$1#beds 301', '^/(.*)$ /all/$1 302', ''].join('\n') });
    const answer = async (address) => {
      const response = await get(`${site}${address}`, { redirect: 'manual' });
      await response.arrayBuffer();
      return [response.status, response.headers.get('location')];
    };
    await taken(async () => (await answer('/room%2012'))[1] === '/rooms/12#beds');
    assert.deepEqual(await answer('/room%2012?from=a-link'), [301, '/rooms/12?from=a-link#beds']);
    assert.deepEqual(await answer('/to/place?from=a-link'), [301, '/about/?from=a-link#prices']);
    for (const address of ['/room%20twelve', '/old/about/', '/notes/']) assert.deepEqual(await answer(address), [302, `/all${address}`], address);
    for (const address of ['/', '/about/', '/%C3%B6ppet/', '/llms.txt', '/news/', '/_konzilo/consent/x.js']) assert.deepEqual(await answer(address), [200, null], address);
    assert.deepEqual(await answer('/about'), [308, '/about/']);
    assert.equal((await asked('/about/', { accept: 'text/markdown' })).text, '# About\n');
    assert.equal((await answer('/_konzilo/forms/contact'))[1], null);
  });

  // ADR 0036: a pattern leads a visitor where its groups say, but to no other host, which a browser reads in an address
  // that begins with two slashes, `/\` or a slash, a tab and a slash.
  test('leads nobody to another host by what a redirect pattern\'s groups matched', async () => {
    publish(BUILT, LIST, { redirects: '^/old/(.*)$ /$1 301\n' });
    const answer = async (address) => {
      const response = await get(`${site}${address}`, { redirect: 'manual' });
      await response.arrayBuffer();
      return [response.status, response.headers.get('location')];
    };
    const deadline = Date.now() + 30_000;
    while ((await answer('/old/about/'))[1] !== '/about/') {
      assert.ok(Date.now() < deadline, 'the web server did not take the release');
      await new Promise((go) => setTimeout(go, 250));
    }
    assert.deepEqual(await answer('/old/about/?from=a-link'), [301, '/about/?from=a-link']);
    for (const address of ['/old//other.example/', '/old//other.example/?from=a-link', '/old/%2Fother.example/', '/old/%5Cother.example/', '/old/%09/other.example/']) assert.deepEqual(await answer(address), [404, null], address);
  });

  // What a browser and the file server may read apart finds nothing, whatever stands at the address each of them makes of it,
  // and no answer leads on from it.
  test('finds nothing at an address with a control character, a part that is . or .., or a \\ first, and leads nowhere from it', async () => {
    publish({ ...BUILT, '_konzilo/form-not-sent.html': page('Not sent') }, LIST);
    execFileSync('docker', ['exec', NAME, 'sh', '-c', 'mkdir -p /srv/admin && echo "<title>The editor</title>" > /srv/admin/index.html'], { stdio: 'pipe' });
    await taken(async () => (await asked('/_konzilo/forms/contact')).text.includes('Not sent'));
    const up = '%2e%2e%2f%2e%2e%2f%2e%2e';
    const before = ['/%09/x', '/%0a/x', '/%5Cx', '//%5Cx', '/%5Cx/%25zz', '/about/x/%2e%2e%2f%5Cx%3F'];
    const answered = async (host, address) => {
      const response = await get(`${host}${address}`, { redirect: 'manual' });
      await response.arrayBuffer();
      return [response.status, response.headers.get('location')];
    };
    const other = [];
    for (const [host, expected, ends] of [
      [site, [404, 502], [`/${up}`, `/${up}%2fabout`, `/${up}%2fllms.txt/`, '/404.html/', `/${up}/_konzilo/forms/form-not-sent.html/`]],
      [editor, [200], ['/index.html/', `/${up}%2findex.html/`, `/${up}`]],
    ]) {
      for (const address of before.flatMap((one) => ends.map((end) => `${one}${end}`))) {
        const [status, location] = await answered(host, address);
        if (location !== null || !expected.includes(status)) other.push([host === site ? 'the site' : 'the editor', address, status, location]);
      }
    }
    assert.deepEqual(other, []);
  });

  test('answers each address a site honestly has, whatever letters, dots, spaces and signs it is written with', async () => {
    const files = ['.well-known/security.txt', '.well-known/apple-app-site-association', 'files/\u00c5r 2026 \u2013 rapport (1).pdf', 'files/a..b.png', 'files/..png', 'files/odd\\name.png', 'files/50% off.png', 'files/~it\'s & so; on, @home=1.png'];
    const folders = ['\u6771\u4eac/i dag', 'a..b', '...', '..x', 'x..', '.well-known/x'];
    publish({ ...BUILT, ...Object.fromEntries([...files.map((path) => [path, path]), ...folders.map((path) => [`${path}/index.html`, page(path)])]) }, LIST);
    await taken(async () => (await asked('/.../')).status === 200);
    const sent = (path) => `/${path.split('/').map(encodeURIComponent).join('/')}`;
    for (const path of files) assert.equal((await asked(sent(path))).status, 200, path);
    for (const path of folders) {
      assert.equal((await asked(`${sent(path)}/`)).status, 200, path);
      const response = await get(`${site}${sent(path)}?q=..%5C../x`, { redirect: 'manual' });
      // The web server writes the hexadecimal digits of a percent sign in lowercase.
      assert.deepEqual([response.status, decodeURI(response.headers.get('location'))], [308, decodeURI(`${sent(path)}/?q=..%5C../x`)], path);
    }
    assert.equal((await asked('/files/a..c.png')).status, 404);
  });

  // An old site's address may hold what no page's does, such as a `\\`, or `..` in its query, and its rule answers it.
  test('answers a rule for an old site\'s address, whatever the address holds', async () => {
    publish(BUILT, LIST, { redirects: ['/images%5Clogo.gif /about/ 301', '/images%5Cgone.gif 410', '/show.asp?page=..%5C..%5Cnews /about/ 301', '/show.asp?page=../../old 410', '^/was/(.*)$ /$1 301', ''].join('\n') });
    const answer = async (address) => {
      const response = await get(`${site}${address}`, { redirect: 'manual' });
      await response.arrayBuffer();
      return [response.status, response.headers.get('location')];
    };
    await taken(async () => (await answer('/was/about/'))[1] === '/about/');
    for (const address of ['/images%5Clogo.gif', '/show.asp?page=..%5C..%5Cnews']) assert.deepEqual(await answer(address), [301, '/about/'], address);
    for (const address of ['/images%5Cgone.gif', '/show.asp?page=../../old']) assert.deepEqual(await answer(address), [410, null], address);
  });

  // ADR 0093: the site's admin path, from the release's rules, before the release's own redirects.
  describe('with the site\'s admin path', () => {
    const answer = async (address) => {
      const response = await get(`${site}${address}`, { redirect: 'manual' });
      await response.arrayBuffer();
      return { status: response.status, location: response.headers.get('location'), cache: response.headers.get('cache-control') };
    };
    // A release with the admin path at `paths`, once the web server has taken its rules, which
    // `taken(answer)` tells of the answer at `address`.
    const released = async (paths, address, taken) => {
      publish(BUILT, LIST, { adminPaths: paths, redirects: '^/a(.*)$ /landed$1 301\n' });
      const deadline = Date.now() + 30_000;
      for (;;) {
        if (taken(await answer(address))) return;
        assert.ok(Date.now() < deadline, 'the web server did not take the release');
        await new Promise((go) => setTimeout(go, 250));
      }
    };
    const toEditor = { status: 302, location: `${ADMIN_ORIGIN}/`, cache: 'no-store' };

    test('leads the path to the editor with 302, kept by no cache, at the root and under each prefix, with and without its last slash, before any rule', async () => {
      await released(['/admin', '/sv/admin', '/en/admin'], '/admin', (one) => one.status === 302);
      for (const address of ['/admin', '/admin/', '/sv/admin', '/sv/admin/', '/en/admin', '/admin?from=a-link']) assert.deepEqual(await answer(address), toEditor, address);
    });

    test('answers an address below it, or in another case, as any address', async () => {
      assert.equal((await answer('/admin/anything')).status, 301, 'the release\'s pattern, which nothing holds before it');
      assert.equal((await answer('/admin/anything')).location, '/landeddmin/anything');
      for (const address of ['/sv/admin/anything/', '/Admin', '/de/admin']) assert.equal((await answer(address)).status, 404, address);
    });

    test('answers another path a site names, and /admin as any address', async () => {
      await released(['/editor'], '/editor', (one) => one.status === 302);
      assert.deepEqual(await answer('/editor/'), toEditor);
      assert.equal((await answer('/admin')).status, 301, 'the release\'s pattern');
    });

    test('leads nothing to the editor where the site has switched it off', async () => {
      await released([], '/editor', (one) => one.status !== 302);
      assert.equal((await answer('/editor')).status, 404);
      assert.equal((await answer('/admin')).location, '/landeddmin');
    });
  });

  // ADR 0044: the web server alone ever closes an idle connection to a server of the core's own.
  describe('with a server of the core\'s own behind it', () => {
    const SERVICE = `${NAME}-visitors`;
    let idle;

    before(async () => {
      execFileSync('docker', ['run', '--detach', '--rm', '--name', SERVICE, '--network', `container:${NAME}`, '--user', 'node', NODE_IMAGE, 'node', '--input-type=module', '--eval', STAND_IN], { stdio: 'pipe' });
      const deadline = Date.now() + 30_000;
      while (idle === undefined) {
        const said = spawnSync('docker', ['logs', SERVICE], { encoding: 'utf8' });
        const line = said.stdout.split('\n').find((one) => one.startsWith('{'));
        if (line) idle = JSON.parse(line).idle;
        else if (Date.now() > deadline) throw new Error(`the stand-in did not start:\n${said.stdout}${said.stderr}`);
        else await new Promise((go) => setTimeout(go, 100));
      }
    });

    after(() => spawnSync('docker', ['rm', '--force', SERVICE], { stdio: 'ignore' }));

    test('passes on a visitor\'s POST that comes as Node\'s own idle timeout would end the connection, and the server answers it, not the web server with 502', async () => {
      const send = (query) => fetch(`${site}/_konzilo/forms/contact?${query}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'message=Hello' });
      const first = await send('first');
      assert.equal(first.status, 204);
      await first.arrayBuffer();
      // Into the moment the server is busy, a little before its connection's idle timeout of Node's own.
      await new Promise((go) => setTimeout(go, idle - BUSY_BEFORE / 5));
      const second = await send('second');
      assert.equal(second.status, 204, 'the web server answered for a server that never read the request');
      assert.equal(second.headers.get('x-waited'), 'true', 'the request did not come while the server was busy, which this test needs');
    });
  });
});
