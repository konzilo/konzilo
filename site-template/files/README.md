# @NAME@

A site built on Konzilo. This repository holds what is the site's own, and never its content, but fictional demo content of its own, if it has any. Konzilo itself, the core, Astro, the editor and the rest, comes from Konzilo's images at the newest release of the major `package.json` names, `engines.konzilo`, which Konzilo's command takes.

## Run it on this machine

You need Konzilo's command, which its script for a computer installs once it has found Docker, Node, npm and Git.

```bash
konzilo up         # the whole local copy, with Forgejo and the editor; says its addresses
konzilo code       # the account's current second-factor code, to sign in to the editor
konzilo down       # stops it, and keeps what is saved
npm run dev        # Astro's dev server alone, konzilo dev, reloading as the site's files change
npm run build      # the static site, in dist/, konzilo build
```

Where the site has no `content/`, `npm run dev` and `npm run build` run on fictional demo content: the site's own, from `demo-content/`, if it has one, else Konzilo's. Each runs in Konzilo's image with this folder mounted: the dev server follows a save here, and the build writes its pages into `dist/`, which Git ignores. `konzilo run <script>` runs a script of `package.json` the same way, where Konzilo resolves, and what it writes lands here.

## Its templates

Until the site has templates of its own, it runs Konzilo's built-in templates, from the release in use, so that a fix of them reaches it with the release. `konzilo eject` writes them into this folder as the site's own, to change freely: from then on the site runs on its own, and no update of Konzilo changes them. What they import of Konzilo, its components and helpers, keeps taking Konzilo's fixes. An Astro configuration, `astro.config.mjs`, is what marks the folder as holding templates of its own.

Once it has them:

- `site-description.json` declares the content model: the post types with their addresses and fields, the taxonomies, the presentations of post lists, the menus, the settings, the forms and search. Its types are Konzilo's built-in `article`, `page` and `canvas`, whose fields are the core's; a type of the site's own goes beside them.
- `src/` holds the templates: the layout, the pages, and the pages of search and terms. They place Konzilo's components, which draw themselves in the site's design, and hold no styles of their own.
- `astro.config.mjs` names the pages of search and terms to Konzilo's integration, and there you add styles, components and presentations of your own.

A stylesheet of your own, imported in `src/layouts/Site.astro`, wins over Konzilo's styles, and takes the design's values by name, such as `var(--kz-link)`. Konzilo's `docs/site-design.md` says what there is to count on.

A package of the site's own goes in `package.json`, `npm install <package>`; Konzilo and Astro never do, since they come from Konzilo's images, and Konzilo's command refuses a site that lists either.

The site's content and its look, which is the description, the design, the templates and the styles, are outside Konzilo's license, the GNU Affero General Public License, and may be kept private, shared on any terms or sold, a design made from Konzilo's default one among them. The default design's typefaces keep their own license, whose text goes with them. Whatever changes what Konzilo does stays under that license, however it is done: an integration, a plugin or a script that adds function is no template. Konzilo's `SITE-EXCEPTION.md` says where the line runs.
