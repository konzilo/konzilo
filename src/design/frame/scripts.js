// A script written in the page that loads a polyfill, from `src`, only where the browser lacks what it gives, as `code`
// tests before it runs FETCH, which reads the address as `src`.

import { tag } from '../render/html.js';

// Fetches the polyfill. Without it the page stands as it does with no script at all, so one that never comes, as where
// the page is left meanwhile, is held here; Firefox would report it as an error of the page's.
export const FETCH = 'import(src).catch(() => {});';

const literal = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

export const polyfillScript = (name, src, code) => tag('script', { 'data-konzilo-polyfill': name }, `(function(){const src = ${literal(src)};\n${code}})();`);
