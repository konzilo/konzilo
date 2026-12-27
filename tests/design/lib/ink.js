import { inflateSync } from 'node:zlib';
// A browser's screenshot, as pixels: read here, so that no test needs an image library.
// Decodes an 8-bit RGB or RGBA PNG, as a browser's screenshot is.
export function decodePng(buffer) {
  let offset = 8, width, height, channels;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = { 2: 3, 6: 4 }[body[9]]; if (body[8] !== 8 || !channels || body[12]) throw new Error('Unsupported PNG'); }
    if (type === 'IDAT') data.push(body);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y ? pixels[(y - 1) * stride + x - channels] : 0;
      let add = 0;
      if (filter === 1) add = a; else if (filter === 2) add = b; else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      pixels[y * stride + x] = (value + add) & 255;
    }
  }
  return { width, height, channels, pixels };
}
// What in the image differs from its top-left pixel: the bounds of the ink, in image pixels.
export function inkBounds({ width, height, channels, pixels }, threshold = 96) {
  let top = Infinity, bottom = -1, left = Infinity, right = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let difference = 0;
    for (let c = 0; c < 3; c++) difference = Math.max(difference, Math.abs(pixels[(y * width + x) * channels + c] - pixels[c]));
    if (difference >= threshold) { top = Math.min(top, y); bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
  }
  return bottom < 0 ? null : { top, bottom: bottom + 1, left, right: right + 1 };
}

/**
 * A computed colour as `[red, green, blue, alpha]`, the first three from 0 to 255 and the last to two decimals, whether
 * the browser writes it as `rgb(…)` or, one the stylesheet made of another, as `color(srgb …)`.
 */
export function channelsOf(colour) {
  const [r, g, b, a = 1] = colour.replace('color(srgb', '').match(/[\d.]+(?:e-?\d+)?/g).map(Number);
  return [...[r, g, b].map((channel) => (colour.startsWith('color(') ? Math.round(channel * 255) : channel)), Math.round(a * 100) / 100];
}

/** The contrast between two colours, each as its red, green and blue from 0 to 255, as WCAG 2 counts it. */
export function contrast(one, other) {
  const luminance = (colour) => colour.slice(0, 3).map((channel) => channel / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)).reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

// How far apart two screenshots are, square by square of BLOCK pixels: the largest difference of a square's mean in a
// channel, in levels of 255. An engine samples a picture a little differently as an <img> and as a background, a few
// levels at a pixel, which a square's mean evens out, while a picture moved by a single pixel moves every edge in it.
// The three engines draw the two within about three levels of each other, `ALIKE` with room to spare, and a missing or a
// second scrim, or text under the picture, tens of levels apart.
const BLOCK = 16;
export const ALIKE = 4;
export function apart(one, other) {
  if (one.width !== other.width || one.height !== other.height) throw new Error(`the screenshots differ in size: ${one.width} × ${one.height} and ${other.width} × ${other.height}`);
  let worst = 0;
  for (let top = 0; top + BLOCK <= one.height; top += BLOCK) for (let left = 0; left + BLOCK <= one.width; left += BLOCK) {
    for (let channel = 0; channel < 3; channel++) {
      let sum = 0;
      for (let y = top; y < top + BLOCK; y++) for (let x = left; x < left + BLOCK; x++) {
        sum += one.pixels[(y * one.width + x) * one.channels + channel] - other.pixels[(y * other.width + x) * other.channels + channel];
      }
      worst = Math.max(worst, Math.abs(sum) / BLOCK ** 2);
    }
  }
  return worst;
}
