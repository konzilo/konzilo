// An address a site's data holds, for a link a template draws of it. A browser runs a `javascript:`
// address as code where it is followed or loaded. No Content Security Policy can allow one, so a
// page that has one ends the build (../astro/content-security-policy.js), and whoever fills in a
// field may write one.

// Whether an address runs code as a browser reads it: its scheme after the spaces and controls at
// its edges, and without tabs and line breaks.
export const isJavaScript = (address) => /^javascript:/i.test(String(address ?? '').replace(/^[\0-\x20]+/, '').replace(/[\t\n\r]/g, ''));

// The address a field holds, without the space around it, or undefined where the field is empty or
// holds one a browser would run as code. It says nothing of whether anything answers there.
export function linkAddress(address) {
  const given = String(address ?? '').trim();
  return given === '' || isJavaScript(given) ? undefined : given;
}
