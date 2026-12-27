// What a page prints, as Chromium lays it out for paper (ADR 0085): the faults
// the print check fails on, read from the page's print layout and from its PDF.
//
// On the print layout, emulated print media in a window as wide as an A4
// sheet's printable width, it finds anything wider than the sheet, words cut
// off, a `details` still closed, content shown on screen that paper hides and
// that is not a control, link notes that do not match the page's links, a pager
// printed, and a paged list's printed line missing or naming the wrong page,
// count or address. On the PDF it finds a blank sheet. The rules for which links
// take a note are written here again, from ADR 0085, not taken from the core, so
// that the check can disagree with what the core writes.

import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

// An A4 sheet's printable width in CSS pixels, at Chromium's default margins
// of 0.4 inches: 210 mm less 2 × 0.4 in, at 96 pixels an inch.
export const SHEET_WIDTH = Math.floor((210 / 25.4) * 96 - 2 * 0.4 * 96);

// The faults of the page `page` (Playwright's) on paper, and how many
// elements it looked at: { faults, elements }. `origin` is the public host's;
// `pagedList`, { page, count, address } where the page is a page of a list
// with pages, the line it must print; `heading`, the list of addresses'
// heading in the page's language.
export async function printFaults(page, { origin, pagedList = null, heading = 'Links', line = (said) => `Page ${said.page} of ${said.count} of the list at ${said.address}` } = {}) {
  await page.emulateMedia({ media: 'screen' });
  const onScreen = await page.evaluate(() => {
    const shown = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
    let at = 0;
    for (const element of document.body.querySelectorAll('*')) {
      element.dataset.printCheck = String(at);
      at += 1;
      if (shown(element)) element.dataset.printCheckScreen = '';
      else delete element.dataset.printCheckScreen;
    }
    return at;
  });
  await page.emulateMedia({ media: 'print' });
  const expectedLine = pagedList && line(pagedList);
  const { faults, elements } = await page.evaluate(({ width, publicOrigin, heading: listHeading, expectedLine: said }) => {
    const found = [];
    const shown = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
    const named = (element) => `<${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${element.classList.length ? `.${[...element.classList].join('.')}` : ''}>`;
    const all = [...document.body.querySelectorAll('*')];

    // Wider than the sheet: the page, or any element shown that stands on the sheet and runs off
    // it. One wholly off it, as a form's trap for robots stands, is put out of sight on purpose.
    if (document.documentElement.scrollWidth > width + 1) found.push(`the page is ${document.documentElement.scrollWidth} px wide, wider than the sheet's ${width} px`);
    for (const element of all) {
      if (!shown(element)) continue;
      const box = element.getBoundingClientRect();
      const onSheet = box.right > 0 && box.left < width;
      if (box.width > 0 && onSheet && (box.right > width + 1 || box.left < -1)) found.push(`${named(element)} reaches ${Math.round(box.left)}–${Math.round(box.right)} px, outside the sheet's ${width} px`);
    }

    // Words cut off, which a box that scrolls on screen, or a page that clips what runs off it, does
    // on paper with nothing standing off the sheet: a word past the edge of what clips it. A box of
    // no width to speak of holds words for a screen reader alone.
    const clipOf = (element) => {
      let [left, right] = [0, width];
      for (let at = element; at && at !== document.documentElement; at = at.parentElement) {
        if (getComputedStyle(at).overflowX === 'visible') continue;
        const box = at.getBoundingClientRect();
        [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
      }
      return { left, right };
    };
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      if (text.data.trim() === '' || !shown(text.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const words = range.getBoundingClientRect();
      if (words.width === 0 || words.right <= 0 || words.left >= width) continue;
      const { left, right } = clipOf(text.parentElement);
      if (right - left > 2 && (words.right > right + 1 || words.left < left - 1)) found.push(`the words of ${named(text.parentElement)} reach ${Math.round(words.left)}–${Math.round(words.right)} px and are cut off at ${Math.round(left)}–${Math.round(right)} px`);
    }

    // A details still closed, whose content paper does not show.
    for (const details of document.querySelectorAll('details:not([open])')) {
      if (shown(details)) found.push(`${named(details)} is closed on paper`);
    }

    // Content shown on screen that paper hides, not a control: each element
    // hidden on paper whose parent is shown there, and that shows on screen.
    // Of the frame, paper has the header's logo, or the site's title, and none
    // of its links nor the footer. Of an embed it has the address, and not the
    // question the panel asks on screen.
    const CONTROLS = 'button, input, select, textarea, label, form, nav, dialog, [role="dialog"], .kz-pager, [class*="kz-consent"], [class*="kz-embed-allow"], .kz-embed-question, .kz-embed-storage, .kz-search-box, [data-konzilo-print-control], .kz-skip-link, .kz-header-cta, .kz-footer';
    for (const element of all) {
      if (!('printCheckScreen' in element.dataset) || shown(element)) continue;
      if (element.parentElement && !shown(element.parentElement) && element.parentElement !== document.body) continue;
      if (element.matches(CONTROLS) || element.closest(CONTROLS)) continue;
      if (element.textContent.trim() === '' && !element.querySelector('img, svg, picture, video, iframe')) continue;
      found.push(`${named(element)}, shown on screen, is hidden on paper: "${element.textContent.trim().slice(0, 60)}"`);
    }

    // The main content, and the links in it that take a note, by ADR 0085's rules.
    const mains = document.querySelectorAll('[data-konzilo-main]').length === 1 ? document.querySelectorAll('[data-konzilo-main]') : document.querySelectorAll('main');
    const main = mains.length === 1 ? mains[0] : null;
    // What the main content leaves out, and what the consent's script puts in an embed's panel
    // once the page runs, its question and its link to the cookie policy, which no build sees.
    const LEFT_OUT = 'nav, dialog, template, script, style, [data-konzilo-consent-objection], [data-konzilo-whole], [data-konzilo-beside], .kz-pager, [data-konzilo-print], .kz-embed > [class*="kz-embed-"]';
    const onOrigin = (href) => {
      const url = new URL(href, location.href);
      return url.origin === location.origin ? new URL(`${url.pathname}${url.search}${url.hash}`, publicOrigin) : url;
    };
    const here = onOrigin(location.href);
    const bare = (url) => `${url.host}${url.pathname.replace(/\/$/, '')}${url.search}${url.hash}`;
    const isAddress = (words, url) => [words, `https://${words}`].some((candidate) => {
      try {
        const read = new URL(candidate);
        return /^https?:$/.test(read.protocol) && bare(read) === bare(url);
      } catch {
        return false;
      }
    });
    const readable = (url) => {
      try {
        return decodeURI(url.href);
      } catch {
        return url.href;
      }
    };
    const expected = new Map();
    const marks = [];
    if (main) {
      for (const link of main.querySelectorAll('a[href]')) {
        if (link.closest(LEFT_OUT) || !main.contains(link)) continue;
        const url = onOrigin(link.getAttribute('href'));
        if (!/^https?:$/.test(url.protocol)) continue;
        if (url.origin === here.origin && url.pathname === here.pathname && url.search === here.search) continue;
        const words = link.textContent.trim();
        if (words !== '' && !/\s/.test(words) && isAddress(words, url)) continue;
        const address = readable(url);
        if (!expected.has(address)) expected.set(address, expected.size + 1);
        marks.push({ link, number: expected.get(address) });
      }
    }
    for (const { link, number } of marks) {
      const next = link.nextElementSibling;
      if (!next?.matches('.kz-link-note') || next.textContent !== `[${number}]`) found.push(`the link "${link.textContent.trim().slice(0, 40)}" to ${link.getAttribute('href')} is not followed by its note [${number}]`);
      else if (!shown(next)) found.push(`the note [${number}] after "${link.textContent.trim().slice(0, 40)}" does not print`);
    }
    const notes = main ? [...main.querySelectorAll('.kz-link-note')] : [];
    if (notes.length !== marks.length) found.push(`the main content holds ${notes.length} link notes for ${marks.length} links that take one`);
    const list = main?.querySelector(':scope > .kz-link-notes');
    const items = list ? [...list.querySelectorAll('.kz-link-notes-item')].map((item) => item.textContent) : [];
    const wanted = [...expected].map(([address, number]) => `[${number}] ${address}`);
    if (JSON.stringify(items) !== JSON.stringify(wanted)) found.push(`the list of addresses holds ${JSON.stringify(items)}, not ${JSON.stringify(wanted)}`);
    if (list && (!shown(list) || list.nextElementSibling !== null)) found.push('the list of addresses does not print last in the main content');
    if (list && list.querySelector('.kz-link-notes-heading')?.textContent !== listHeading) found.push(`the list of addresses is not headed "${listHeading}"`);
    if (!list && document.querySelector('.kz-link-notes')) found.push('a list of addresses stands outside the main content\'s end');

    // A pager printed, and a paged list's line.
    for (const pager of document.querySelectorAll('.kz-pager')) {
      if (shown(pager)) found.push(`${named(pager)} prints`);
    }
    const lines = [...document.querySelectorAll('.kz-printed-page')];
    if (said === null) {
      if (lines.length > 0) found.push(`a page of no paged list prints the line "${lines[0].textContent}"`);
    } else if (lines.length !== 1) {
      found.push(`the paged list prints ${lines.length} lines, not one`);
    } else if (lines[0].textContent !== said || !shown(lines[0]) || !lines[0].previousElementSibling?.matches('.kz-pager')) {
      found.push(`the paged list's line says "${lines[0].textContent}"${shown(lines[0]) ? '' : ', and does not print'}, not "${said}" right after its pager`);
    }
    return { faults: found, elements: all.length };
  }, { width: SHEET_WIDTH, publicOrigin: origin, heading, expectedLine: expectedLine ?? null });
  await page.emulateMedia({ media: null });
  return { faults, elements: Math.max(elements, onScreen) };
}

// The sheets of a PDF with nothing on them, by their numbers from 1, and how many it has:
// { blank, sheets }. A sheet with neither text nor a picture is blank.
export async function blankSheets(pdf) {
  const loading = getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, isEvalSupported: false });
  const document = await loading.promise;
  const blank = [];
  const pictures = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat]);
  for (let number = 1; number <= document.numPages; number += 1) {
    const sheet = await document.getPage(number);
    const text = (await sheet.getTextContent()).items.some((item) => (item.str ?? '').trim() !== '');
    const drawn = (await sheet.getOperatorList()).fnArray.some((op) => pictures.has(op));
    if (!text && !drawn) blank.push(number);
  }
  const sheets = document.numPages;
  await loading.destroy();
  return { blank, sheets };
}
