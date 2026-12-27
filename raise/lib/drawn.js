// How a site draws its pages after a raise (ADR 0014): by the names of classes and custom properties that
// Konzilo has now, in the site's own templates and styles too, since a rule by a name Konzilo had
// before styles nothing, which neither a build nor a page's text tells.

import { foreignInCss, foreignInHtml } from '../../tests/lib/names.js';
import { unescaped } from './person.js';

// A stylesheet without the names it gives animations: one of the site's own keeps its name, since the
// stylesheet that uses it holds it too.
const unanimated = (css) => css.replace(/(@(?:-\w+-)?keyframes)\s+[^{;]*/g, '$1 ');

// Each name of before that the pages the site shows at the addresses of `meets`, as raise/lib/held.js
// takes them, hold still, and those their stylesheets do, a line each.
export async function formerlyNamed({ origin, get }, meets) {
  const said = [];
  const sheets = new Set();
  for (const address of new Set(meets.map((one) => one.address))) {
    const answer = await get(`${origin.site}${address}`);
    const page = await answer.text();
    if (answer.status !== 200 || !answer.headers.get('content-type')?.startsWith('text/html')) continue;
    said.push(...foreignInHtml(page).map((name) => `the page ${address} has ${name}`));
    for (const [link] of page.matchAll(/<link\s[^>]*\brel="stylesheet"[^>]*>/g)) sheets.add(new URL(unescaped(/\shref="([^"]*)"/.exec(link)[1]), `${origin.site}${address}`).href);
  }
  if (sheets.size === 0) throw new Error('no page the site shows has a stylesheet, which so proves nothing of them');
  for (const sheet of sheets) said.push(...foreignInCss(unanimated(await (await get(sheet)).text())).map((name) => `the stylesheet ${new URL(sheet).pathname} has ${name}`));
  return said;
}
