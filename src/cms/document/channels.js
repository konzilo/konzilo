// The channels by which the document library entry's file field tells the entry's other fields of
// the file chosen, since a field writes only its own value (ADR 0063). One entry's form is open at a
// time.
//
// *Pages* is a field of its own, which draws nothing and writes the page count PDF.js read. *Cover*
// is a field of its own, which adds the picture of the first page as the entry's cover, unless the
// editor chose a cover of their own, which it keeps, saying so. Each is told once the PDF is read,
// or once an image is chosen, which has neither.

// A channel: what is told on it reaches each watcher of it.
function channel() {
  const watchers = new Set();
  return {
    tell(value) {
      for (const watcher of watchers) watcher(value);
    },
    watch(watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
}

// The page count of the PDF chosen, a whole number, or null for an image.
export const pagesRead = channel();

// The first page of the PDF chosen, drawn and converted: { file, stem }, `file` the WebP to add as
// the cover, `stem` the stem of the PDF's name, which the cover's name is made of; or null for an
// image, which has no cover.
export const coverDrawn = channel();
