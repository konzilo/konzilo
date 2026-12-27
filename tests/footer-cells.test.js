// What a site's texts and social links are in the cells of its footer, on a page and in a frame drawn without a site.
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { footerLines, socialRow } from '../src/design/frame/footer-cells.js';

const read = (html) => new JSDOM(html).window.document.body;

test('a text keeps its lines and its links, and an address no link may lead to stays as it is written', () => {
  const page = read(footerLines('Drawn by [Konzilo](https://www.konzilo.com/) & us\n[About](/about/) [no](javascript:alert(1))', (address) => `/base${address.startsWith('/') ? address : `|${address}`}`));
  assert.deepEqual([...page.querySelectorAll('.kz-footer-muted > a')].map((link) => [link.textContent, link.getAttribute('href')]), [['Konzilo', '/base|https://www.konzilo.com/'], ['About', '/base/about/']]);
  assert.equal(page.querySelectorAll('br').length, 1);
  assert.match(page.textContent, /& us.*\[no\]\(javascript:alert\(1\)\)/s);
  assert.equal(footerLines(' \n'), '');
});

test('each social link is its service\'s icon, called by its title', () => {
  const page = read(socialRow([{ title: 'LinkedIn', url: 'https://www.linkedin.com/company/example' }, { title: 'Email', url: 'mailto:hello@example.com' }, { title: 'No address' }]));
  assert.deepEqual([...page.querySelectorAll('.kz-footer-social > li > a')].map((link) => [link.getAttribute('aria-label'), link.getAttribute('href'), Boolean(link.querySelector('svg.kz-icon'))]), [
    ['LinkedIn', 'https://www.linkedin.com/company/example', true], ['Email', 'mailto:hello@example.com', true],
  ]);
  assert.equal(socialRow([{ title: 'No address' }]), '');
});
