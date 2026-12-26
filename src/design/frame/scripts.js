// A script written in the page that loads a polyfill, from `src`, only where the browser lacks what it gives, as `code`
// tests. The code reads the address as `src`.

import { tag } from '../render/html.js';

const literal = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

export const polyfillScript = (name, src, code) => tag('script', { 'data-konzilo-polyfill': name }, `(function(){const src = ${literal(src)};\n${code}})();`);
