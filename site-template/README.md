# The site template

`files/` holds what `konzilo new-site` writes into a new site's folder, its own `package.json`, `.env`, `.gitignore` and README, and Konzilo's built-in templates, its Astro configuration, `site-description.json` and `src/`, which a site runs from the release in use until `konzilo eject` writes them out as its own ([ADR 0011](../docs/adr/0011-pin-a-versioned-core-in-each-site-repository.md)). `demo-content/` holds the fictional content a local copy starts with, unless the site repository has its own.

## A developer's day

1. **Konzilo's command, once.** The computer's script checks Docker, Node, npm and Git, says how to install what is missing, and installs the command, `konzilo`, for you alone; the line that runs it is in the Compose guide at the release's tag ([`compose/`](../compose/README.md#konzilos-command-on-a-computer)).
2. **A site.** `konzilo new-site <name>` makes the site in a folder of that name: a Git repository of one commit on the built-in templates, whose `package.json` names the major it is made for, `engines.konzilo`, such as `"1"`, and below 1.0.0 the minor too, such as `"0.43"`, and nothing else of Konzilo's. `--major <major>` makes one for another major than the newest release's. The name becomes the folder and later the site's hostnames, so it must be a hostname label: lowercase letters, digits and inner hyphens, at most 63 characters.
3. **The whole local copy.** In the site's folder, `konzilo up` starts it in Konzilo's images, with Forgejo and the editor, returns once its hosts answer, and says their addresses; `konzilo code` gives the account's second-factor code, and `konzilo down` stops it and keeps what is saved.
4. **Astro's dev server alone.** `npm run dev`, which is `konzilo dev`, runs it in Konzilo's image at the site's port, `KONZILO_PORT_DEV`, and reloads the page on each save in the site's folder; `npm run build`, `konzilo build`, writes the static site into `dist/`.
5. **Templates of its own.** `konzilo eject` writes the built-in templates into the site's folder, to change freely, by hand or with an agent, `npm run dev` showing each change: from then on the site runs on them, and no update changes them. What they import from the core, its components and helpers, stays in Konzilo's images and keeps taking Konzilo's fixes. Only the site template's files are written, Starting Material that the site may change, keep private or sell; nothing is copied from the core ([`SITE-EXCEPTION.md`](../SITE-EXCEPTION.md), 2.1).

On a developer's computer, Konzilo's command, `konzilo`, comes by the computer's script, which checks Docker, Node, npm and Git, says how to install what is missing, and installs the command for you alone; the line that runs it is in the Compose guide at the release's tag ([`compose/`](../compose/README.md#konzilos-command-on-a-computer)).

```bash
konzilo new-site demo && cd demo
konzilo up             # the whole local copy, with Forgejo and the editor; says its addresses
konzilo code           # the account's current second-factor code
konzilo code ebba      # a person's, by name
npm run dev            # Astro's dev server, konzilo dev, reloading on a save
npm run build          # the static site, in dist/, konzilo build
konzilo run <script>   # a script of the site's package.json, where the core resolves
konzilo compose ps     # any of Compose's own commands on the copy
konzilo eject          # the built-in templates, written out as the site's own
konzilo down           # stops it, and keeps what is saved
```

Every command runs in Konzilo's images with the site's folder mounted, at the newest release of the site's major, so the computer needs neither the core nor Astro, and the site's files hold neither: a site whose `package.json` lists either is refused, naming the line to remove. A package of the site's own goes in its `package.json` as any package does. From a checkout of the core, for the core's own development, Konzilo's command runs the checkout in place of any release where `KONZILO_CHECKOUT` names it, and `konzilo up --build` builds the images from it after a change; a checkout's own `bin/konzilo.js` does the same without the command.

`.env` holds the six ports: the public site, the editor, Forgejo, the live preview, the local mailbox's page and Astro's dev server, each its own origin on the name the copy goes by, `localhost` until `KONZILO_LOCAL_HOST` in `.env` names another: `127.0.0.1`, `[::1]` or a name under `.localhost`, such as `<name>.localhost`, whose cookies no other local copy shares ([`compose/`](../compose/README.md#the-name-a-local-copy-goes-by)). `new-site` takes them from the site's name, so that two sites on one computer seldom meet; another free port in `.env` settles it where they do. The public site's `/admin` leads to the editor, as `/sv/admin` and every other language's prefix do on a site in several languages; the site description's `adminPath` names another path, such as `"/editor"`, or `false` switches it off ([ADR 0093](../docs/adr/0093-lead-a-path-on-the-public-site-to-the-editor-admin-by-default.md)). Sign in to the editor as `anna`, with the password in `local-secrets/account-password` and a code from `konzilo code`. `KONZILO_PEOPLE` in `.env` gives the copy people in each role instead, such as `anna:admin,ebba:editor,rut:reviewer`, each with the same password and a code of their own from `konzilo code <name>`; the next start adds whoever it lists, and removes no one ([`compose/`](../compose/README.md#a-local-copys-people)). A Reviewer signs in at the live preview's port, since the editor tells them they can save nothing there, and finds there the demo content's draft, *Distant workshops and the river*, at `/distant-workshops-and-the-river/`, which the public site does not show. The live preview's port, opened in a tab of its own, lets you browse the site as it stands now, or at any later moment at which a scheduled post or a draft with a moment goes out, chosen in the toolbar on each page, which also says the page's status, leads to its form and, on a post's page, lists the post's coming versions, each leading to the page with that version, through the same sign-in, without a word once you are signed in to the editor. A save makes a commit in the site's Forgejo, and within a minute a post set to published shows on the public site. The demo's contact form, at `/pages/contact/` on the public site, is taken by the service in its role for visitors and kept in the volume `service-data`. What it takes shows on the editor's *Submissions* page, which downloads it as CSV too. Every mail the copy sends lands in its local mailbox, whose page is at the fifth port, `KONZILO_PORT_MAIL`, and which keeps each and sends none on: a form's submission, once an Admin has given the form recipients on the editor's *Mail* page, where the days its submissions are kept are set too, and Forgejo's, such as the link to choose a password that a colleague added on the *Users* page gets. The *Mail* page starts with the mailbox as its mail server, and an Admin may name another ([`compose/`](../compose/README.md#a-local-copys-mailbox)). An Admin finds a person's submissions by what they wrote, downloads them and erases them, on the editor's *Personal data* page.

## The built-in templates

The built-in templates' `site-description.json` is the demo model, in British English (`"language": "en_GB"`), with one form, `contact`, which a page of the demo content places, and one type of the site's own as a sample, the report, whose field `documents` names documents of the document library, and whose page, `src/pages/[...report].astro`, lists them as links, each with its type and size after it, through Konzilo's `documentsOf()`. The demo content holds no report. Its pages and canvases take every component of Konzilo's, and its articles and reports the fact box, the eyebrow and a list drawn in another form.

Their settings beside the core's own are what the header and the footer show, each only where an Admin has filled it in: a slogan beside the site's title, the words of the button in the header and the page it leads to, the footer's text and its note, and the menu of social links, a row of icons. Until an Admin has set a logo under *Site settings*, the header and the footer show a placeholder beside the site's title. The demo content has none, so a new local copy shows it. `demo-content/` holds what that model's content files look like, as `content-format.md` describes them.

## A field that chooses posts

A post's field of the type `post` chooses other posts of the site, held by their IDs, which follow their titles and addresses ([`content-format.md`](../content-format.md#posts-that-choose-posts), [ADR 0088](../docs/adr/0088-let-a-posts-field-choose-other-posts-by-their-ids.md)). A report that names the pages it is about would declare, among the report's fields in `site-description.json`:

```json
"about": { "label": { "en": "About", "sv": "Om" }, "type": "post", "control": "post", "postTypes": ["page"] }
```

The editor shows it as a search among the pages, by title, and the build writes each choice as its title, address and content file, which a template links to, and whose entry Konzilo's `chosenPosts()` gives, for whatever else a template shows of each chosen page, such as its title or its excerpt:

```astro
---
import { chosenPosts } from '@konzilo/core/astro/chosen-posts';
const pages = await chosenPosts(report, 'about');
---
<ul>{pages.map(({ entry, url }) => <li><a href={url}>{entry.data.title}</a></li>)}</ul>
```

A choice that has no page now is left out with a warning on *Publishing*, and the report is published. A post list filters by such a field, `where="about=this"` in a page's body listing the reports about it.

## How a site looks

Konzilo draws every site with its own components in the site's design, Konzilo's default design until the site has another ([ADR 0100](../docs/adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)). The built-in templates hold no style and no component of a look of their own. Each says what page it draws, `await designPage(Astro, { entry })`, and places Konzilo's parts around the post's body, so a new design, and a mended component, reaches a site that has ejected them as it reaches any other. [`docs/site-design.md`](../docs/site-design.md) is the contract for all a site's own code may count on.

A site that has ejected its templates changes how it looks in one of these ways, the first that is enough:

1. **Another design** changes colours, typefaces, sizes, spaces, and how the header, the footer and the components are laid out, with no code. One made from Konzilo's default design is its maker's own, to keep private, license on any terms or sell, but for the typefaces in it, which keep their own licenses ([`SITE-EXCEPTION.md`](../SITE-EXCEPTION.md#2-what-this-exception-permits), 2.1 and 4).
2. **Styles of its own** go in a stylesheet named under `bodyStyles` in `astro.config.mjs`, for what stands in a body, or imported by the layout, for the rest. They win over Konzilo's without a stronger selector, and take the design's values, `var(--kz-link)`, `var(--kz-space-band)`, so that they follow the design ([*How a page is drawn*](../docs/site-design.md#how-a-page-is-drawn)). The editor's body field shows a body's text in `bodyStyles` too.
3. **Templates of its own** in place of a built-in one, with Konzilo's parts where they fit: another opening for an article, a page for a type of the site's own. Fields of the site's own, such as an office's address and telephone number, are drawn as cards by `CardGrid` and `Card`, which need no stylesheet and follow the next design ([*Cards of a template's own*](../docs/site-design.md#cards-of-a-templates-own)).
4. **A component or a presentation of its own**, declared in `site-description.json` and drawn by a component named under `directives` or `presentations` ([`content-format.md`](../content-format.md#a-sites-own-components)). A presentation by the name of one of Konzilo's is drawn in its place. Drawing one of Konzilo's components itself is told [below](#components-in-a-sites-own-templates).

An image is drawn in the widths and the ratio of the design, by where it stands. A template of the site's own that draws one takes them from `imageVersions()`, with the image, for its focal point, and `images` in `astro.config.mjs` gives a context others ([ADR 0022](../docs/adr/0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md)).

**A site from before Konzilo drew every site** ran built-in templates with styles of their own and two presentations of a post list, `list` and `cards`. What the version that draws it otherwise asks of it goes by whose templates it has:

- **On the built-in templates** it takes the new look, and nothing is to be done. Konzilo brings its post lists forward itself: `list` becomes `rows`, which shows each post's date and summary, and the options `date`, `excerpt` and `columns` go.
- **With templates of its own,** written out with `konzilo eject` before that version, it keeps its look, and it has a developer's work to do. Name the new major as `engines.konzilo` in `package.json`, and run `konzilo up`, which names by file and line each import, class, custom property and component to write otherwise. What still stands in the way of the site it refuses; a class or a custom property by its former name it warns of, since a rule by it styles nothing and nothing else says so, and so it does of a package in the site's `package-lock.json` that is made for `@kntnt/konzilo`, whose imports by that name fail in a build. The site's own styles win over the design's, but what they leave unsaid is the design's, such as the size of text outside a body and the width of a table: look the site over with `konzilo dev`, and say in its styles what is to stay.
- **A site that gives up its own `list` and `cards`** for Konzilo's takes both out of `presentations` in `site-description.json` and in `konzilo({ presentations })`, and gives its posts Konzilo's names by a migration step in the same change ([below](#a-sites-migration-steps)):

   ```js
   // migrations/0001-name-the-lists.js
   const named = (list) => list.replace(' presentation="list"', ' presentation="rows"').replace(/ (?:date|excerpt|columns)="[^"]*"/g, '');
   const lists = ({ data, body }) => ({ data, body: body.replace(/^::post-list\{.*\}$/gm, named) });

   export const posts = { page: lists, canvas: lists };
   ```

## The start page

An Admin may choose a page as the start page in the editor's *Site settings*, under *Start page*, and edit it as any page. `src/pages/[...start].astro` draws it at the root, through Konzilo's `Body`, from the `entry` that Konzilo's `startPages()` gives it, a canvas without header and footer, and its post list's later pages at `/page/2/` and on; where none is chosen, as on a site in several languages, it draws a start page of its own, with the site's title, its description and the newest articles ([ADR 0033](../docs/adr/0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md)). A site whose start route draws only a page of its own shows that, and the chosen page nowhere, so a start route draws `entry` where it has one.

## Components in a site's own templates

Every site has Konzilo's components, `hero`, `section`, `aside`, `callout`, `sidenote`, `list`, `cards`, `accordion`, `tabs`, `toc`, `choice`, `eyebrow`, `small` and `breadcrumbs`, drawn in its design, with nothing to declare ([`content-format.md`](../content-format.md#konzilos-components), [ADR 0100](../docs/adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)). A type's `elements` says which of them its posts may hold, and a built-in type that names no `elements` has the core's. A site with templates of its own may change them in two ways, and add its own:

- **Give one of them another label,** under `componentLabels` in `site-description.json`, by the component's name, its own label, its settings', their values' and the texts an editor reads where what it holds is refused.
- **Draw one of them itself,** by its name under `konzilo({ directives })` in `astro.config.mjs`, such as `directives: { hero: './src/components/Hero.astro' }`. The component is given the settings as props, and what the hero holds as its slot, as a slot for each block and as a tree, `content` ([what a site's design can count on](../docs/site-design.md)). What a hero may hold stays Konzilo's, so every page that has one stays valid. The site's component takes no later fix of Konzilo's.
- **Have a component of its own,** declared under `components` by a name that begins with `site-`, such as `site-booking`, named in the `elements` of each type that may hold it, and drawn by the component the site gives under `directives`. No component of Konzilo's ever takes a name that begins so. What it holds may be checked by a module of the site's own files, which `componentChecks` names ([`content-format.md`](../content-format.md#a-sites-own-components), [ADR 0060](../docs/adr/0060-let-a-site-declare-its-components-and-check-what-they-hold.md)).

**A site from before Konzilo had components of its own** may have taken them from a package, by `componentsFrom`, or declared one by a name without `site-`. `konzilo up`, `konzilo dev`, `konzilo build` and `konzilo run` refuse such a site before anything of it runs, and name each line to change. An update refuses it too, says what to change, and leaves the site on the version it runs:

1. **Leave out `componentsFrom`,** `componentChecks` where it names a package, and the package's drawings under `directives` and `presentations`. The posts that hold `hero`, `section` and the rest stay as they are. Labels under `componentLabels` stay too.
2. **Begin each name of the site's own components with `site-`,** under `components`, in each type's `elements` and in `konzilo({ directives })`, and in the module `componentChecks` names.
3. **Write a migration step** that gives the posts the new names ([below](#a-sites-migration-steps)), in the same change:

   ```js
   // migrations/0001-name-the-sites-components.js
   const NAMES = /^(:{2,})(booking|price)(?=[[{\s]|$)/gm;
   const named = ({ data, body }) => ({ data, body: body.replace(NAMES, '$1site-$2') });

   export const posts = { article: named, page: named };
   ```

   Name the site's own components between the parentheses, and each type that may hold one. A site with demo content of its own changes the names there too, which no step reads.

## A site's data sources

A site may bring content from outside, such as a distributor's press releases or a trading venue's prices, through a data source: a module of its own, such as `sources/exchange.js`, declared under `sources` in `site-description.json`, which the core runs at its interval in Compose, in the container `sources`, and whose answer, posts, dataset rows and documents, it writes under the source's own account through the intake ([`content-format.md`](../content-format.md#data-sources), [ADR 0087](../docs/adr/0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md)). An Admin gives it its settings, such as a key to the interface it reads, on the editor's *Sources* page, which keeps them in the service's data and never in Git, runs it at once there, and sees how its runs go. A change to the module's code reaches `sources` once it starts again, by `konzilo compose restart sources`, or by `konzilo up` on a Linux computer where your user ID is another than 1000 or Docker runs rootless ([`compose/`](../compose/README.md#a-developers-day)).

**On a server, a data source reaches public addresses alone,** by every means, through the proxy that is the one way out of its network, which its process is handed by `HTTP_PROXY` and `HTTPS_PROXY`, as Node's own `fetch`, `node:http`, `node:https`, npm, curl and Git take them; a library that makes its connections otherwise, by an agent of its own or by `node:net`, reaches nothing outside there, though it does on a local copy, until it is given the proxy too ([`compose/`](../compose/README.md#a-site-on-a-server-of-its-own)). An interface on the server's own network is reached where `KONZILO_SOURCE_PRIVATE_HOSTS` names its host.

**A data source is an extension under Konzilo's license,** not site material: a module that fetches and stores data changes what Konzilo does, a Change by section 1 of the site exception ([`SITE-EXCEPTION.md`](../SITE-EXCEPTION.md#1-words)). Give it terms that go together with the AGPL, as any extension's ([`CONTRIBUTING.md`](../CONTRIBUTING.md#stand-alone-work)). The values of its settings, a customer's key among them, are content, and stay the site's own.

## A site's migration steps

A change of the site's code that changes its content's shape, a field renamed, removed, split in two or computed, comes with a migration step that brings the content to the new shape: a module of the site's own in `migrations/` at the root of its repository, written beside the change it belongs to, named by its number, a hyphen and words in lowercase, ending in `.js` or `.mjs`, `migrations/0001-rename-summary.js` ([ADR 0091](../docs/adr/0091-bring-a-sites-content-forward-by-numbered-migration-steps-when-its-code-changes-its-shape.md)). Every copy, local and live, runs each step it has not run yet, in order, at its first build with the new code, over every current source file, and saves what they change as one save by the account `migrator`, with the step reached in the source's `migrations.json` ([`content-format.md`](../content-format.md#source-files)).

1. **Write the step.** Export a function for each kind of file it changes: `posts` and `terms` by type and taxonomy, `datasets` by dataset, and `menus` and `settings` themselves. Each is given one file at a time and returns its new content: a post as `{ data, body }`, its frontmatter and its body; a term, a menu or the settings as their JSON holds them; and a dataset as `{ columns, rows }`, each row by its columns, as text. Make the step safe on a file in either shape, or in both at once: a file saved after the code changed and before the step ran is in the new shape already, or holds both, and the step reaches it too, as it reaches a save from a form opened before the change. Leave what has the new shape as it is.

   ```js
   // migrations/0001-rename-summary.js
   export const posts = {
     article: ({ data: { summary, ...data }, body }) => ({
       data: summary === undefined || (data.standfirst ?? '') !== '' ? data : { ...data, standfirst: summary },
       body,
     }),
   };
   ```

   This step moves `summary` into `standfirst` only where `standfirst` is empty, and takes `summary` out either way. A step runs in a process that reads a copy of its folder alone, so import Node's own modules and files in `migrations/`, never a package, and keep the folder to files and folders: a link in it stops the build, naming it. Give each new step a number after every step already shipped; a step is never undone, so going back is a new step.
2. **Test it** in the site's own tests, with the core's helper, which runs the steps over the demo content as the source holds it, or over files the test gives, and the intake over what they give:

   ```js
   import assert from 'node:assert/strict';
   import { test } from 'node:test';
   import { runSteps } from '@konzilo/core/migrations';

   test('the steps bring an old article forward, and the intake takes it', async () => {
     const files = [{ path: 'articles/aaaaaaaaaaaa.md', text: '---\ntitle: "Lamps"\nheadline: "Lamps"\nslug: lamps\nstatus: published\ndate: 2026-11-01T08:00:00Z\nsummary: Lit at dusk.\n---\n\nText.\n' }];
     const { failed, files: brought, refusals } = await runSteps({ files });
     assert.equal(failed, undefined);
     assert.match(brought[0].text, /^standfirst: Lit at dusk\.$/m);
     assert.deepEqual(refusals, []);
   });
   ```

   Then run them on a local copy holding a scrubbed archive of the live site, whose first build runs them as the live site's will ([A site brought from an archive](#a-site-brought-from-an-archive)). Keep the demo content in the code's shape, since `npm run dev` copies it as it is, and a new copy records it as through every step.
3. **Ship it** with the change of code. A step that throws, or leaves a file the build refuses, saves nothing: the live release stays, and *Publishing* names the step, the file and why, while editors go on saving. Fix the step, and the next deploy runs it and publishes what was saved meanwhile.

## A site's release

A site runs the newest release of the major its `package.json` names, `engines.konzilo`, which Konzilo's command takes on a developer's computer at each command, from the release address, checked against its signatures, and keeps in the release store outside the site's folder ([`compose/`](../compose/README.md#konzilos-command-on-a-computer), [ADR 0011](../docs/adr/0011-pin-a-versioned-core-in-each-site-repository.md)). A release of the same major is backward compatible, so a site that works with one release works with every later one of its major, and an update changes none of the site's own files: what the built-in templates gain reaches a site that runs them with the release, and a site whose templates were written out keeps its own, as the changelog's notes on the site template say what it might take over by hand. A new major waits for the site's developer, who checks the site against the changelog, changes `engines.konzilo` and what else the changelog says to, and commits, or, for a site a server made of its own on the built-in templates, for its owner, by `konzilo update --major` ([Updating a site on a server](../compose/README.md#updating-a-site-on-a-server)).

A site holds no `vendor/`, no Compose file of Konzilo's and no `overrides` of the core's: each Compose command on it runs with the release's Compose files, which name each of the core's images by its digest, signed, listed and scanned, and the site's `.env`, with a `compose.override.yaml` of the site's own after them where it has one ([`compose/`](../compose/README.md#a-developers-day)).

## A site on a server of its own

A server runs the site's folder as a computer does, with the release's Compose files and its server overlay, and a settings file of the server's own, `server.env`, beside `.env`, which names the site's hosts, its certificates' CA, Forgejo's mail server, the first Admin and the backup's destinations, and which this repository's `.gitignore` keeps out of Git ([`compose/`](../compose/README.md#a-site-on-a-server-of-its-own)). It runs the release of the site's major that it has taken, as [A site's release](#a-sites-release) says.

To run the site on a server, make a fresh Ubuntu 26.04 LTS server with two processors at least, and run the line the core's release carries, as root, as the Compose guide at that release's tag gives it, with its SHA-256, which asks for the rest and starts the site ([`compose/`](../compose/README.md#installing-a-site-by-one-line)). Given `--repository <address>`, any address Git clones, where this repository is pushed, it clones it into `/srv/konzilo/site`, owned by the account `konzilo`; given none, it makes a site of the server's own there, on the built-in templates, as `konzilo new-site` does, whose `package.json` names the newest release's major. It prepares the server, takes the newest release of the major the site's files name, refusing files that name no major, or a major with no release, before anything starts, writes `server.env` of the answers, starts the site, says which DNS records to set, and shows the backup's key once, to be kept apart from the server. Each answer is an option too, for a server installed with no terminal. A server's site starts with no person and no demo content: its first Admin is invited by mail, and its content is written in the editor or brought from a local copy's archive, as [A site brought from an archive](#a-site-brought-from-an-archive) says.

A server the line prepared takes each later release of the site's major by itself, the site's files as they are ([`compose/`](../compose/README.md#the-update-timer)). To update it yourself, or to take a change of the site's files, run `konzilo update` on the server, as `konzilo` in the site's folder, `sudo -u konzilo -i sh -c 'cd site && konzilo update'`: it takes the newest release of the major the site's files name, checking its files and images against the core's maintainers' key, tries it beside the live site, going no further where the site would be the worse for it, takes a backup, takes the commit the site's branch has moved to where the site follows a repository, and starts the new version, bringing the commit and the release before it back together where the new one does not come up, and saying why. A newer major the files name is taken, and an older one refused; `--release-only` takes the release alone, `--major <major>` a newer major for a site on the built-in templates, and `--repository <address>` the site's files from a repository named later ([`compose/`](../compose/README.md#updating-a-site-on-a-server)). The site backs itself up to the destinations `server.env` names, and `konzilo restore` brings a backup back, on that server or on a new one the line prepares with the same answers and the backup's key ([`compose/`](../compose/README.md#backing-a-site-up)).

## A site brought from an archive

An archive that `konzilo export` wrote holds the site repository as `site.bundle` beside everything else of the site ([ADR 0006](../docs/adr/0006-move-a-site-with-one-archive.md)). To run it on another machine, clone the site from it, `git clone site.bundle <name>`, set this machine's ports and secrets, and run `konzilo import <archive>` in its folder before its first `konzilo up`, which runs the newest release of the major the site names, never one older than the release the archive ran, which it refuses, naming both ([A site's release](#a-sites-release)), with `--identity <key file>` for an archive locked to a key pair; one locked by a passphrase asks for it. The archive's own `README.md` says each step. A locked archive, whose file ends in `.age`, is opened first to clone the site from it, with the standard `age` command: `age --decrypt --identity <key file> --output <name>.konzilo <archive>`, or without `--identity` where it asks for the passphrase, and then `tar -x -f <name>.konzilo site.bundle`.

## A site's own demo content

A site that shows itself with posts of its own keeps them in its repository, in `demo-content/` at its root, which Git tracks. They are fictional, as the core's are, and never a live site's content.

- **Its shape** is that of the core's `demo-content/`: published content files of the model the site's own `site-description.json` declares, as [`content-format.md`](../content-format.md) describes them. A post is in its collection's folder by its slug, `articles/harbour-lights.md`, and a term in its taxonomy's, `categories/news.json`; the site's settings are in `settings.json`, and its menus, redirects and services in `menus/<menu>.json`, `redirects.json` and `consent.json`, where it has them; and an image is a master in `media/`, named by its original's stem and hash, `media/golden-harbours-and-the-harbour-898a545757.webp`.
- **A local copy starts from it** in place of the core's, never with both. `npm run dev` and `npm run build` run on it where the site has no `content/`, and `konzilo up` fills a new Forgejo's source repository with it as source files, its media in Git LFS, so that the editor shows it and a save publishes it. A site repository without one gets the core's, without what its own `site-description.json` does not declare: a setting, a menu, the posts of a type, or a component, whose words stay in the post. The command that lays it there, and the seed's log, say in one line what was left out.
- **A post dated ahead is a scheduled post.** Write it as any other, with the moment it goes live as its `date`, `date: 2026-12-01T07:00:00Z`. `konzilo up` seeds it as scheduled, so that the editor lists it with its moment and the intake publishes it then; `npm run dev` and `npm run build` leave it out of `content/` and say so, since only Compose publishes on time. Once its moment has passed, it is a published post like the others to a new copy, so move its date ahead to keep showing one. Nothing else in the demo content should lead to it, since a copy without Compose has no such post: `npm run dev` and `npm run build` name each link and menu entry that does, by its file, `konzilo: menus/main.json: the entry "Winter" leads to /the-winter-lamps/, The winter lamps, a post dated ahead that is left out, so it leads to no page`, and copy it all the same, leading nowhere, while Compose drops it with a warning of the intake's. Take such a link or entry out of the demo content, or date the post in the past. The page for addresses not found, `not-found.md`, is never scheduled, whatever its date. A site that makes its `demo-content/` by running `konzilo-intake` on source files gets no file for a post not yet live, and runs it with `--now` set after every moment its posts hold; a source file that says `scheduled` then comes with a warning that its moment had passed, since no build saw it wait.
- **A post that says `status: draft` is a draft.** Write it as any other, with `status: draft` after its title and no `date`, since it has not been published. `konzilo up` seeds it as a draft, so that the editor lists it as one, the live preview shows it to anyone signed in there, a Reviewer too, and the public site does not; `npm run dev` and `npm run build` leave it out of `content/` and say so, `konzilo: left out articles/the-unlit-lamps.md, a draft, which only the live preview in Compose shows`, since a copy without Compose has no live preview. A date it has stays its moment in the seed, from which the live preview shows it. As with a post dated ahead, nothing else in the demo content should lead to it: they name each link and menu entry that does, and Compose drops it with a warning of the intake's until the draft is published. `draft` is the only status demo content says. The core's demo content holds one, the article *Distant workshops and the river*.
- **A document is a file with its facts,** a PDF, a JPEG, a PNG or a WebP. Put it in `documents/<slug>.<type>`, `<type>` `pdf`, `jpeg`, `png` or `webp`, with its facts in `documents/<slug>.json` as a build writes them: its `title`, its `type`, the same word, its `size` and `hash`, its `pages`, and its `cover`, a master in `media/` named from there, `../media/<name>`, or `null`, an image's `pages` and `cover` always `null`. Name it from a post by its address, `/documents/<slug>.<type>`, in a field of the type `document`, such as a report's `documents`, or in a link in a body. `konzilo up` seeds it as an upload in the editor leaves it, an entry of the document library with its title, page count and cover, and the post names it by that entry; the first build publishes it while a published post names it, and one only a draft names once the draft is published. `npm run dev` and `npm run build` copy `documents/` as it is. The core's demo content holds no document.
- **Posts that list one another under `publishedWith` are a publishing set,** published together, at the moment the last of them is due, or not at all. Write it on one member, the others by their files' paths in the demo content: `publishedWith: [articles/the-press-release.md]`. Only a post dated ahead or a draft can be a member, since a published post is free of every set. `konzilo up` writes the set into the source repository, so that each member's form names the others under *Published with* and the *Publishing* page shows them waiting together; a mark on a post it seeds published, or a path to one or to no post, it reads as none, and says so in its log, `seed: articles/….md: publishedWith is read as none, …`. `npm run dev` and `npm run build` leave the members out, and the key out of every post they copy. The core's demo content holds no set.
- **A file in the folder beside a collection, `<collection>-coming/`, is a coming version of a post:** the post's next state, kept beside the published post until it goes out and replaces it. Write it as a whole post of its type, with every field the post is then to hold and its whole body, under a file name of your choice, in the folder named for the post's collection with `-coming` after it: `pages-coming/summer-hours.md` for a page in `pages/`. It names its terms, its images, its documents and the posts it links to as its post's content file does. It says three things a post does not:
  - **`versionOf`, the post it is of,** by the post's path in the demo content, `versionOf: pages/opening-hours.md`. Every coming version says it. The post is one the demo content holds and a copy starts with as published, of the type whose folder the coming version lies beside.
  - **`status: draft`, `moment`, or both.** With `status: draft` it is a draft, work that is saved and come back to. With `moment` and no status it is scheduled, and replaces its post at that moment. With both it is a draft that holds the moment it is to be scheduled for. Write the moment as a moment, `moment: 2027-03-01T07:00:00Z`, which passes, or as a span of time counted from the minute a copy is seeded, `moment: P30D` for thirty days, so that it lies ahead in every copy, whenever that copy is started. A span is written as ISO 8601 writes a duration, in whole weeks, days, hours and minutes: `P2W`, `P30D`, `P1DT12H`, `PT20M`. A coming version says at least one of the two.
  - **`dateByMoment: true`,** where the post is to be dated by the moment the coming version goes out. Left out, the post keeps its date: a coming version without a `date` is given its post's, and one with a `date` of its own dates the post by that. That date may not lie after the moment the coming version goes out: the site refuses such a coming version at its moment, and the post stays as it is.

  A post may have several, each a file of its own. The coming version has its post's slug and parent, so the post keeps its address when it goes out. On a site in several languages it lies in its language's folder, `pages-coming/sv-SE/sommartider.md`, and names the post's file in that language; files with the same name in two languages' folders, each naming its language's file of one post, are one coming version in two languages.

  ```markdown
  ---
  title: "Opening hours"
  versionOf: pages/opening-hours.md
  moment: P30D
  ---

  The lamp room is open every day from nine to six.
  ```

  `konzilo up` seeds it as a coming version in the source repository, under an ID of its own that is the same at every seeding, naming its post by the post's ID, so that the public site shows the post as published, and a scheduled one replaces it at its moment. One whose moment, written as a moment, had passed at the first build goes out at that build, with a warning that says so.

  The seed stops, and the start fails, where a coming version

  - names no post under `versionOf`,
  - names a path that is no post of the demo content,
  - names a draft or a post dated ahead, which no copy starts with as published,
  - names a post of another type than the one whose folder it lies beside,
  - names a post in another language than its own folder's,
  - is neither a draft nor given a moment, or
  - gives a moment that is neither a moment nor a span of time.

  The seed's log, `konzilo compose logs seed`, names the file and what is wrong: `seed: the demo content cannot be seeded: pages-coming/summer-hours.md: versionOf names "pages/opening-hour.md", which is no post of the demo content`. Put it right and start again.

  `npm run dev` and `npm run build` leave every such folder out of `content/`, whatever the moment, and say so, `konzilo: left out pages-coming/summer-hours.md, a coming version, which only the editor in Compose holds`. Demo content sets no coming version to be published with other posts, though a publishing set made in the editor may hold one: `publishedWith` on a coming version is read as none, and the seed says so in its log, `seed: pages-coming/summer-hours.md: publishedWith is read as none, since demo content sets no coming version to be published with other posts`. The core's demo content holds two: a draft of the page *Patient harbours and the lantern*, which is being rewritten, and one of the page *Early lanterns and the library*, whose opening hours change thirty days after the copy is seeded.
- **A public host refuses it,** as it refuses the core's: a build for an origin other than a local copy's, `http://` and `localhost`, `127.0.0.1`, `[::1]` or a name under `.localhost`, with no `content/` stops, and copies nothing.
