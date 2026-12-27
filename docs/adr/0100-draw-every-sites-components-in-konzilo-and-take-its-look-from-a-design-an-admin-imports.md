# ADR 0100: Draw every site's components in Konzilo, and take its look from a design an Admin imports

**Date:** 2026-12-20, amended 2026-12-26 and 2026-12-27 · **Status:** Accepted. Settled by Thomas on 2026-12-20, in the triage of Package 04D (#360, #361):
- Konzilo has, out of the box, every common component with a good default look, so that whoever installs it can build a site that looks good, both in its look and in its content.
- Konzilo decides which components there are and their HTML, and a new one is added in Konzilo.
- Konzilo Design is the tool in which a design is made, and it shows the design on exactly Konzilo's HTML.
- A design's file can be written by hand, as WordPress's `theme.json` can, and Konzilo makes the CSS from it.
- What the file holds is CSS as it should stand, formulas included, which Konzilo neither calculates nor turns into fixed values.
- The typefaces, the logo, the icon and the other assets a design names come with its file. Konzilo keeps the design outside its images, with the site's settings and content.
- An Admin imports the design in the editor. A new import replaces every value, and Konzilo can export the design for Konzilo Design.
- The logo and the icon are content, which an Admin changes in the editor. The colours, typefaces, spacing and the rest are the design's, and are not changed in the editor.
- The demo's design is the default in Konzilo and in Konzilo Design, and Konzilo carries its typefaces alone. The demo's mark, without its words, is a new site's placeholder logo.
- Konzilo Design also exports DESIGN.md, and may later export a CSS framework.
- A tool like a block editor of finished patterns, and one like Figma or Bricks, are kept possible and not built.
- Every name is English, and is shown translated by its label. Konzilo's CSS classes and custom properties begin with `kz-`, which replaces `konzilo-` and `kn-`. A site's own components begin with `site-`, and Konzilo's keep short names.
- A site with templates of its own may draw one of Konzilo's components itself, under its name.

Thomas left the division into two repositories to the agent, who chose to keep them apart with Konzilo Design depending on Konzilo; he let it stand. Technical choices he may veto:
- what an import takes from a design file;
- that the design file names the Konzilo release it is made for, and Konzilo refuses one made for a newer release and brings one made for an older forward, by the steps of each release after it;
- that Konzilo writes each value unchanged, but for the address of a file in it, and works out only what it writes itself where CSS takes no custom property, an image's `sizes` and widths and the one window from which a reading area has two columns, for which it reads the few lengths these stand on as a browser does, and takes the default design's, with a warning in the build's log, for one it cannot read (2026-12-26, #369);
- the design file's format, as *The design file* below has it (2026-12-26, #369): a value for each colour of each kind of Surface in each mode, by one pattern of names; that a brand colour a design lacks is its own primary's; that a type size is one formula; that a design brings each typeface with its licence; that a value may lead to no address but a file that came with the design; and that the default design has no icon, so that Konzilo's placeholder does not become a site's mark in a browser's tab;
- of a callout and a sidenote, as *A callout and a sidenote* below has it (2026-12-27, #371): their Swedish names, *Meddelanderuta* and *Marginalnot*; that a callout with no heading has its status in words as its title; that both are notes to a screen reader, and neither a landmark; that a sidenote holds paragraphs alone, under one heading; that one within another component stands in the text; and that the contents list of an article with sidenotes stands at the top and does not follow;
- how a design is taken in and given back, as *A site's design lies in its source repository* below has it (2026-12-26, #372):
  - *what an import replaces:* a design with no logo of either kind leaves the site's logos, and one with either replaces both, so that no other design's stands beside it; one with no icon leaves the site's; and an alt text stays the site's;
  - *what `previous` brings back:* the design before the last import, or the default design before the first; asked again, the one it replaced; and an image only where nobody has chosen another since;
  - *what a file may be:* a file goes in and out byte for byte, never converted, so that an export imported again is the same design; a zip holds at most 500 files and 50 MB, a design's own file 5 MB in 50 levels, a value 10,000 characters and 100 brackets inside one another, and the path of a file 200 characters, since a longer name would stop the site's build; a picture has at most 50 megapixels and a drawing 2 MB; a design is looked through for a minute at most, in a process of its own that holds 304 MB at most, since no limit on its size tells what an intricate drawing or a very large picture takes, and no more than two hundred of its faults are told at once; a file the design does not name is passed over, whatever its name; a value that divides a length by a length is refused, since Firefox 157 takes it for no value;
  - *who did it:* a command's commit is the instance's account's, with the name of the file and the name Git has on the computer in its message;
  - *when the editor's body field takes it:* at an editor's next load after the build that gave visitors the design, and not while they write;
  - *the logo for dark backgrounds* has no alt text of its own, since a page shows one of the two at a time;
- what of the components' drawing nobody asked for, as *One drawing* below has it (2026-12-26, #369): that the header and the footer are plain JavaScript, with Astro components around them; that the header shows a site's name beside a placeholder logo, and the footer leaves out an empty cell; that the header's row of links is named *Main*, in Swedish *Huvudlänkar*, since *Huvudmeny* is the large menu's and two landmarks on a page need a name each; that a callout's icon is named *Information*, *Success*, *Warning* or *Error*; that no component draws a button, a form field or a consent banner beside those the core writes already; and that a page has one H1, so that a hero that does not open the body, or is not the first, has its heading at the level of its place, and is not refused, and shows no breadcrumbs of its own where the page has them above it (2026-12-27);
- how a site is drawn with them, as *A site's pages* below has it (2026-12-27, #369): that Konzilo's styles stand in cascade layers, below any a site writes outside one; that a site's own body styles and body class add to the design's, while the image widths and the theme's custom properties it names take their place; that an article's opening with no picture, on the page's own ground, is no taller than its words; that a new site's start page, until an Admin has chosen one, is its title, its description and its twelve newest articles as cards; that a term's page shows nine posts with the choices above them; and that the built-in templates' landing pages are edited as a tree (ADR 0065), since they are built of components, and their pages in the body field;
- how an Admin does it in the editor, as *The Design page* below has it (2026-12-26, #373):
  - *who:* the page is in the menu of an Admin alone, and the service refuses each of its requests to anyone else. A save is made by the Admin's own credential, so that the source's history names them;
  - *one at a time:* an import or a bringing back that comes while another is being saved is told so, and nothing of it is kept;
  - *how large:* a design's file is 50 MB at most, at the import's own address and no other, and the service hands it on to Forgejo a piece at a time and reads Forgejo's answer, which gives every file back, in the same way, so that it keeps within its 384 MB beside the process that reads the design;
  - *what it says:* what is replaced, before anything is sent; every fault of a refused design at once; and how far the design is on its way to visitors. It asks before it brings a design back, naming it;
  - *what it has not:* a list of older designs, and a design's name of its own: a design goes by its file's name.

## Decision

- **Konzilo owns the components.** It decides which there are, what they hold, and their HTML, behaviour and CSS:
  - the frame's header and footer;
  - the page parts;
  - the fourteen components a body may hold, `hero`, `section`, `aside`, `callout`, `sidenote`, `list`, `cards`, `accordion`, `tabs`, `toc`, `choice`, `eyebrow`, `small` and `breadcrumbs`;
  - the post lists' presentations;
  - what the core wrote already: consent, embeds, forms, search, the pager and the lightbox.

  Every site has them from its first start, drawn in its design. A new component comes with a release of Konzilo.
- **A site's look is its design:** a design file and the assets it names by paths relative to itself, its typefaces, logo, icon and pictures. A design is made in Konzilo Design or by hand.
- **An Admin imports a design whole, in the editor.** Konzilo takes it in and keeps it with the site's settings and content, outside its images, so that the files uploaded are needed no more. A new import replaces every value of the design before it. Konzilo exports the site's design as it stands, for Konzilo Design to open.
- **Konzilo reads three things in a design file:**
  - **Values.** There is one for each custom property Konzilo's components read, each a CSS value as it is to stand: a colour, a `clamp()` formula, or a formula over another value. Konzilo writes each into one stylesheet unchanged, and calculates none. It checks only that each is one CSS value, so that a file cannot write outside it, and that what the value names, a file or another value, is there.
  - **Settings of the components,** which change their HTML or behaviour, such as the header's arrangement or where the hero's picture stands. Konzilo refuses one it does not know.
  - **The rest,** Konzilo Design's own choices, which Konzilo keeps unread and gives back at an export.

  A value or a setting a file lacks is the default design's, with one exception: a colour of a second or third brand colour that the design lacks is its own primary's, since the default design's would put another site's colour among its own.
- **The design file** has a JSON Schema, `src/design/schema.json`, which says what each value and each setting is for, and which any tool can read.
  - **A Surface's colours** have a name for each kind, role and mode, `--kz-tint-background-light`. One name with `light-dark()` would not do: a brand band is dark in both modes, and `light-dark()` goes by the band's own scheme, not the page's mode.
  - **A shadow** has a value for a light ground and one for a dark, since every kind of Surface on the same ground has the same shadows.
  - **What a media query decides** is a setting where a design chooses it, such as the window from which a text style has its features, since a media query reads no custom property.
  - **A type size** is one value, which may be a formula over `--kz-type-window` and `--kz-type-base`. On paper Konzilo sets the first to 0. A browser that cannot work out such a formula gets a plain size.
  - **A typeface** is an asset with its family, its weights and the path to its licence, and Konzilo writes its rule. STIX Two Math, for formulas, always comes along.
  - **An address in a value** is a file that came with the design. Any other is refused, so that a design loads nothing from elsewhere before a visitor consents.
- **Two stylesheets draw a design.** One is the design's own, every value as it stands. The other, `src/design/css/surfaces.css`, is the same on every site and holds no value: it makes each kind of Surface, in each mode, on each ground and on paper, of the design's. A component reads only what the second makes, such as `--kz-background`, and never a value of one kind.
- **One drawing.** Plain JavaScript writes the HTML of the components a body holds, the presentations, the page parts, the header and the footer (`src/design/render/`, `src/design/frame/`), and an Astro component around each hands it what a page has. So a site's page and a tool that shows a design get the same HTML from the same code. `draw()` in `src/design/draw.js` draws a body, a post list or a page's frame in a design with no site, and gives the stylesheet it needs.
  - Every word a component writes for a visitor is in the catalogues, in the page's language, and a site may give its own in `texts`, under `frame` and `components`.
  - What a component may hold is checked by a module that imports nothing of Node's (`src/format/konzilo-components/checks.js`), so that the editor can run the check the build runs.
- **A callout and a sidenote** are components of a body beside the fact box (#371).
  - **A callout** is a box with a status, `info`, `success`, `warning` or `error`, filled or outlined, which holds any block. The heading it begins with is its title. The status is never told by colour alone: the icon has its name for a screen reader, and where there is no heading the name stands in words as the title, as GitHub's alerts and Docusaurus's admonitions have it, and the icon is then decoration.
  - **A sidenote** is a few lines after the block they belong to: paragraphs, under a heading where it begins with one. Anything else is refused, since a picture, a table or a list would be drawn too narrow to read in the column beside the text.
  - **Where a sidenote stands** is the stylesheet's to decide, by what is there. In an article whose reading column lies to one side, in a window with room for two columns, it stands beside the text, from the block it belongs to. In one column, in a column that is centred, in a section and within another component, where there is no room beside, it stands in the text on a fact box's plate. The HTML is the same.
  - **With sidenotes in an article the contents list does not follow.** It stands at the top of the column beside the text and scrolls away with it. The two share one column, so a list that stayed in the window would lie over each note as it came past. The reader who meets a note is reading, and the note is worth nothing anywhere but beside its text, while the list is still there at the top. The rule goes by whether the article has a sidenote, not by whether one is in sight, so that the list never lets go halfway.
  - **Both have the role `note`,** a part ancillary to the text (WAI-ARIA 1.2). A sidenote is not `complementary`: that is a landmark, for what stands by itself at the page's level, each named where there are several, and an article with six notes would put six in a screen reader's list of the page's main parts. Neither is a live region, since nothing in it changes while the page is read.
  - **A template draws the same two** with `components/Callout.astro` and `components/Sidenote.astro`, which take a callout's own `status` and `style`, and a `heading` with its `level`. What a page then tells a screen reader does not depend on whether an editor or a template put the note there. A template may give another role, as `status` for a callout that answers what a visitor just did.
- **A site's pages.** The integration draws every site so, whichever templates it runs.
  - The design's own stylesheet is a file of its own, written as the design has it, byte for byte, since a minifier rewrites values. The address of a file in a value is alone written anew, whole from the site's root: Chromium and Firefox read an address in a custom property from the stylesheet that uses the property, and that stands elsewhere (tried 2026-12-27). It comes first in each page's head. The rest of the styles are Astro's to bundle.
  - All of them stand in four cascade layers, in this order: `kz-design`, the design's values and the Surfaces made of them, `kz-base`, `kz-components`, and `kz-core`, what the core writes itself. A style of the site's own, outside a layer, wins over them without a stronger selector.
  - A template says what page it draws, by `designPage()`, and places Konzilo's parts around the post's body. `siteFrame()` gives the header and the footer what an Admin has filled in, in the page's language. What nobody has filled in leaves no trace in the page.
  - Until an Admin has set a logo, the header and the footer show the design's placeholder with the site's title beside it. A site with no title in the page's language shows its logo alone, whichever of the two its design shows, since an Admin may import a design before writing the title. The placeholder reaches neither the structured data nor the site's icon, since it is not the site's.
  - The body field takes the same styles, for a body's text (ADR 0030), and each image the design's widths, sizes and ratio, by where it stands (ADR 0022). Where another design draws images otherwise, the next build reads every body anew.
- **A site's design lies in its source repository,** in the folder `design/`, as its file and the files it names, so that it follows the site into an archive and a backup, and has a history. An import is one commit. The build takes the design to the content folder as it takes the settings: one with a fault, or changed by somebody who is no Admin, is refused, and the last one stays.
  - **An import takes a zip or a design's file alone,** by `konzilo design import` or in the editor, through the same function. It refuses the design whole, each fault by name, before anything is saved. It is made against the source as it stands, and made again where another save came first, so that of two imports at once the later stands whole, and a save of the settings meanwhile is kept.
  - **A file is told by its bytes.** A typeface is a WOFF2, a picture an SVG, PNG, JPEG or WebP, and a licence plain text, since the site serves them from its own address, where a browser would run a page or a script that came under another name. A zip that would write outside its folder, holds a link or unpacks to more than 50 MB is refused.
  - **An address in a value is a plain path to a file that came with the design,** of the names an asset's may have. A browser reads an address by rules of its own, so that a file called `http:/example.org/a.svg` could come in the zip, and the address lead off the site.
  - **A design is read apart, within a time and a memory limit.** It comes from whoever made it. A value has a greatest length and depth, and a design's file a greatest size and depth, each far above what a design needs, so that its values are read in time that grows with its size alone. What an optimiser makes of a stranger's drawing no limit on size tells: one of 240 KB with four thousand styles took nine seconds, and twice as many four times that. And how much memory a picture takes to open its size does not tell either: a file of a few hundred bytes can take a gigabyte. So a design is read in a process of its own, by the editor's service and by the command alike, one at a time, and whoever asked goes on with other work.
    - The process is ended when a minute has gone, or when it holds more than 304 MB. All that the system counts as the process's is counted, since a picture is opened outside what JavaScript holds. On Linux it has also put itself first for the kernel to end where memory runs out, so that the service never ends for it. The design is then refused, naming both causes and what to do.
    - The limit lets an ordinary design through beside the service in its 384 MB. As measured on Linux, six photographs of 24 megapixels took 220 MB, and 290 as progressive JPEGs of full colour, the kind that takes the most. One of 50 took 270, but as one of those 420, which is refused. A picture is therefore only read to its end, at a fraction of its size. No master is made of it, since the build makes its own.
  - **An older design is brought forward** by the steps of each release after the one it names, at the import and at every build, and a newer one is refused, naming the release it needs. No release has needed a step yet.
  - **The design before is brought back** from the history, by a commit of its own. Each save of a design marks the folder with the commit it was made on, `saved.json`, so that a design is told from the one before whatever part of it differs. A logo alone changes the settings, which any save of them changes too. A logo whose file has been deleted from the library since comes back with the file, out of the history. Where the history has lost it too, as after a purge, the site keeps the logo it has, and the answer says so.
  - **Only a design an Admin has saved, or the site has taken, counts** as the one that stands, as the one before and as what an export gives. Whoever may write to the source can push a design, with a message that says an Admin imported it. The site refuses it, so nothing may bring it back by an Admin's hand. Who pushed a save is known by Forgejo's feed ([ADR 0008](0008-give-customers-three-roles-admin-editor-and-reviewer.md)). An Admin of then may be none now, so the intake also remembers each design it has taken, by a hash of its files and of who saved it, which names nobody.
    - An import with a logo writes the settings, all of them, and so would make an Admin's change of whatever somebody else had pushed there. It is refused until an Admin has saved the settings.
    - Git names no file in a commit that leaves the file as it was. So an Admin's save of `saved.json` counts as theirs of the whole folder, or a design another had pushed first could never be imported.
  - **The editor's body field follows the design** as visitors do: the builder writes the editor's configuration and the look of the field again after a build in another design, and before a new server's first build says that it is done. An editor who has the field open keeps what they write, and has the new look at the next load. After a build that failed the field keeps the look of the site visitors have, until the builder starts again: it then writes the look anew from the content repository, which holds the design that could not be built.
- **The Design page** in the editor is where an Admin sees which design the site has, with when it was chosen and by whom.
  - **An import has two steps.** A file is chosen with a button or dropped, and the page names what it replaces and the way back. Only then is it sent. This is how WordPress and Ghost take in a theme.
  - **The page follows the build,** and says when visitors see the site in the design. Where the site cannot be built in it, visitors keep the site as it was, and the page says why and what to do.
  - ***Use the previous design*** says which design comes back and which it replaces, and is held to the one the page showed, so that no design another Admin has imported meanwhile is lost.
  - **The site settings** say beside the logo and the icon that an import may replace them.
- **The logo and the icon are the site's content.** The logo has a form for dark backgrounds, a setting of its own. An import puts the design's into the site's settings. An Admin changes them in the editor, and an export carries those that stand. The colours, typefaces, spacing and the components' settings are the design's, and change only by an import.
- **The default design is the demo's.** Konzilo carries it and its typefaces alone: Mona Sans, Mona Sans Mono, and STIX Two Math for formulas. A new site has it, with the demo's mark, without its words, as its logo until an Admin chooses one. The demo holds no design of its own.
- **The names of the values and the settings are part of Konzilo's public API** (ADR 0011).
  - A new one with a default is a minor release. One removed or renamed is a major.
  - A design made for a major keeps its look through every minor of it.
  - A component added in a minor draws with the design's colours, typefaces and spacing, and with defaults for what is its own.
- **Konzilo Design is the tool, in a repository of its own, and depends on Konzilo.** It holds:
  - the calculations that turn a few choices into the values, such as colour scales, the contrast check and the type scale;
  - the typeface library, and uploads of one's own;
  - the presentation for a client;
  - the exports: the design, with only the typefaces it uses, then DESIGN.md, and later a CSS framework of every component's HTML, its CSS and its script, for building elsewhere.

  It draws its preview and its exports with Konzilo's components, from Konzilo's package at the major it is made for. Started with no design, it opens the default design. Konzilo depends on nothing of it, and `wire` goes.
- **Names.** Every name is English, and the editor shows it by its label in the editor's language, `hero` as *Hjältesektion* in Swedish.
  - Konzilo's components keep short names.
  - A site's own component's name begins with `site-`, which Konzilo never uses, so that no component a later release adds meets one of a site's.
  - Every CSS class and custom property of Konzilo's begins with `kz-`, in the place of `konzilo-` and `kn-`, and a site's own CSS uses any other.
  - A site whose own stylesheets and templates have one by the name it had is told of each by file and line, with the name to write, by `konzilo up`, `konzilo dev`, `konzilo build` and an update (2026-12-27, `src/former-styles.js`). It is a warning and stops nothing: the page is made either way, and only looks otherwise, which no build says. Only the names Konzilo had are told of, by a closed list, so a site's own `konzilo-club` or `kn-lantern` is left alone. A name with nothing in its place is told of as gone. Choices Thomas may veto: that it warns and does not refuse, as an import by the package's former name does, and that a data attribute, an ID and an animation are not looked for (a developer meets both; a compiler warns of a deprecated name by file and line, and goes on).
- **A site with templates of its own may draw one of Konzilo's components itself,** under its name. What the component may hold stays Konzilo's, so that every page keeps its standing. That component then takes no fix of Konzilo's drawing.
- **Tools to come,** one that places finished patterns as a block editor does and one that builds at a lower level as Figma or Bricks does, are not built. The list of components and the design file's format are Konzilo's to publish to any tool, so that nothing here rules them out.

## Why

- **Out of the box.** Whoever installs Konzilo gets everything a good-looking site needs, and changes its look by values, not by building components (Thomas).
- **A fix reaches every site.** It comes with Konzilo's release, at the version Kntnt releases (`docs/agents/compass.md`, O6). ADR 0054 sought this through the design system's package, which could not give it, since the package was the site's own and its developer raised it.
- **One HTML.** The tool shows what the site shows, since both draw with Konzilo's components.
- **A file one can write by hand, and CSS the browser calculates.** Responsive type and colour formulas stay formulas. A value is what the site shows, so the tool's calculations can improve without changing a site that has a design. The check that stopped a site's build when its file had been calculated by other rules goes.
- **Two repositories.**
  - A designer hands a client a design to approve before any site exists, with no Docker, Forgejo or Typesense.
  - DESIGN.md and the CSS framework serve those who build elsewhere.
  - The tool is released at its own pace.

  Konzilo Design depending on Konzilo keeps the two tight: neither can draw a component the other does not know.
- **The logo and the icon as content.** An Admin changes them without a designer, and more often than a design.

## Considered and rejected

- **Konzilo Design as one of a site's own packages, wired into its files** (ADR 0054 and 0068 as they stood). A site without it had none of the components, and a fix reached a site only when its developer raised the package.
- **Konzilo Design's library pinned in Konzilo's images, with Konzilo Design keeping the components.** Konzilo would not own the HTML its content is drawn in, and a new component would be Konzilo Design's to add.
- **One repository.** The tool would come only with Konzilo, and could not be handed to a designer or a client on its own.
- **Konzilo calculating the values from a few choices.** The rules would be part of Konzilo's promise, and an improved formula a major.
- **Every typeface of Konzilo Design's library in Konzilo's images.** Choosing among them is the tool's work, and a site needs only those its design uses.
- **The design among the site's own files, put there by a developer.** An owner with no developer could not change the site's look.
- **The colours and typefaces in the editor.** They are the design's (Thomas), until a tool that edits a design is built.

## Consequences

- **ADR 0054 and 0068 are amended:** no site depends on a design package, the components render in Konzilo, and the core reads a design.
- **The site template's plain styles go.** A site's own templates draw with Konzilo's components in its design (#358).
- **Konzilo Design's components move into the core,** with their declarations, checks, CSS and the code that turns a design's settings into their props. Before the move, the build checks against `CONTRIBUTING.md` that Kntnt holds the rights to every line.
- **Konzilo Design's defaults become the demo's design,** read from Konzilo's package.
- **A Konzilo major that renames a value or a setting carries a step** that brings every stored design forward, as a site's migration steps do its content (ADR 0091).
