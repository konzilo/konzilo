// The making of one small picture, in the process thumbnails.js has for it. The service needs no picture
// code to say how publishing stands, so only this process loads it.

import sharp from 'sharp';

import { MOST_PIXELS, pixelsOf } from '../format/pixels.js';

const LONGEST_SIDE = 640;
const QUALITY = 70;

/**
 * The small picture of a raster original.
 * @param {Buffer} bytes
 * @returns {Promise<{ picture?: Buffer, tooLarge?: true }>} None of a file that is no whole image, and
 *   `tooLarge` of one with more pixels than sharp opens.
 */
export async function smallPicture(bytes) {
  try {
    return { picture: await sharp(bytes).rotate().resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').webp({ quality: QUALITY }).toBuffer() };
  } catch {
    return await pixelsOf(bytes) > MOST_PIXELS ? { tooLarge: true } : {};
  }
}
