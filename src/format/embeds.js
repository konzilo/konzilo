// The key of a post's content file that holds what its videos' services said of them, which the
// intake alone writes and the page's structured data reads (ADR 0090): a list, in the body's
// order, each { address, name, thumbnailUrl, uploadDate, duration, description }, the last two
// where the service gave them.
export const VIDEO_FACTS = 'videoFacts';

// What the site embeds for an address: { service, name, player, ratio |
// height, allow, video }, the service's key and name, the address of its player and
// the player's frame (a CSS aspect ratio, or a height in pixels), when the
// address has a form one of the rule data's services takes; or { reason }, by its
// name in the core's catalogues and the values that fill it (refusals.js).
// `video`, { oembed }, only for a video, where the service's `video` says it is one and the form
// does not say otherwise, as a playlist's does: `oembed`, the address of the service's oEmbed
// endpoint, which its video's facts for the structured data are asked at, or null for a service
// with none, whose videos are not marked up (ADR 0090).
//
// Each form is a regular expression whose named groups fill the `{name}`s
// of its player and its ratio.
export function embedOf(address, rules) {
  const { services, refusal } = rules.embeds;
  for (const [key, service] of Object.entries(services)) {
    for (const form of service.addresses) {
      const match = new RegExp(form.pattern).exec(address);
      if (!match) continue;
      const fill = (template) => template.replace(/\{(\w+)\}/g, (_, name) => match.groups?.[name] ?? '');
      const height = form.height ?? service.height;
      const frame = height ? { height } : { ratio: fill(form.ratio ?? service.ratio) };
      const video = service.video && form.video !== false ? { video: { oembed: service.video.oembed ?? null } } : {};
      return { service: key, name: service.name, player: fill(form.player), ...frame, allow: service.allow, ...video };
    }
  }
  let host;
  try {
    host = new URL(address).hostname.toLowerCase();
  } catch {
    return { reason: { name: 'refusal.embed-address', values: { address } } };
  }
  // A service's hosts are its domains, each with every host under it.
  const known = Object.values(services).find((service) => service.hosts.some((domain) => host === domain || host.endsWith(`.${domain}`)));
  if (known) return { reason: { name: known.refusal.name, values: {} } };
  return { reason: { name: refusal.name, values: { host, services: { and: Object.values(services).map((service) => service.name) } } } };
}

