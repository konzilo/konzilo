// The integration's middleware on a site with an office's type, which the integration adds to no
// other site (index.js): each page is drawn within a record of its own, and its HTML gains the
// offices its lists showed in its structured data once it is drawn (page-graph.js, ADR 0089).
// Anything but a page, such as a feed, is passed on as it is.

import { withListedOffices, withPageRecord } from './page-graph.js';

export async function onRequest(context, next) {
  return withPageRecord(async (record) => {
    const response = await next();
    if (!(response.headers.get('content-type') ?? '').startsWith('text/html')) return response;
    // The page is drawn as its HTML is read, its lists among it.
    const html = await withListedOffices(await response.text(), record);
    return new Response(html, { status: response.status, statusText: response.statusText, headers: response.headers });
  });
}
