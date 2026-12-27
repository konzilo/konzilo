import { FETCH } from '../frame/scripts.js';

/**
 * The loader a following menu ends with: where the browser lacks CSS scroll markers, it fetches the polyfill that marks
 * the link of the section being read, and elsewhere it does nothing. Its text is the same on every page of a build, as
 * the content security policy needs, and the offline copies find the polyfill's address in it.
 * @param {string} src The polyfill's address, as scroll-markers-loader.js imports `scroll-markers-polyfill.js?url&no-inline`.
 */
export function followingMenuLoader(src) {
  return `<script data-konzilo-polyfill="scroll-markers">(function(){const src = ${JSON.stringify(src)};\nif (!CSS.supports('scroll-target-group: auto')) ${FETCH}})();</script>`;
}
