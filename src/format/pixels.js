// How many pixels a raster opens to, which its size in bytes says nothing of.

import sharp from 'sharp';

// The most pixels an image has, sharp's own limit: one with more is opened by nobody.
export const MOST_PIXELS = 0x3fff ** 2;

/** How many pixels a raster has, as its own first bytes say, or null where they cannot be read. */
export async function pixelsOf(bytes) {
  try {
    const { width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
    return width * height;
  } catch {
    return null;
  }
}
