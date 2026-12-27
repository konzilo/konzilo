import { tag } from '../render/html.js';
import { icons } from './icon-set.js';

/**
 * An icon as large as the text, hidden from a screen reader unless it has a label.
 * @param {string} name One of the icons of icon-set.js.
 * @param {string} [className] Its classes besides its own.
 * @param {string} [label] What it says, as an image of that name.
 * @param {Record<string, string>} [attributes] Any attribute besides.
 */
export function iconHtml(name, className, label, attributes = {}) {
  if (!Object.hasOwn(icons, name)) throw new TypeError(`Unknown icon: ${name}`);
  const classes = ['kz-icon', ...String(className ?? '').split(/\s+/).filter(Boolean)].join(' ');
  const said = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' };
  return tag('svg', { ...attributes, class: classes, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', ...said, focusable: 'false' }, icons[name]);
}
