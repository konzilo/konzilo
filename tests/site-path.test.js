// What a browser reads as a path on the site, wherever an address one may lead to is checked: a `\\` after the first `/` is
// a `/` to it, and it passes over a tab and a line end, so that `/\\host/` is another host's address as `//host/` is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { isLinkAddress } from '../src/checks.js';
import { footerLines } from '../src/design/frame/footer-cells.js';
import { patternMatcher } from '../src/format/patterns.js';
import { isPageable, isSitePath, NO_ADDRESS } from '../src/format/site-path.js';
import { everyElement, pagePath, pageSource, run } from './lib/intake.js';

const ELSEWHERE = ['//other.example/', '/\\other.example/', '/\t/other.example/', '/\n\r\\other.example/'];

test('is told as a browser reads it', () => {
  for (const address of ELSEWHERE) {
    assert.equal(new URL(address, 'https://site.example/').host, 'other.example', JSON.stringify(address));
    assert.equal(isSitePath(address), false, JSON.stringify(address));
  }
  for (const address of ['/', '/about/', '/a//b', '/a\\b', '/%5Cother.example/']) {
    assert.equal(new URL(address, 'https://site.example/').host, 'site.example', address);
    assert.equal(isSitePath(address), true, address);
  }
  assert.equal(isSitePath('about/'), false);
});

describe('another host\'s address without its scheme leads nowhere', () => {
  test('from a text in the footer, which shows it as it is written', () => {
    for (const address of ELSEWHERE.slice(0, 2)) assert.doesNotMatch(footerLines(`[Text](${address})`), /<a/, address);
    assert.match(footerLines('[Text](/about/)'), /<a href="\/about\/">Text<\/a>/);
  });

  test('from a link in a body, which refuses the post alone', () => {
    const refused = (address) => run({ [pagePath]: pageSource(`A [link](${address}) here.`) }, everyElement).refusals.map(({ name }) => name);
    for (const address of ['//other.example/', '/\\\\other.example/']) assert.deepEqual(refused(address), ['refusal.link-address'], address);
    assert.deepEqual(refused('/about/'), []);
  });

  test('from a menu\'s entry', () => {
    for (const address of ELSEWHERE) assert.equal(isLinkAddress(address), false, JSON.stringify(address));
    assert.equal(isLinkAddress('/about/'), true);
  });

  test('from a redirect pattern, whatever a visitor asks for', () => {
    const { answer } = patternMatcher([{ pattern: '^/old/(.*)$', to: '/$1', status: 301 }], { isPath: () => true });
    for (const address of [...ELSEWHERE, '/%2Fother.example/', '/%5cother.example/', '/%09/other.example/']) assert.equal(answer(`/old${address}`, null), undefined, JSON.stringify(address));
    for (const address of ['/about/', '/a%2Fb/', '/%20a/']) assert.equal(answer(`/old${address}`, null).location, address);
  });
});

test('no page is at an address that holds a control character, a part that is . or .., or a \\ first, on the web server as in the local copy', () => {
  for (const path of ['/%09/a', '/a%0Ab', '/a%7F', '/%5Ca', '//%5ca', '/\\a', '/a/%2e%2e/b', '/a/..', '/%2E/a', '/a%2f..%2fb', '/%E4/%2e%2e']) assert.equal(isPageable(path), false, path);
  for (const path of ['/', '/a/', '/a//b/', '/...', '/a..b/', '/..a/', '/a../', '/.well-known/x', '/a%5Cb.png', '/%C3%B6/', '/%E4/', '/50%25/', '/a%2Fb/', '/a%20b/', '/100%']) assert.equal(isPageable(path), true, path);
  const caddyfile = readFileSync(new URL('../compose/web/Caddyfile', import.meta.url), 'utf8');
  assert.ok(caddyfile.includes(`@konzilo_no_address expression \`{http.request.orig_uri.path}.matches('${NO_ADDRESS.replaceAll('\\', '\\\\')}')\``));
});
