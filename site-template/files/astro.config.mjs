import { defineConfig } from 'astro/config';
import konzilo from '@konzilo/core/astro';

// Every page is built for the site's public host, which the build's environment
// names. A local copy answers at Astro's dev server.
process.env.KONZILO_ORIGIN ??= 'http://localhost:4321';

export default defineConfig({
  // Konzilo's integration sets the Markdown reader and draws the site in its
  // design: every component a post's body may hold, every presentation of a post
  // list and every form with Konzilo's own, in the design's colours, typefaces
  // and spacing. It puts the search page at the address site-description.json
  // declares, and the term page at the address of each taxonomy that declares
  // one. A site adds to that here: `directives` for a component of its own,
  // `presentations` for a presentation of its own, `bodyStyles` for styles of
  // its own, and `texts` for its own words in place of Konzilo's.
  integrations: [konzilo({
    searchPage: './src/components/SearchPage.astro',
    termPage: './src/components/TermPage.astro',
  })],
  // Code blocks take their colours from the design.
  markdown: {
    shikiConfig: { theme: 'css-variables' },
  },
  // The dev server shows the pages as the public site does. Astro's dev
  // toolbar would sit over them at the foot of the window, where the
  // consent banner is.
  devToolbar: { enabled: false },
});
