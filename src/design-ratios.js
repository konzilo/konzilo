// The aspect ratios of the contexts a site draws images in, for the frames an editor places an
// image's focal point by (ADR 0022, image/frames.js). They are the site's design's, with those the
// site's own configuration gives in konzilo({ images }) over them (astro/drawn-design.js), so they
// are read where the site's code is installed, as the editor's configuration is written
// (bin/konzilo-cms.js), from that configuration as Astro loads it (astro/site-config.js).

// Each context's ratio where it has one, { gallery: '4:3' }, from the site's Astro configuration as
// siteAstroConfig() gives it; none for a site without one.
export function designRatios(astro) {
  const contexts = astro?.drawn?.images ?? {};
  return Object.fromEntries(Object.entries(contexts).filter(([, context]) => typeof context?.ratio === 'string').map(([context, { ratio }]) => [context, ratio]));
}
