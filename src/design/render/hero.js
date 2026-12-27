// A hero's band, for a hero in a body (render.js) and for an article's opening (parts.js) alike: which Surface it stands
// on and where its picture stands, by the design's settings, and its markup.
import { tag } from './html.js';

// The sides a picture may stand at, as the design's `hero.picture` names them.
const SIDES = ['start', 'end', 'start-bleed', 'end-bleed'];

/**
 * What the design makes of a hero with or without a picture.
 * @param {object} settings The design's settings of the hero.
 * @param {{ picture: boolean, surface?: string }} hero Whether it has a picture, and the Surface it is given itself,
 *   which goes before the design's.
 * @returns {{ behind: boolean, side: string | undefined, surface: string | undefined }} Whether the picture stands behind
 *   the text, which then stands on the Surface of a picture, or at which side of it, `end` where the design names none,
 *   since a chosen picture is never left out; and the Surface, none for the page's own.
 */
export function heroBand(settings, { picture, surface }) {
  const behind = picture && settings.picture === 'behind';
  const ground = behind ? `picture-${settings.overlay ?? 'dark'}` : surface ?? (settings.surface === 'none' ? undefined : settings.surface);
  return {
    behind,
    side: picture && !behind ? (SIDES.includes(settings.picture) ? settings.picture : 'end') : undefined,
    surface: ground && ground !== 'page' ? ground : undefined,
  };
}

/**
 * A hero's markup.
 * @param {{ surface?: string, side?: string, height?: string, place?: string, align?: string, class?: string }} choices
 *   The default of a choice has no attribute, and `side` is absent where no picture stands beside the text.
 * @param {{ text: Array, media?: string, behind?: string }} parts The HTML of its text, of the picture beside it, and of
 *   the picture behind it, which is the band's and stands after the text, which a screen reader meets first.
 */
export function heroHtml({ surface, side, height, place = 'center', align = 'start', class: className }, { text, media = '', behind = '' }) {
  return tag('section', {
    class: ['kz-band kz-hero', className].filter(Boolean).join(' '),
    'data-konzilo-surface': surface,
    'data-konzilo-picture': side,
    'data-konzilo-height': height,
    'data-konzilo-place': place === 'center' ? undefined : place,
    'data-konzilo-align': align === 'start' ? undefined : align,
  }, tag('div', { class: 'kz-band-content kz-hero-content' },
    tag('div', { class: 'kz-hero-text' }, text),
    media ? tag('div', { class: 'kz-hero-media' }, media) : ''), behind);
}
