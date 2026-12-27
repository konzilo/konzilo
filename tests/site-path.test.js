// What a browser reads as a path on the site, wherever an address one may lead to is checked: a `\\` after the first `/` is
// a `/` to it, and it passes over a tab and a line end, so that `/\\host/` is another host's address as `//host/` is.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isLinkAddress } from '../src/checks.js';
import { footerLines } from '../src/design/frame/footer-cells.js';
import { patternMatcher } from '../src/format/patterns.js';
import { isSitePath } from '../src/format/site-path.js';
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
