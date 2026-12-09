// The integration's middleware, through which every page passes once it is drawn (index.js): each
// page is drawn within a record of its own, and its HTML gains, in its structured data, the
// offices its lists showed, on a site with an office's type (page-graph.js, ADR 0089), and the
// questions and answers its template drew outside its body (drawn-questions.js, ADR 0090).
// Anything but a page, such as a feed, is passed on as it is.

import { withDrawnQuestions } from './drawn-questions.js';
import { withListedOffices, withPageRecord } from './page-graph.js';

export async function onRequest(context, next) {
  return withPageRecord(async (record) => {
    const response = await next();
    if (!(response.headers.get('content-type') ?? '').startsWith('text/html')) return response;
    // The page is drawn as its HTML is read, its lists among it.
    const html = withDrawnQuestions(await withListedOffices(await response.text(), record));
    return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });
  });
}
