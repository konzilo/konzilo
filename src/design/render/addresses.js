// The addresses a template hands a part, which may come from a field an editor fills in: one a browser would run as code
// is none (../../format/link-address.js), and the page's warning says so, by what has it.

import { isJavaScript, linkAddress } from '../../format/link-address.js';

// A text of a site's as a warning writes it, in quotation marks and cut where it is long.
export const inQuotes = (text) => JSON.stringify(String(text).length > 80 ? `${String(text).slice(0, 80)}…` : String(text));

const saysCode = (what, address) => `${what} has the address ${inQuotes(address)}, which a browser would run as code: it is taken as none`;

/**
 * An address a template gives, or undefined where it gives none, or one a browser would run as code.
 * @param {unknown} address
 * @param {string} what What has it, as the warning names it.
 * @param {(message: string) => void} warn
 */
export function addressOf(address, what, warn) {
  if (isJavaScript(address)) warn(saysCode(what, address));
  return linkAddress(address);
}

/**
 * The props of a part whose links stand at many places in them, such as a header's, without each `href` a browser would
 * run as code; every other value as it is.
 * @param {unknown} given
 * @param {(message: string) => void} warn
 */
export function withoutCode(given, warn) {
  if (Array.isArray(given)) return given.map((one) => withoutCode(one, warn));
  if (given === null || typeof given !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(given))) return given;
  const code = isJavaScript(given.href);
  if (code) warn(saysCode(given.label ? `the link ${inQuotes(given.label)}` : 'a link', given.href));
  return Object.fromEntries(Object.entries(given).filter(([name]) => !(code && name === 'href')).map(([name, value]) => [name, withoutCode(value, warn)]));
}
