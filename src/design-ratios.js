// The aspect ratios a site's design names for the contexts it draws images in, for the frames an
// editor places an image's focal point by (ADR 0022, image/frames.js). The design hands them to
// konzilo({ images }) in the site's Astro configuration, which the integration it returns keeps as
// `imageContexts`, so they are read where the site's code is installed, as the editor's
// configuration is written (bin/konzilo-cms.js), from that configuration as Astro loads it
// (astro/site-config.js).

// Each context's ratio that the site's design names, { card: '1:1' }, from its Astro
// configuration as siteAstroConfig() gives it; none for a site without one.
export function designRatios(astro) {
  const contexts = astro?.konzilo?.imageContexts ?? {};
  return Object.fromEntries(Object.entries(contexts).filter(([, context]) => typeof context?.ratio === 'string').map(([context, { ratio }]) => [context, ratio]));
}
