import { icons } from './icon-set.js';

const attribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// An Icon's markup as a string, exactly as Icon.astro writes it, for a site that writes HTML at build: decorative, and
// with a `label` an image of that name.
export function iconHtml(name, className, label) {
  if (!Object.hasOwn(icons, name)) throw new TypeError(`Unknown icon: ${name}`);
  const classes = ['kz-icon', ...String(className ?? '').split(/\s+/).filter(Boolean)].join(' ');
  return `<svg class="${attribute(classes)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ${label ? `role="img" aria-label="${attribute(label)}"` : 'aria-hidden="true"'} focusable="false">${icons[name]}</svg>`;
}
