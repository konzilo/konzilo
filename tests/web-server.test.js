// What the web server takes of a release, which a build wrote and so nobody vouches for. Real
// Caddy reads what comes out of this in the Compose acceptance suite.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { markdownMarks, RefusedRules, releaseDocuments, releaseHeaders, searchRoute, webRules } from '../src/build/web-server.js';
import { DOCUMENT_HEADERS, documentHeaders, documentTypeHeaders } from '../src/format/documents.js';
import { ACCEPT_LENGTH, ACCEPT_RANGES } from '../src/markdown-negotiation.js';
import { headersFile, securityHeaders } from '../src/astro/security-headers.js';
import { siteDescription } from '../src/site-description.js';

const refused = (given, words) => assert.throws(() => webRules(given), (error) => error instanceof RefusedRules && words.test(error.message), String(words));

describe('a release\'s headers', () => {
  const header = (line) => ({ headers: `/*\n  ${line}\n` });

  test('come out one by one, in backticks, quotes and all', () => {
    const rules = webRules({ headers: '/*\n  X-Content-Type-Options: nosniff\n  Permissions-Policy: camera=(), fullscreen=(self "https://x.example")\n' });
    assert.match(rules, /^header \{\n\tX-Content-Type-Options `nosniff`\n\tPermissions-Policy `camera=\(\), fullscreen=\(self "https:\/\/x\.example"\)`\n\}\n/);
  });

  test('take what a real build writes, every opt-in on', () => {
    const description = siteDescription({
      language: 'en_GB',
      images: { smallestWidth: 400, displayWidth: 1280 },
      security: { includeSubDomains: true, frameAncestors: ['https://frame.example'] },
      types: { page: { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements: ['paragraph'], fields: {} } },
    });
    const headers = securityHeaders(description);
    assert.ok(headers.length >= 6);
    const rules = webRules({ headers: headersFile(headers) });
    for (const [name] of headers) assert.match(rules, new RegExp(`\\t${name} \``));
  });

  test('may be none', () => {
    assert.equal(webRules({}), '');
    assert.equal(webRules({ headers: '', redirects: '' }), '');
  });

  test('are refused whole for a name not on the list', () => {
    refused(header('Set-Cookie: a=b'), /Set-Cookie is no header/);
    refused(header('Server: mine'), /Server is no header/);
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n  Location: https://elsewhere.example/\n' }, /Location is no header/);
  });

  test('are refused for a name twice, a shape it does not know, or for another path', () => {
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n  X-Content-Type-Options: nosniff\n' }, /comes twice/);
    refused(header('X-Content-Type-Options nosniff'), /an indented name and value/);
    refused({ headers: 'X-Content-Type-Options: nosniff\n' }, /for every page/);
    refused({ headers: '/admin/*\n  X-Content-Type-Options: nosniff\n' }, /for every page/);
  });

  test('are refused for what the web server would read as its own', () => {
    for (const value of ['a`b', 'a{b}', '{env.SECRET}', 'a\\b', 'café', 'a\tb']) refused(header(`X-Frame-Options: ${value}`), /read as its own/);
  });

  test('give the consent scripts\' folder its public cache lifetime alone, after every page\'s', () => {
    const headers = headersFile([['X-Content-Type-Options', 'nosniff']], [{ path: '/_konzilo/consent/*', headers: [['Cache-Control', 'public, max-age=300']] }]);
    assert.equal(headers, '/*\n  X-Content-Type-Options: nosniff\n/_konzilo/consent/*\n  Cache-Control: public, max-age=300\n');
    assert.equal(webRules({ headers }), 'header {\n\tX-Content-Type-Options `nosniff`\n}\n@konzilo-consent path /_konzilo/consent/*\nheader @konzilo-consent {\n\tCache-Control `public, max-age=300`\n}\n');
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n/_konzilo/forms/*\n  Cache-Control: public, max-age=300\n' }, /holds headers for \/_konzilo\/consent\/\*, \/documents\/\* and each type of document's \/documents\/\*\.<type> alone/);
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n/_konzilo/consent/*\n  Cache-Control: public, max-age=300\n/_konzilo/consent/*\n  Cache-Control: public, max-age=300\n' }, /alone, each once/);
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n/_konzilo/consent/*\n  Set-Cookie: a=b\n' }, /Set-Cookie is no header a release may set for \/_konzilo\/consent\/\*/);
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n/_konzilo/consent/*\n  Cache-Control: no-store\n' }, /takes a public cache lifetime alone/);
    refused({ headers: '/*\n  X-Content-Type-Options: nosniff\n/_konzilo/consent/*\n  X-Content-Type-Options: nosniff\n' }, /X-Content-Type-Options is no header a release may set for/);
  });

  test('are refused past what a host takes', () => {
    refused(header(`Content-Security-Policy: ${'a'.repeat(65_537)}`), /longer than a host takes/);
  });
});

describe('a release\'s redirects', () => {
  const rowsIn = (rules) => rules.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('`'));

  test('are looked up by the path, with and without its last slash, a rule\'s own first', () => {
    const rules = webRules({ redirects: '/a/ /b/ 301\n/c /d/ 302\n/c/ /e/ 307\n' });
    assert.match(rules, /^map \{http\.request\.orig_uri\.path\} \{konzilo\.path\} \{konzilo\.path_status\} \{konzilo\.path_keeps\} \{konzilo\.path_place\} \{$/m);
    assert.deepEqual(rowsIn(rules), ['`/a/` `/b/` 301 `1` ``', '`/c` `/d/` 302 `1` ``', '`/c/` `/e/` 307 `1` ``', '`/a` `/b/` 301 `1` ``']);
  });

  test('keep the visitor\'s query, but where a target has one of its own', () => {
    assert.deepEqual(rowsIn(webRules({ redirects: '/a /b/?x=1 301\n' })), ['`/a` `/b/?x=1` 301 `` ``']);
    assert.match(webRules({ redirects: '/a /b/ 301\n' }), /redir @path-keeps \{konzilo\.path\}\?\{http\.request\.uri\.query\}\{konzilo\.path_place\} \{konzilo\.path_status\}/);
  });

  test('keep a target\'s place on the page apart, so that the visitor\'s query goes before it', () => {
    assert.deepEqual(rowsIn(webRules({ redirects: '/a /b/#prices 301\n' })), ['`/a` `/b/` 301 `1` `#prices`']);
    assert.deepEqual(rowsIn(webRules({ redirects: '/a /b/?x=1#prices 301\n' })), ['`/a` `/b/?x=1` 301 `` `#prices`']);
    assert.deepEqual(rowsIn(webRules({ redirects: '/a /b/#why? 301\n' })), ['`/a` `/b/` 301 `1` `#why?`'], 'a ? in the place begins no query');
    assert.ok(rowsIn(webRules({ redirects: '^/a/(.*)$ /b/#$1 301\n' })).includes('`~^/a/(.*)$` `/b/` 301 `1` `#${1}` "0"'));
  });

  test('match an address with its percent signs read, since that is what the web server looks at', () => {
    assert.deepEqual(rowsIn(webRules({ redirects: '/%C3%B6/a /b/ 301\n' })), ['`/ö/a` `/b/` 301 `1` ``']);
  });

  test('match on the whole address when reading a percent sign would say another path', () => {
    assert.deepEqual(rowsIn(webRules({ redirects: '/a%2Fb /c/ 301\n' })), ['`~^/a%2Fb(?:\\?.*)?$` `/c/` 301 `1` ``']);
  });

  test('answer a source with a query in any order of its parameters, and not by the path', () => {
    const rules = webRules({ redirects: '/a?x=1&y=2 /b/ 301\n' });
    assert.match(rules, /^map \{http\.request\.orig_uri\} \{konzilo\.asked\} \{konzilo\.asked_status\} \{konzilo\.asked_keeps\} \{konzilo\.asked_place\} \{$/m);
    assert.deepEqual(rowsIn(rules), ['`/a?x=1&y=2` `/b/` 301 `` ``', '`/a?y=2&x=1` `/b/` 301 `` ``']);
    assert.doesNotMatch(rules, /orig_uri\.path/);
    assert.deepEqual(rowsIn(webRules({ redirects: '/a/?x=1 /b/ 301\n' })), ['`/a/?x=1` `/b/` 301 `` ``', '`/a?x=1` `/b/` 301 `` ``']);
    assert.equal(rowsIn(webRules({ redirects: '/a?x=1&y=2&z=3 /b/ 301\n' })).length, 6);
  });

  test('take one expression for a query too long to list, in as many parameters as it has', () => {
    const [row] = rowsIn(webRules({ redirects: '/a?p=1&q=2&r=3&s=4 /b/ 301\n' }));
    const pattern = new RegExp(/`~(.*?)`/.exec(row)[1]);
    assert.ok(pattern.test('/a?s=4&q=2&p=1&r=3'));
    assert.ok(!pattern.test('/a?s=4&q=2&p=1'));
    assert.ok(!pattern.test('/a?s=4&q=2&p=1&r=9'));
    assert.ok(!pattern.test('/ab?s=4&q=2&p=1&r=3'));
  });

  test('say what is not there by status alone', () => {
    const rules = webRules({ redirects: '/gone/ 410\n/never/ 404\n' });
    assert.deepEqual(rowsIn(rules), ['`/gone/` `` 410 `1` ``', '`/never/` `` 404 `1` ``', '`/gone` `` 410 `1` ``', '`/never` `` 404 `1` ``']);
    assert.match(rules, /error @path-410 410/);
    assert.match(rules, /error @path-404 404/);
  });

  test('answer a pattern last, where no page is, by the address as it was sent and with its percent signs read, in the list\'s order', () => {
    const rules = webRules({ redirects: '^/a/(\\d+)/(x{2,3})$ /b/$1/$2/ 308\n/c/ /d/ 301\n^/g 410\n/e?x=1 410\n' });
    const patterns = ['`~^/a/(\\d+)/(x{2,3})$` `/b/${1}/${2}/` 308 `1` `` "0"', '`~^/g` `` 410 `1` `` "1"'];
    assert.deepEqual(rowsIn(rules), ['`/e?x=1` `` 410 `` ``', '`/c/` `/d/` 301 `1` ``', '`/c` `/d/` 301 `1` ``', '`~^([^?]*)` `${1}`', ...patterns, ...patterns]);
    // Caddy goes through every `redir` before it comes to an `error`, so an exact rule looks for what is found before it.
    assert.deepEqual([...rules.matchAll(/^@(\S+)-(goes|410) expression `(.*?)\{konzilo\.\1/gm)].map(([, name, kind, before]) => `${name} ${kind} ${before}`), [
      'asked goes ', 'asked 410 ',
      ...['goes', '410'].map((kind) => `path ${kind} {konzilo.asked_status} == "" && `),
    ]);
    const last = rules.slice(rules.indexOf('@konzilo-no-page {\n') + '@konzilo-no-page {\n'.length);
    assert.ok(last.startsWith('\texpression `{konzilo.asked_status} == "" && {konzilo.path_status} == ""`\n\tnot path /_konzilo /_konzilo/*\n\tnot file {path}/index.html\n'), last);
    assert.match(last, /@konzilo-sent expression `\{konzilo\.sent_status\} != "" && \{konzilo\.sent_at\} <= \{konzilo\.read_at\}`/);
    assert.match(last, /@konzilo-read expression `\{konzilo\.read_at\} < \{konzilo\.sent_at\}`/);
  });

  test('number the patterns so that a text\'s order is the list\'s', () => {
    const redirects = Array.from({ length: 100 }, (_, number) => `^/a${number}$ /b/ 301\n`).join('');
    const places = [...webRules({ redirects }).matchAll(/^\s+(?:`~\^\/a|default ).*"(\d+)"$/gm)].map(([, place]) => place);
    assert.equal(places.length, 202);
    assert.deepEqual(places.slice(0, 101), places.slice(0, 101).toSorted());
    assert.equal(new Set(places).size, 101);
  });

  test('take a pattern whose target begins with a group', () => {
    assert.ok(rowsIn(webRules({ redirects: '^/blog/([^/]+)/$ /$1/ 301\n' })).includes('`~^/blog/([^/]+)/$` `/${1}/` 301 `1` `` "0"'));
    refused({ redirects: '^/blog/(.*)$ $1/ 301\n' }, /target holds/);
  });

  test('lead nobody to another host by what a pattern\'s groups matched', () => {
    const rules = webRules({ redirects: '^/old/(.*)$ /$1 301\n/a/ https://b.example/ 301\n' });
    // As CEL reads the text, and then RE2 the expression.
    const refusedBy = (name) => {
      const [, written] = new RegExp(`@${name}-goes expression \`.*!\\{konzilo\\.${name}\\}\\.matches\\('(.*)'\\)\``).exec(rules) ?? [];
      assert.ok(rules.includes(`{konzilo.${name}} != "" && !{konzilo.${name}}.matches('${written}') && {konzilo.${name}_keeps} == "1"`), rules);
      return new RegExp(written.replaceAll('\\\\', '\\'));
    };
    for (const name of ['path', 'sent', 'read']) {
      const off = refusedBy(name);
      for (const target of ['//other.example/', '/\\other.example/', '/\t/other.example/']) assert.ok(off.test(target), `${name} ${JSON.stringify(target)}`);
      for (const target of ['/', '/about/', '/a//b', 'https://b.example/', '/a%2Fb']) assert.ok(!off.test(target), `${name} ${target}`);
    }
    for (const target of ['/%2Fother.example/', '/%2fother.example/', '/%5Cother.example/', '/%09/other.example/', '/%0D%0a%5cother.example/']) assert.ok(refusedBy('sent').test(target), target);
  });

  test('are refused whole for a line it cannot tell is safe', () => {
    for (const [line, words] of [
      ['/a /b/ 200', /status of 200/],
      ['/a 301', /status of 301/],
      ['/a /b/ 410', /status of 410/],
      ['/a /b/ 301 extra', /a source, perhaps a target/],
      ['/a', /a source, perhaps a target/],
      ['a /b/ 301', /source holds/],
      ['/a` /b/ 301', /source holds/],
      ['/{env.SECRET} /b/ 301', /source holds/],
      ['/a /b`/ 301', /target holds/],
      ['/a /{env.SECRET}/ 301', /target holds/],
      ['/a //elsewhere.example/ 301', /target holds/],
      ['/a javascript:alert(1) 301', /target holds/],
      ['/a /x$1/ 301', /only a pattern/],
      ['^/a{$HOME}$ /b/ 301', /pattern holds/],
      ['^/a`$ /b/ 301', /pattern holds/],
      ['/%E0%A4%A /b/ 301', /no address a browser sends/],
      ['/ö /b/ 301', /printable ASCII/],
    ]) {
      refused({ redirects: `/fine/ /ok/ 301\n${line}\n` }, words);
    }
  });

  test('name the line that was refused', () => {
    refused({ redirects: '/fine/ /ok/ 301\n/also/ /ok/ 301\n/a /b/ 200\n' }, /_redirects, line 3/);
  });
});

// What the public host does with a release's Markdown alternates (ADR 0047), the same rules for
// every release, which name no page and so need no reload when a publish adds or removes one:
// real Caddy reads them in the acceptance suite.
describe('a release\'s rules for Markdown alternates', () => {
  const rules = webRules({ origin: 'https://www.example.com' });

  test('come with the public host\'s origin alone, and name no page', () => {
    assert.equal(webRules({ origin: 'https://www.example.com' }), rules);
    assert.ok(webRules({ origin: 'https://www.example.com', redirects: '/a/ /b/ 301\n' }).endsWith(`\n${rules}`), 'after the redirects');
    for (const origin of ['www.example.com', 'https://www.example.com/', 'https://www.example.com/x', 'https://{$SECRET}', 'https://a`b']) {
      assert.throws(() => webRules({ origin }), RefusedRules, origin);
    }
  });

  test('find a page\'s alternate by its mark, at the alternate\'s address, which a page\'s own gives', () => {
    for (const kind of ['markdown', 'llms', 'llms-full']) assert.match(rules, new RegExp(`\\troot \\{http\\.vars\\.root\\}/_konzilo/alternates/${kind}\\n\\t\\ttry_files \\{konzilo\\.alternate\\}\\n`), kind);
    assert.match(rules, /^map \{http\.request\.orig_uri\.path\} \{konzilo\.alternate\} \{konzilo\.alternate_asked\} \{\n\t\/ \/index\.md page\n\t\/index\.md \/index\.md alternate\n/m);
  });

  test('link the alternate and the files that hold the page from its HTML, and the page from its Markdown, on the public host', () => {
    assert.match(rules, /\+Link `<https:\/\/www\.example\.com\{konzilo\.alternate_link\}>; rel="alternate"; type="text\/markdown"\{http\.vars\.konzilo_llms\}\{http\.vars\.konzilo_llms_full\}`/);
    assert.match(rules, /konzilo_llms `, <https:\/\/www\.example\.com\/llms\.txt>; rel="related"; type="text\/plain"`/);
    assert.match(rules, /konzilo_llms_full `, <https:\/\/www\.example\.com\/llms-full\.txt>; rel="related"; type="text\/plain"`/);
    assert.equal(rules.split('+Link `<https://www.example.com{konzilo.page_link}>; rel="canonical"`').length, 3, 'from the alternate at its own address, and at the page\'s');
    assert.match(rules, /\theader @konzilo-page \+Vary Accept\n/);
  });

  test('weigh Accept as the dev server does, up to as many ranges and characters', () => {
    assert.match(rules, new RegExp(`bytes\\(h\\)\\.size\\(\\) <= ${ACCEPT_LENGTH} && \\[h\\.lowerAscii\\(\\)\\.split\\(','\\)\\]\\.exists\\(rs, rs\\.size\\(\\) <= ${ACCEPT_RANGES} `));
    assert.match(rules, /\trewrite @konzilo-markdown \{konzilo\.alternate\}\n/);
  });
});

// The pages a release has Markdown alternates of (ADR 0047), which its build lists in `_markdown`
// and the host checks line by line before the release is current: each line it takes becomes
// marks, empty files the web server looks for, and a line it cannot take refuses the release.
describe('a release\'s list of Markdown alternates', () => {
  // A release that holds these files, by their paths from its root.
  const holding = (...files) => (path) => files.includes(path);
  const RELEASE = holding('index.html', 'index.md', 'about/index.html', 'about.md', 'index/index.html', 'index/index.md', 'öppet/index.html', 'öppet.md', 'llms.txt', 'llms-full.txt');
  const refusedList = (line, words) => assert.throws(() => markdownMarks(`/about/ /about.md /llms.txt\n${line}\n`, RELEASE), (error) => error instanceof RefusedRules && words.test(error.message) && /_markdown, line 2/.test(error.message), `${line}: ${words}`);

  test('marks each page\'s alternate, and llms.txt and llms-full.txt where its line names them, at the alternate\'s address as the web server reads it', () => {
    const list = '/ /index.md /llms.txt /llms-full.txt\n/about/ /about.md /llms.txt\n/index/ /index/index.md\n/%C3%B6ppet/ /%C3%B6ppet.md /llms-full.txt\n';
    assert.deepEqual(markdownMarks(list, RELEASE), [
      '_konzilo/alternates/markdown/index.md',
      '_konzilo/alternates/llms/index.md',
      '_konzilo/alternates/llms-full/index.md',
      '_konzilo/alternates/markdown/about.md',
      '_konzilo/alternates/llms/about.md',
      '_konzilo/alternates/markdown/index/index.md',
      '_konzilo/alternates/markdown/öppet.md',
      '_konzilo/alternates/llms-full/öppet.md',
    ]);
  });

  test('may be empty, as on a site with Markdown off', () => {
    assert.deepEqual(markdownMarks('', RELEASE), []);
  });

  test('is refused for a line that names no file of the release', () => {
    refusedList('/gone/ /gone.md', /\/gone\/ is no page of the release/);
    refusedList('/contact/ /contact.md', /\/contact\/ is no page of the release/);
    assert.throws(() => markdownMarks('/about/ /about.md\n', holding('about/index.html')), /_markdown, line 1: \/about\.md is no file of the release/);
    assert.throws(() => markdownMarks('/about/ /about.md /llms-full.txt\n', holding('about/index.html', 'about.md')), /\/llms-full\.txt is no file of the release/);
  });

  test('is refused for an alternate that is not the page\'s, or a page twice', () => {
    refusedList('/index/ /index.md', /\/index\.md is not the alternate of \/index\//);
    refusedList('/about/ /about.md', /\/about\/ comes twice/);
  });

  test('is refused for a line it cannot tell is safe', () => {
    for (const [line, words] of [
      ['/about/', /a page, its alternate, and perhaps \/llms\.txt and \/llms-full\.txt/],
      ['/about/  /about.md', /a page, its alternate, and perhaps \/llms\.txt and \/llms-full\.txt/],
      ['/öppet/ /öppet.md', /printable ASCII/],
      ['/about /about.md', /no page's address/],
      ['about/ /about.md', /no page's address/],
      ['/../about/ /../about.md', /no page's address/],
      ['/a//b/ /a//b.md', /no page's address/],
      ['/%2E%2E/ /%2E%2E.md', /no page's address/],
      ['/a%2Fb/ /a%2Fb.md', /not written as a browser sends it/],
      ['/%c3%b6ppet/ /%c3%b6ppet.md', /not written as a browser sends it/],
      ['/%E0%A4%A/ /%E0%A4%A.md', /not written as a browser sends it/],
      ['/a%0Ab/ /a%0Ab.md', /no page's address/],
      ['/index/ /index/index.md /robots.txt', /\/robots\.txt is not \/llms\.txt or \/llms-full\.txt, each once and in that order/],
      ['/index/ /index/index.md /llms-full.txt /llms.txt', /\/llms\.txt is not \/llms\.txt or \/llms-full\.txt, each once and in that order/],
      ['/index/ /index/index.md /llms.txt /llms.txt', /\/llms\.txt is not \/llms\.txt or/],
    ]) {
      refusedList(line, words);
    }
  });
});

// A release's documents (ADR 0051): the build lists each by its address and its hash in
// `_documents`, and `_headers` holds the headers of every one, which the web server gives each
// document of the release alone, with its own file name and its hash as a strong ETag.
describe('a release\'s documents', () => {
  const HASH = 'a'.repeat(64);
  const OTHER = '0123456789abcdef'.repeat(4);
  const holding = (...files) => (path) => files.includes(path);
  const RELEASE = holding('documents/report.pdf', 'documents/price-list_2026.pdf', 'documents/chart.png', 'documents/photo.jpeg', 'index.html');
  const PDFS = documentTypeHeaders('pdf');
  const PNGS = documentTypeHeaders('png');
  const PAGES = [['X-Content-Type-Options', 'nosniff'], ['Content-Security-Policy', "default-src 'self'"], ['X-Frame-Options', 'SAMEORIGIN']];

  test('are listed by address and hash, each a file of the release', () => {
    assert.deepEqual(releaseDocuments(`/documents/report.pdf ${HASH}\n/documents/price-list_2026.pdf ${OTHER}\n/documents/chart.png ${HASH}\n/documents/photo.jpeg ${OTHER}\n`, RELEASE), [
      { address: '/documents/report.pdf', name: 'report.pdf', type: 'pdf', hash: HASH },
      { address: '/documents/price-list_2026.pdf', name: 'price-list_2026.pdf', type: 'pdf', hash: OTHER },
      { address: '/documents/chart.png', name: 'chart.png', type: 'png', hash: HASH },
      { address: '/documents/photo.jpeg', name: 'photo.jpeg', type: 'jpeg', hash: OTHER },
    ]);
    assert.deepEqual(releaseDocuments('', RELEASE), []);
  });

  test('are refused for a line that names no document of the release, or one it cannot tell is safe', () => {
    const refusedList = (line, words) => assert.throws(() => releaseDocuments(`/documents/report.pdf ${HASH}\n${line}\n`, RELEASE), (error) => error instanceof RefusedRules && words.test(error.message) && /_documents, line 2/.test(error.message), `${line}: ${words}`);
    refusedList(`/documents/gone.pdf ${HASH}`, /\/documents\/gone\.pdf is no file of the release/);
    refusedList(`/documents/report.pdf ${OTHER}`, /\/documents\/report\.pdf comes twice/);
    for (const line of [`/index.html ${HASH}`, `/documents/a/b.pdf ${HASH}`, `/documents/Report.pdf ${HASH}`, `/documents/report.pdf ${HASH.slice(1)}`, `/documents/report.pdf ${HASH.toUpperCase()}`, `/documents/report.pdf`, `/documents/report.pdf  ${HASH}`, `/documents/"x".pdf ${HASH}`, `/documents/../index.pdf ${HASH}`, `/documents/report.jpg ${HASH}`, `/documents/report.gif ${HASH}`, `/documents/report ${HASH}`]) {
      refusedList(line, /a line is a document's address, \/documents\/<slug>\.<type>, its type pdf, jpeg, png or webp, and its SHA-256/);
    }
  });

  test('come out as their own headers, their type\'s among them, those of every page they do not name, and an ETag of their hash, and the pages keep theirs', () => {
    const headers = headersFile(PAGES, [DOCUMENT_HEADERS, PDFS, PNGS]);
    const documents = releaseDocuments(`/documents/report.pdf ${HASH}\n/documents/chart.png ${OTHER}\n`, RELEASE);
    assert.equal(webRules({ headers, documents }), [
      'map {http.request.orig_uri.path} {konzilo.document} {konzilo.document_tag} {konzilo.document_type} {',
      `\t\`/documents/report.pdf\` \`report.pdf\` \`"${HASH}"\` \`application/pdf\``,
      `\t\`/documents/chart.png\` \`chart.png\` \`"${OTHER}"\` \`image/png\``,
      '\tdefault "" "" ""',
      '}',
      '@konzilo-no-document expression `{konzilo.document} == ""`',
      'header @konzilo-no-document {',
      '\tX-Content-Type-Options `nosniff`',
      "\tContent-Security-Policy `default-src 'self'`",
      '\tX-Frame-Options `SAMEORIGIN`',
      '}',
      '@konzilo-document expression `{konzilo.document} != ""`',
      'header @konzilo-document {',
      '\tX-Frame-Options `SAMEORIGIN`',
      '\tContent-Type `{konzilo.document_type}`',
      '\tX-Content-Type-Options `nosniff`',
      '\tContent-Security-Policy `sandbox`',
      '\tContent-Disposition `inline; filename="{konzilo.document}"`',
      '\tCache-Control `public, no-cache`',
      '\tETag `{konzilo.document_tag}`',
      '}',
      '',
    ].join('\n'));
    // Caddy refuses a matcher named twice, and the Markdown alternates' rules have theirs.
    const matchers = webRules({ headers, documents, origin: 'https://www.example.com', redirects: '/a/ 410\n' }).match(/^@[\w-]+/gm);
    assert.equal(new Set(matchers).size, matchers.length);
    // A release without documents gives its pages' headers as before.
    assert.equal(webRules({ headers, documents: [] }), 'header {\n\tX-Content-Type-Options `nosniff`\n\tContent-Security-Policy `default-src \'self\'`\n\tX-Frame-Options `SAMEORIGIN`\n}\n');
  });

  test('are the sections the build writes, which every server of documents gives', () => {
    assert.deepEqual(DOCUMENT_HEADERS, {
      path: '/documents/*',
      headers: [
        ['X-Content-Type-Options', 'nosniff'],
        ['Content-Security-Policy', 'sandbox'],
        ['Content-Disposition', 'inline; filename=":splat"'],
        ['Cache-Control', 'public, no-cache'],
      ],
    });
    assert.deepEqual(['pdf', 'jpeg', 'png', 'webp'].map(documentTypeHeaders), [
      { path: '/documents/*.pdf', headers: [['Content-Type', 'application/pdf']] },
      { path: '/documents/*.jpeg', headers: [['Content-Type', 'image/jpeg']] },
      { path: '/documents/*.png', headers: [['Content-Type', 'image/png']] },
      { path: '/documents/*.webp', headers: [['Content-Type', 'image/webp']] },
    ]);
    const read = releaseHeaders(headersFile(PAGES, [DOCUMENT_HEADERS, PDFS, PNGS]));
    assert.deepEqual(read.documents, DOCUMENT_HEADERS.headers);
    assert.deepEqual(Object.fromEntries(read.types), { pdf: 'application/pdf', png: 'image/png' });
  });

  test('are given a document by its name, `<slug>.<type>`, and refused a name of no type the site takes', () => {
    assert.deepEqual(new Map(documentHeaders('chart.webp')).get('Content-Type'), 'image/webp');
    for (const name of ['report', 'report.txt', 'report.PDF']) assert.throws(() => documentHeaders(name), new RegExp(`no document's name: ${name.replace('.', '\\.')}`));
  });

  test('take each type\'s section once, with its own Content-Type alone', () => {
    const typed = (path, lines) => `/*\n  X-Content-Type-Options: nosniff\n${path}\n${lines.map((line) => `  ${line}`).join('\n')}\n`;
    const refusedType = (path, lines, words) => assert.throws(() => releaseHeaders(typed(path, lines)), (error) => error instanceof RefusedRules && words.test(error.message), `${path} ${lines}: ${words}`);
    refusedType('/documents/*.png', ['Content-Type: application/pdf'], /the Content-Type of \/documents\/\*\.png is image\/png/);
    refusedType('/documents/*.png', ['Content-Type: image/png', 'Cache-Control: no-store'], /Cache-Control is no header a release may set for \/documents\/\*\.png/);
    refusedType('/documents/*.png', [], /\/documents\/\*\.png has no Content-Type/);
    refusedType('/documents/*.gif', ['Content-Type: image/gif'], /besides every page it holds headers for/);
    assert.throws(() => releaseHeaders(`${typed('/documents/*.png', ['Content-Type: image/png'])}/documents/*.png\n  Content-Type: image/png\n`), /once/);
  });

  // The release is untrusted: a document is served with exactly the headers settled for it, so
  // that no build can give it a weaker policy, a cache's own rule, or a download in its place.
  test('take their section of `_headers` once, with each header a document must have, once, as it must have it, and no other', () => {
    const section = (lines) => `/*\n  X-Content-Type-Options: nosniff\n/documents/*\n${lines.map((line) => `  ${line}`).join('\n')}\n`;
    const settled = DOCUMENT_HEADERS.headers.map(([name, value]) => `${name}: ${value}`);
    const refusedSection = (lines, words) => assert.throws(() => releaseHeaders(section(lines)), (error) => error instanceof RefusedRules && words.test(error.message), `${lines}: ${words}`);
    const replaced = (name, value) => settled.map((line) => (line.startsWith(`${name}:`) ? `${name}: ${value}` : line));
    refusedSection([...settled, 'Set-Cookie: a=b'], /Set-Cookie is no header a release may set for \/documents\/\*/);
    refusedSection([...settled, 'Content-Type: application/pdf'], /Content-Type is no header a release may set for \/documents\/\*/);
    refusedSection(replaced('Content-Disposition', 'inline; filename="report.pdf"'), /Content-Disposition of \/documents\/\* is inline; filename=":splat"/);
    refusedSection(replaced('Content-Disposition', 'attachment; filename=":splat"'), /Content-Disposition of \/documents\/\* is inline; filename=":splat"/);
    refusedSection(replaced('X-Content-Type-Options', 'sniff'), /X-Content-Type-Options of \/documents\/\* is nosniff/);
    refusedSection(replaced('Content-Security-Policy', "default-src 'self'"), /Content-Security-Policy of \/documents\/\* is sandbox/);
    refusedSection(replaced('Cache-Control', 'public, max-age=31536000'), /Cache-Control of \/documents\/\* is public, no-cache/);
    refusedSection([...settled, 'Cache-Control: public, no-cache'], /Cache-Control comes twice/);
    refusedSection(settled.filter((line) => !line.startsWith('Content-Security-Policy:')), /\/documents\/\* has no Content-Security-Policy/);
    refusedSection(settled.filter((line) => !line.startsWith('Cache-Control:')), /\/documents\/\* has no Cache-Control/);
    assert.throws(() => releaseHeaders(`${section(settled)}/documents/*\n${settled.map((line) => `  ${line}`).join('\n')}\n`), /once/);
    // In any order, and the consent scripts' section and the documents' in either order too.
    const both = releaseHeaders(`${section([...settled].reverse())}/_konzilo/consent/*\n  Cache-Control: public, max-age=300\n`);
    assert.deepEqual([both.documents, both.consent], [[...DOCUMENT_HEADERS.headers].reverse(), [['Cache-Control', 'public, max-age=300']]]);
  });

  test('are refused where the release lists a document and `_headers` holds no headers for one', () => {
    const documents = releaseDocuments(`/documents/report.pdf ${HASH}\n`, RELEASE);
    refused({ headers: headersFile(PAGES), documents }, /_headers: \/documents\/\* has no headers, and the release holds documents/);
    refused({ documents }, /_headers: \/documents\/\* has no headers, and the release holds documents/);
    const png = releaseDocuments(`/documents/chart.png ${HASH}\n`, RELEASE);
    refused({ headers: headersFile(PAGES, [DOCUMENT_HEADERS, PDFS]), documents: png }, /_headers: \/documents\/\*\.png has no headers, and the release holds a document of that type/);
  });
});

// The site's admin path (ADR 0093), which the web server leads to the editor's address before any
// rule of the release answers.
describe('a release\'s admin path', () => {
  test('leads the path, at the root and under each prefix, with and without its last slash, to the editor\'s address with 302, kept by no cache', () => {
    const rules = webRules({ adminPaths: ['/admin', '/sv/admin', '/en-gb/admin'] });
    assert.equal(rules, [
      '@konzilo-admin-path expression `{http.request.orig_uri.path} in ["/admin", "/admin/", "/sv/admin", "/sv/admin/", "/en-gb/admin", "/en-gb/admin/"]`',
      'header @konzilo-admin-path Cache-Control no-store',
      'redir @konzilo-admin-path {env.KONZILO_ADMIN_ORIGIN}/ 302',
      '',
    ].join('\n'));
  });

  test('comes before the release\'s own redirects, which never answer there', () => {
    const rules = webRules({ adminPaths: ['/admin'], redirects: '^/a(.*)$ /b$1 301\n/old/ /new/ 301\n' });
    assert.ok(rules.indexOf('redir @konzilo-admin-path') < rules.indexOf('redir @path-goes'));
  });

  test('is none where the site has switched it off', () => {
    assert.equal(webRules({ adminPaths: [] }), '');
  });

  test('is refused where a path is not one the site description takes', () => {
    for (const path of ['/admin/', '/Admin', '/a"b', '/a b', '/{env.X}', 'admin', '/a/b/c']) refused({ adminPaths: [path] }, /the admin path/);
  });
});

// The route to the site's search, which a build writes for the web server outside every release
// (ADR 0053): the same answers as the dev server's (src/astro/search.js), and real Caddy and
// Typesense take it in the Compose acceptance suite.
describe('the route to search', () => {
  const KEY = 'c2NvcGVkLWtleQ+/=';
  const route = searchRoute({ collection: 'gentle-garden', key: KEY, upstream: 'http://typesense:8108' });

  test('sends a search of the site\'s collection to Typesense, with the scoped key and none of the visitor\'s headers', () => {
    assert.match(route, /^@konzilo_search path \/_konzilo\/search \/_konzilo\/search\/\*\nroute @konzilo_search \{\n/m);
    assert.match(route, /\trewrite \* \/collections\/gentle-garden\/documents\/search\?/);
    assert.match(route, /\treverse_proxy http:\/\/typesense:8108 \{\n\t\theader_up -\*\n\t\theader_up X-TYPESENSE-API-KEY `c2NvcGVkLWtleQ\+\/=`\n/);
    assert.equal(route.split(KEY).length, 2, 'the key once, in the header alone');
  });

  // Where the web server reaches Typesense is the arrangement's: in Compose, by its name in the
  // network the two share; in another, wherever that puts it (src/arrangement.js).
  test('sends it to Typesense where it is given, as an origin and nothing more', () => {
    assert.match(searchRoute({ collection: 'gentle-garden', key: KEY, upstream: 'http://127.0.0.1:8108' }), /\treverse_proxy http:\/\/127\.0\.0\.1:8108 \{\n/);
    assert.match(searchRoute({ collection: 'gentle-garden', key: KEY, upstream: 'https://[fd00::8]:8108' }), /\treverse_proxy https:\/\/\[fd00::8\]:8108 \{\n/);
    for (const upstream of [undefined, 'typesense:8108', 'http://typesense:8108/', 'http://typesense:8108 {\n}', 'http://{$SECRET}:8108', 'http://typesense`:8108']) {
      assert.throws(() => searchRoute({ collection: 'gentle-garden', key: KEY, upstream }), RefusedRules, String(upstream));
    }
  });

  test('passes on q, page and filter_by alone, which the web server writes into Typesense\'s address encoded, page 1 where none is given', () => {
    assert.match(route, /\tmap \{query\.page\} \{konzilo_page\} \{\n\t\t"" 1\n\t\tdefault \{query\.page\}\n\t\}\n/);
    assert.match(route, /search\?q=\{query\.q\}&page=\{konzilo_page\}&filter_by=\{query\.filter_by\}\n/);
    assert.doesNotMatch(route, /\{http\.request\.uri\.query\}|\{query\}/, 'nothing else of the visitor\'s query');
  });

  test('answers as the dev server does: 405 to another method, 404 below it, never kept', () => {
    assert.match(route, /@konzilo_search_below path \/_konzilo\/search\/\*\n[\s\S]*respond @konzilo_search_below `\{"message":"Not found\."\}` 404\n/);
    assert.match(route, /@konzilo_search_other not method GET\n\theader @konzilo_search_other Allow GET\n[\s\S]*respond @konzilo_search_other `\{"message":"Search takes GET alone\."\}` 405\n/);
    assert.match(route, /\theader Cache-Control no-store\n/);
    assert.match(route, /\t\theader_down -\*\n\t\theader_down Content-Type `application\/json; charset=utf-8`\n/);
    assert.ok(route.indexOf('respond @konzilo_search_below') < route.indexOf('rewrite'), 'in a route, which keeps the order written');
  });

  test('says on a site without search that it has none, and holds no key', () => {
    const none = searchRoute({ collection: 'gentle-garden', key: null });
    assert.match(none, /respond `\{"message":"This site has no search\."\}` 404\n/);
    assert.doesNotMatch(none, /reverse_proxy|X-TYPESENSE/);
  });

  test('takes a collection and a key only as plain as a Caddyfile cannot read as its own', () => {
    assert.throws(() => searchRoute({ collection: 'a site', key: KEY }), RefusedRules);
    assert.throws(() => searchRoute({ collection: 'a-site', key: 'a`key' }), RefusedRules);
    assert.throws(() => searchRoute({ collection: 'a-site', key: '{$SECRET}' }), RefusedRules);
  });
});
