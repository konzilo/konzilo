// The structured data of a page: one JSON-LD graph, which the
// integration's Head component writes as the page's one
// `<script type="application/ld+json">`, from the values its search and
// sharing tags are made of (search-and-sharing.js). Each node has a stable
// `@id` on the public host, by which the others name it:
//
// - `<origin>/#website`, the WebSite: the site's title and description, its
//   address, its language and its publisher;
// - `<origin>/#publisher`, the publisher of the Search and sharing
//   settings, an Organization or a Person: its name, the site's address, the
//   site's logo (an Organization's `logo`, a Person's `image`), its
//   profiles, email, telephone, postal address, organisation number
//   (`taxID`) and VAT number (`vatID`);
// - `<page address>#webpage`, the page, typed by its structured data type
//   when that is a kind of web page, else a WebPage, or on an author's page
//   a ProfilePage: its title tag, meta description, address, website,
//   language, image and, where its type declares them, its date and last
//   change; what it is about as its `mainEntity`, on an author's page the
//   author; its videos as its `video`; and, where its body holds questions
//   and answers, FAQPage beside its own type and each question among what it
//   is about, after what it was about already (ADR 0090);
// - `<page address>#article`, for the Article types alone, the article the
//   page holds: the post's title, the description, its date and last change,
//   its image, its authors as its author, in the order its editor gave them,
//   or the publisher where it has none, and the publisher as its publisher;
// - `<origin>/#author-<slug>`, each of an article's authors (authors.js), a
//   Person: its name, its page's address where the authors have pages, and
//   its term's image, its portrait, where it has one; on the author's own
//   page, its biography as its `description` too;
// - the nodes a type's mapped fields give (mapped-graph.js): a job posting, an event or an office,
//   which the page names as its `mainEntity`, and the offices a job posting or an event names as
//   its place;
// - `<page address>#video-<n>`, from 1, each video of the body that its
//   service gave facts of, a VideoObject: its name, description, thumbnail,
//   day, duration and player;
// - `<page address>#primaryimage`, the image the page shares, as its head's
//   sharing tags give it, with its size and its alt text as its caption;
// - `<page address>#breadcrumb`, the BreadcrumbList of the page's
//   breadcrumbs (breadcrumb-levels.js), which its web page names
//   as its `breadcrumb`: a ListItem for each level, from the start page to
//   the page itself, with its position from 1, its name and its address on
//   the public host.
//
// A value the site has not got is left out, and so is a node with nothing
// to say: the article on a page of another type, the image on a page that
// shares none, the breadcrumbs on the start page.

// A kind of web page is the page's own node's type, and a kind of article gives the page an
// article node (built-in-types.js).
import { isKindOfArticle, isKindOfWebPage } from '../format/built-in-types.js';

// The type of an author's page, about one person (ADR 0090), which no post's type offers.
const PROFILE_PAGE = 'ProfilePage';

// The type a page gains beside its own where its body holds questions and answers (ADR 0090).
const FAQ_PAGE = 'FAQPage';

// The graph of a page, as JSON-LD: `page`, { title, description, schema,
// headline, published, modified }, its title tag, meta description,
// structured data type, which makes it an article's where it is a kind of
// article, the post's title (none on a page of the site's own) and its date
// and last change as Open Graph writes them, each '' where the page has none; `url`, its canonical address; `origin`, the public
// host's; `languageTag`, the site's language tag; `siteTitle`, the site's title;
// `search`, the Search and sharing settings; `image`, the image it shares,
// { src, width, height, alt }, or null; `logo`, the site's logo in the same
// form, or null; `breadcrumbs`, the page's levels, each { name, url }, its
// name and its address on the public host, none on the start page;
// `authors`, an article's authors, in order, each { name, slug, url, image },
// its page's address on the public host or null, and its portrait in the
// form of `image`, or null; none on another page.
//
// `profile`: on an author's page, the author it is about, { name, slug, url, description,
// image }, its page's address, its biography and its portrait in the form of `image`, or null.
// `mainEntity`: a node, with its `@id`, that the page is about, written into the graph and named
// by the page as its `mainEntity`, or null, such as the job posting, the event or the office a type's
// mapped fields give (mappedGraph() of mapped-graph.js). `nodes`: the nodes written after it that the
// page does not name, such as the offices a job posting names as its place. `videos`: the videos
// the page's body embeds that are marked up, in order, each { name, description, thumbnailUrl,
// uploadDate, duration, embedUrl }.
// `questions`: the questions and answers its body holds (format/questions.js), in order, each
// { name, answer }.
export function structuredData({ page, url, origin, languageTag, siteTitle, search = {}, image = null, logo = null, breadcrumbs = [], authors = [], profile = null, mainEntity = null, nodes: beside = [], videos = [], questions = [] }) {
  const home = new URL('/', origin).href;
  const website = { '@id': `${home}#website` };
  const publisher = { '@id': `${home}#publisher` };
  const webpage = { '@id': `${url}#webpage` };
  const primaryImage = image && { '@id': `${url}#primaryimage` };
  const breadcrumb = breadcrumbs.length > 0 && { '@id': `${url}#breadcrumb` };
  // A post whose structured data type is a kind of article has an article node of that type.
  const article = isKindOfArticle(page.schema);
  const people = article ? authors.map((author) => ({ ...author, '@id': `${home}#author-${author.slug}` })) : [];
  // What the page is about: the author of a profile page, and a node another part gives.
  const person = profile && present({ '@type': 'Person', '@id': `${home}#author-${profile.slug}`, name: profile.name, url: profile.url, description: profile.description, image: profile.image && imageObject(profile.image) });
  const entities = [person, mainEntity].filter(Boolean);
  const pageType = profile ? PROFILE_PAGE : isKindOfWebPage(page.schema) ? page.schema : 'WebPage';
  const movies = videos.map((video, index) => present({
    '@type': 'VideoObject',
    '@id': `${url}#video-${index + 1}`,
    name: video.name,
    description: video.description,
    thumbnailUrl: video.thumbnailUrl,
    uploadDate: video.uploadDate,
    duration: video.duration,
    embedUrl: video.embedUrl,
  }));
  const nodes = [
    present({
      '@type': 'WebSite',
      ...website,
      url: home,
      name: siteTitle,
      description: search.description,
      inLanguage: languageTag,
      publisher,
    }),
    publisherNode(search.publisher ?? {}, { ...publisher, url: home }, logo),
    withQuestions(present({
      '@type': pageType,
      ...webpage,
      url,
      name: page.title,
      description: page.description,
      isPartOf: website,
      breadcrumb,
      inLanguage: languageTag,
      primaryImageOfPage: primaryImage,
      datePublished: page.published,
      dateModified: page.modified,
      mainEntity: entities.length === 0 ? null : entities.length === 1 ? { '@id': entities[0]['@id'] } : entities.map((entity) => ({ '@id': entity['@id'] })),
      video: movies.map((movie) => ({ '@id': movie['@id'] })),
    }), questions),
    article && present({
      '@type': page.schema,
      '@id': `${url}#article`,
      headline: page.headline,
      description: page.description,
      datePublished: page.published,
      dateModified: page.modified || page.published,
      image: primaryImage,
      author: people.length > 0 ? people.map((person) => ({ '@id': person['@id'] })) : publisher,
      publisher,
      mainEntityOfPage: webpage,
      inLanguage: languageTag,
    }),
    ...people.map((one) => present({ '@type': 'Person', '@id': one['@id'], name: one.name, url: one.url, image: one.image && imageObject(one.image) })),
    ...entities,
    ...beside,
    ...movies,
    image && { ...imageObject(image), ...primaryImage },
    breadcrumb && {
      '@type': 'BreadcrumbList',
      ...breadcrumb,
      itemListElement: breadcrumbs.map(({ name, url: item }, index) => ({ '@type': 'ListItem', position: index + 1, name, item })),
    },
  ];
  return { '@context': 'https://schema.org', '@graph': nodes.filter(Boolean) };
}

// The page's node, `node`, with the questions and answers its body holds, `questions`, each
// { name, answer }: where there are any, its type a list with FAQPage beside its own, so that it
// keeps what it is, and each a Question among what it is about, after what it was about already,
// as a list; the node as it is where there are none (ADR 0090).
export function withQuestions(node, questions = []) {
  if (questions.length === 0) return node;
  const asked = questionNodes(questions);
  const before = node.mainEntity === undefined ? [] : [node.mainEntity].flat();
  return { ...node, '@type': [...[node['@type']].flat().filter((type) => type !== FAQ_PAGE), FAQ_PAGE], mainEntity: [...before, ...asked] };
}

// Questions and answers, each { name, answer }, as Question nodes, each answer the text of its
// Answer.
export function questionNodes(questions) {
  return questions.map(({ name, answer }) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text: answer } }));
}

// The graph as the text of its script in the page: JSON, with every `<`
// escaped, so that no text in it can end the script or open a comment.
export function graphScript(graph) {
  return JSON.stringify(graph).replace(/</g, '\\u003c');
}

// Whether a node of a graph is its page's node, `<page address>#webpage`.
export const isPageNode = (node) => String(node?.['@id']).endsWith('#webpage');

// A JSON-LD script with no other attribute, as the head writes its graph.
const PLAIN_SCRIPT = /(<script type="application\/ld\+json">)([\s\S]*?)<\/script>/g;

// The head's graph in a page's HTML `html`, found by what it holds: the first JSON-LD script with
// no other attribute whose `@graph` holds a page node, its `@id` ending in `#webpage`. It gives
// { graph, replacedBy(graph) }, the graph parsed and the page's HTML with the graph given in its
// place, or null where the page has none. A site's own JSON-LD, or a script that is no JSON, is
// passed over and left as it is.
export function headGraph(html) {
  for (const { 0: whole, 1: open, 2: json, index } of html.matchAll(PLAIN_SCRIPT)) {
    let graph;
    try {
      graph = JSON.parse(json);
    } catch {
      continue;
    }
    if (!Array.isArray(graph?.['@graph']) || !graph['@graph'].some(isPageNode)) continue;
    const start = index + open.length;
    const end = index + whole.length - '</script>'.length;
    return { graph, replacedBy: (changed) => `${html.slice(0, start)}${graphScript(changed)}${html.slice(end)}` };
  }
  return null;
}

// The publisher, as the Search and sharing settings give it, an
// Organization unless they say Person, with `@id` and `url`, `named`.
function publisherNode(publisher, named, logo) {
  const kind = publisher.kind === 'Person' ? 'Person' : 'Organization';
  const address = present({
    streetAddress: publisher.street,
    postalCode: publisher.postalCode,
    addressLocality: publisher.locality,
    addressCountry: publisher.country,
  });
  return present({
    '@type': kind,
    '@id': named['@id'],
    name: publisher.name,
    url: named.url,
    // schema.org gives an Organization a logo, and a Person an image.
    [kind === 'Person' ? 'image' : 'logo']: logo && imageObject(logo),
    sameAs: profiles(publisher.profiles),
    email: publisher.email,
    telephone: publisher.telephone,
    address: Object.keys(address).length === 0 ? null : { '@type': 'PostalAddress', ...address },
    taxID: publisher.organisationNumber,
    vatID: publisher.vatNumber,
  });
}

// The publisher's profiles, one address per line as the Admin wrote them:
// each https address, as written, in order; a line that is none is left out.
function profiles(text = '') {
  return text.split('\n').map((line) => line.trim()).filter((line) => {
    try {
      return new URL(line).protocol === 'https:';
    } catch {
      return false;
    }
  });
}

// An image, { src, alt }, as Astro reads it, the site's logo, an author's portrait or an office's
// image, at its address on the public host `origin`, as Astro's image pipeline makes it by
// `getImage`, in its own size and kind: a picture as a WebP, a drawing as an SVG.
export async function ownImage({ src, alt }, origin, getImage) {
  const made = await getImage({ src });
  return { src: new URL(made.src, origin).href, width: made.attributes.width, height: made.attributes.height, alt };
}

// An image, { src, width, height, alt }, as an ImageObject: its address on
// the public host, its size in pixels and its alt text as its caption.
export function imageObject({ src, width, height, alt }) {
  return present({ '@type': 'ImageObject', url: src, contentUrl: src, width, height, caption: alt });
}

// A node with only the values it has: none of undefined, null, false, ''
// or an empty list.
export function present(node) {
  return Object.fromEntries(Object.entries(node).filter(([, value]) => value !== undefined && value !== null && value !== false && value !== '' && !(Array.isArray(value) && value.length === 0)));
}
