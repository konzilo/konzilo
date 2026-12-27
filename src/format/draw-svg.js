// An SVG drawn by sharp at a size asked for: by the site's build, for a sharing image and for its icons,
// and by the intake, which tries each drawing once before the build has to.

// The most pixels a drawing is drawn in, and the longest side sharp draws one with, so that one very wide or
// very high, which covers a sharing image only at many times its size, is drawn smaller than asked for
// rather than not at all.
const MOST_PIXELS = 50_000_000;
const LONGEST_SIDE = 32_767;
const DENSEST = 100_000;

// The density at which sharp draws the SVG at least `width` wide and `height` high, either of which may be
// absent, or as large as it may be drawn. sharp draws a size in pixels in proportion to the density, and
// one in a unit of length, such as mm, in proportion to its square.
async function densityFor(sharp, input, { width, height }) {
  const at = async (density) => sharp(input, { density, limitInputPixels: false, unlimited: true }).metadata();
  // One larger than sharp draws at its own size is measured at the least density there is.
  const base = await at(72).then(() => 72, () => 1);
  const own = await at(base);
  const twice = await at(base * 2);
  const power = Math.max(1, Math.log2(twice.width / own.width));
  const needed = (size) => Math.max(...[[width, size.width], [height, size.height]].filter(([wanted]) => wanted).map(([wanted, has]) => wanted / has), 1e-6);
  const most = Math.min(LONGEST_SIDE / Math.max(own.width, own.height), Math.sqrt(MOST_PIXELS / (own.width * own.height)));
  const densest = Math.min(DENSEST, base * (most * 0.999) ** (1 / power));
  const within = (density) => Math.max(1, Math.min(densest, density));
  let density = within(base * needed(own) ** (1 / power));
  for (let tries = 0; tries < 4 && density < densest; tries += 1) {
    const short = needed(await at(density));
    if (short <= 1) break;
    density = within(density * short ** (1 / power) * 1.001);
  }
  return density;
}

/**
 * The SVG `input` as a PNG at least `width` wide and `height` high, either of which may be absent, or at its
 * own size without either; smaller where that would be more pixels than a drawing is drawn in. Throws where
 * sharp cannot draw it.
 */
export async function drawSvg(input, { width, height } = {}) {
  const { default: sharp } = await import('sharp');
  const density = width || height ? await densityFor(sharp, input, { width, height }) : 72;
  return sharp(input, { density, unlimited: true }).png().toBuffer();
}
