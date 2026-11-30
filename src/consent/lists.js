// The service registry's fixed lists, which registry.js gives with the rest of
// its format: in a module of their own, which imports nothing, so that a check
// that runs in a browser, such as the editor's Services form at Save, takes them
// without the revision's hash, which needs Node.

// The consent categories, in the order a visitor meets them. Necessary is
// always on.
export const CATEGORIES = Object.freeze(['necessary', 'functional', 'statistics', 'marketing']);

// What a service stores in the visitor's browser is one of these kinds.
export const STORAGE_KINDS = Object.freeze(['cookie', 'localStorage', 'sessionStorage', 'other']);

// The kinds of request a service's hosts are reached by, each the source
// list of a directive of the security policy: script-src, frame-src,
// connect-src, img-src, style-src and font-src.
export const HOST_KINDS = Object.freeze(['scripts', 'frames', 'connections', 'images', 'styles', 'fonts']);

// What a transfer of personal data outside the EU and EEA rests on: an
// adequacy decision of the Commission (for the US, the provider's
// certification under the EU–US Data Privacy Framework), standard
// contractual clauses, or binding corporate rules.
export const SAFEGUARDS = Object.freeze(['adequacy', 'scc', 'bcr']);

// A lifetime: until the browser session ends, without an end, or an ISO
// 8601 duration of one unit, such as P12M or PT30M.
export const LIFETIME = /^(session|persistent|P[1-9][0-9]*[YMWD]|PT[1-9][0-9]*[HMS])$/;
