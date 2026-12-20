# The site template

`files/` holds what [`bin/new-site`](../bin/new-site) copies into a new site repository, and `demo-content/` the fictional content a local copy starts with, unless the site repository has its own.

On a developer's computer, Konzilo's command, `konzilo`, comes by the computer's script, which checks Docker, Node, npm and Git, says how to install what is missing, and installs the command for you alone; the line that runs it is in the Compose guide at the release's tag ([`compose/`](../compose/README.md#konzilos-command-on-a-computer)).

```bash
bin/new-site demo                   # a site repository that pins this checkout by its path
bin/new-site --release vX.Y.Z demo  # one that pins the release vX.Y.Z, and installs and runs anywhere
cd demo
```

To work on the site's templates, on this machine:

```bash
npm install
npm run dev            # Astro's dev server, at http://localhost:4321
npm run build          # the static site, in dist/
```

To run all of it in containers, with Forgejo and the editor ([`compose/`](../compose/README.md)):

```bash
docker compose up --wait            # returns when its hosts answer
docker compose run --rm code        # the account's current second-factor code
docker compose run --rm code ebba   # a person's, by name
docker compose down                 # stops it, and keeps what is saved
```

`.env` holds the five ports: the public site, the editor, Forgejo, the live preview and the local mailbox's page, each its own origin on the name the copy goes by, `localhost` until `KONZILO_LOCAL_HOST` in `.env` names another: `127.0.0.1`, `[::1]` or a name under `.localhost`, such as `<name>.localhost`, whose cookies no other local copy shares ([`compose/`](../compose/README.md#the-name-a-local-copy-goes-by)). The public site's `/admin` leads to the editor, as `/sv/admin` and every other language's prefix do on a site in several languages; the site description's `adminPath` names another path, such as `"/editor"`, or `false` switches it off ([ADR 0093](../docs/adr/0093-lead-a-path-on-the-public-site-to-the-editor-admin-by-default.md)). Sign in to the editor as `anna`, with the password in `local-secrets/account-password` and a code from the command above. `KONZILO_PEOPLE` in `.env` gives the copy people in each role instead, such as `anna:admin,ebba:editor,rut:reviewer`, each with the same password and a code of their own from `docker compose run --rm code <name>`; the next start adds whoever it lists, and removes no one ([`compose/`](../compose/README.md#a-local-copys-people)). A Reviewer signs in at the live preview's port, since the editor tells them they can save nothing there, and finds there the demo content's draft, *Distant workshops and the river*, at `/distant-workshops-and-the-river/`, which the public site does not show. The live preview's port, opened in a tab of its own, lets you browse the site as it stands now, or at any later moment at which a scheduled post or a draft with a moment goes out, chosen in the toolbar on each page, which also says the page's status, leads to its form and, on a post's page, lists the post's coming versions, each leading to the page with that version, through the same sign-in, without a word once you are signed in to the editor. A save makes a commit in the site's Forgejo, and within a minute a post set to published shows on the public site. The demo's contact form, at `/pages/contact/` on the public site, is taken by the service in its role for visitors and kept in the volume `service-data`. What it takes shows on the editor's *Submissions* page, which downloads it as CSV too. Every mail the copy sends lands in its local mailbox, whose page is at the fifth port, `KONZILO_PORT_MAIL`, and which keeps each and sends none on: a form's submission, once an Admin has given the form recipients on the editor's *Mail* page, where the days its submissions are kept are set too, and Forgejo's, such as the link to choose a password that a colleague added on the *Users* page gets. The *Mail* page starts with the mailbox as its mail server, and an Admin may name another ([`compose/`](../compose/README.md#a-local-copys-mailbox)). An Admin finds a person's submissions by what they wrote, downloads them and erases them, on the editor's *Personal data* page. After a change to the core, add `--build`.

`new-site` needs git, Node and npm, and curl for a release, and Compose needs Docker. The site's name becomes its folder and later its hostnames, so it must be a hostname label: lowercase letters, digits and inner hyphens, at most 63 characters.

The template's `site-description.json` is the demo model, in British English (`"language": "en_GB"`), with one form, `contact`, which a page of the demo content places, and one type of the site's own as a sample, the report, whose field `documents` names documents of the document library, and whose page, `src/pages/[...report].astro`, lists them as links, each with its type and size after it, through Konzilo's `documentsOf()`. The demo content holds no report. `demo-content/` holds what that model's content files look like, as `content-format.md` describes them.

## A field that chooses posts

A post's field of the type `post` chooses other posts of the site, held by their IDs, which follow their titles and addresses ([`content-format.md`](../content-format.md#posts-that-choose-posts), [ADR 0088](../docs/adr/0088-let-a-posts-field-choose-other-posts-by-their-ids.md)). A report that names the pages it is about would declare, among the report's fields in `site-description.json`:

```json
"about": { "label": { "en": "About", "sv": "Om" }, "type": "post", "control": "post", "postTypes": ["page"] }
```

The editor shows it as a search among the pages, by title, and the build writes each choice as its title, address and content file, which a template links to, and whose entry Konzilo's `chosenPosts()` gives, for whatever else a template shows of each chosen page, such as its title or its excerpt:

```astro
---
import { chosenPosts } from '@kntnt/konzilo/astro/chosen-posts';
const pages = await chosenPosts(report, 'about');
---
<ul>{pages.map(({ entry, url }) => <li><a href={url}>{entry.data.title}</a></li>)}</ul>
```

A choice that has no page now is left out with a warning on *Publishing*, and the report is published. A post list filters by such a field, `where="about=this"` in a page's body listing the reports about it.

## The start page

An Admin may choose a page as the start page in the editor's *Site settings*, under *Start page*, and edit it as any page. `src/pages/[...start].astro` draws it at the root, through Konzilo's `Body`, from the `entry` that Konzilo's `startPages()` gives it, a canvas without header and footer, and its post list's later pages at `/page/2/` and on; where none is chosen, as on a site in several languages, it draws the template's own start page, the newest articles ([ADR 0033](../docs/adr/0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md)). A site whose start route draws only a page of its own shows that, and the chosen page nowhere, so a design's start route draws `entry` where it has one.

## A site that takes a design package

A site may take its look from a design package, which holds a design's components, presentations and styles, installed in the site repository and named by its package specifiers ([ADR 0054](../docs/adr/0054-take-a-sites-design-from-the-konzilo-design-system.md), [ADR 0060](../docs/adr/0060-let-a-site-declare-its-components-and-check-what-they-hold.md)):

- **Its components** are the site's by `componentsFrom` in `site-description.json`, the package's JSON file of them, with the site's labels under `componentLabels`, and what they hold is checked by `componentChecks`, the package's module ([`content-format.md`](../content-format.md#a-sites-own-components)). The package's file gives the texts an editor reads where that check refuses a component, in each language the package has them in, and the site gives texts of its own over them under `componentLabels` too ([`content-format.md`](../content-format.md#what-a-components-check-gives)). A type's `elements` names those its posts may hold.
- **Its Astro components draw them,** registered in `astro.config.mjs`: each component's by its directive's name under `konzilo({ directives })`, and each presentation a post list names under `presentations`, as the template registers its own form, list and cards.
- **Its styles stand in place of the template's own:** its body styles and tokens go to `bodyStyles` and `tokens`, the class its body styles are written for to `bodyClass`, and its stylesheets to the layout, in place of those in `src/styles/`. The editor's body field shows a body's text in the same body styles, under that class.
- **The widths it draws images at go to `images`:** for each context, a body's image, a gallery's, the lightbox's, a hero's and a card's, the widths of its versions and its `sizes`, so that a browser loads a version no wider than the design draws the image, and the aspect ratio it draws a body's, a gallery's, a hero's or a card's image in, `ratio`, if any, to which each image is cropped around its focal point. A context it leaves out keeps the core's, which fit the template's own measures and crop nothing. The template's templates take a card's and the main image's from `imageVersions()`, with the image, for its focal point ([ADR 0022](../docs/adr/0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md)).

Konzilo Design is one such package, and a site's choice, not the core's: nothing here requires it. A site that `new-site` has just made is wired to it by its own command, `konzilo-design wire <site>`, run from a checkout of [`konzilo/konzilo-design`](https://github.com/konzilo/konzilo-design) on the site's folder; its first release with the command is 0.23.0. It writes the configuration, the site description's declarations, a thin layout and the templates, and removes the template's own styles. What it writes, and how a later release reaches the site, is in its guide, [*How a site takes its design*](https://github.com/konzilo/konzilo-design/blob/main/docs/spec/konzilo.md#how-a-site-takes-its-design).

## A site's data sources

A site may bring content from outside, such as a distributor's press releases or a trading venue's prices, through a data source: a module of its own, such as `sources/exchange.js`, declared under `sources` in `site-description.json`, which the core runs at its interval in Compose, in the container `sources`, and whose answer, posts, dataset rows and documents, it writes under the source's own account through the intake ([`content-format.md`](../content-format.md#data-sources), [ADR 0087](../docs/adr/0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md)). An Admin gives it its settings, such as a key to the interface it reads, on the editor's *Sources* page, which keeps them in the service's data and never in Git, runs it at once there, and sees how its runs go. A change to the module's code reaches `sources` once it starts again, `docker compose restart sources` ([`compose/`](../compose/README.md)).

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
   import { runSteps } from '@kntnt/konzilo/migrations';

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

## A site that pins a release

`new-site --release vX.Y.Z` fetches the release's package, `kntnt-konzilo-X.Y.Z.tgz`, the file attached to the core's GitHub release, into the site's `vendor/`, and pins it there: `"@kntnt/konzilo": "file:vendor/kntnt-konzilo-X.Y.Z.tgz"`. Git tracks the file, so the site installs on any machine, a build needs nothing from GitHub, and the lock's `integrity` holds its bytes ([ADR 0011](../docs/adr/0011-pin-a-versioned-core-in-each-site-repository.md)). Run it from a checkout of the core at the same tag, since the site's files come from the checkout's template. `KONZILO_RELEASES` names another place to fetch them from: an address under which a release's file is at `<tag>/<file>`, as under GitHub's `https://github.com/konzilo/konzilo/releases/download`.

It fetches the release's Compose files too, `konzilo-compose-X.Y.Z.tgz`, the file attached beside the package, and unpacks them into the site's `vendor/konzilo/`: the core's `compose.yaml` and server overlay, each of the core's images named by the digest the release pushed to `ghcr.io/konzilo`, signed, listed and scanned, with the files of the core they name and `versions.env`. The site's `compose.yaml` includes them from there, and its `.env` names `./vendor/konzilo` as `KONZILO_CORE`, so that `docker compose up --wait` pulls the release's images and needs no checkout of the core on the machine ([ADR 0011](../docs/adr/0011-pin-a-versioned-core-in-each-site-repository.md)). Git tracks them, as it tracks the package. Before it reads either file, it checks each against the bundle of its signature, `<file>.sigstore.json`, attached beside it, and the core's maintainers' public key, [`compose/image-signing-key.pub`](../compose/image-signing-key.pub), by the cosign `versions.env` pins, in Docker, and makes no site from a release whose files that key did not sign; `KONZILO_SIGNING_PUBLIC_KEY` names another public key, for a release signed by another key, such as a test's. Each image's signature, and each platform's list of its contents, is checked against the same key with cosign, `cosign verify --key image-signing-key.pub --insecure-ignore-tlog=true <image>` for each image `vendor/konzilo/compose/compose.yaml` names by `ghcr.io/konzilo/`, and `cosign verify-attestation --key image-signing-key.pub --insecure-ignore-tlog=true --type spdxjson <image>@<platform's digest>` for each platform's list ([`compose/README.md`](../compose/README.md#a-site-on-a-server-of-its-own)); the signatures are in the registry beside the images, and in no transparency log, which is what the flag says.

To raise the pin to the release vX.Y.Z, in the site repository, with the package and the Compose files in one commit, so that the images move with the code, first fetch both files with their signatures and check each against the core's maintainers' public key, `image-signing-key.pub` from the core's `compose/`:

```bash
release=https://github.com/konzilo/konzilo/releases/download/vX.Y.Z
for file in kntnt-konzilo-X.Y.Z.tgz konzilo-compose-X.Y.Z.tgz; do
  curl -fsSL -o "vendor/$file" "$release/$file"
  curl -fsSL -o "vendor/$file.sigstore.json" "$release/$file.sigstore.json"
  cosign verify-blob --key image-signing-key.pub --insecure-ignore-tlog=true --bundle "vendor/$file.sigstore.json" "vendor/$file"
done
```

Go on only where cosign says `Verified OK` of both; a file it refuses is not the release the core's maintainers signed, so remove the files fetched and use nothing of them. Then:

```bash
rm vendor/*.sigstore.json
npm install @kntnt/konzilo@file:vendor/kntnt-konzilo-X.Y.Z.tgz   # writes the pin and the lock
git rm vendor/kntnt-konzilo-<the old version>.tgz
git rm -r -q vendor/konzilo && mkdir vendor/konzilo
tar -xzf vendor/konzilo-compose-X.Y.Z.tgz -C vendor/konzilo && rm vendor/konzilo-compose-X.Y.Z.tgz
git add vendor package.json package-lock.json
```

The core names the one Astro it runs with, so where the release raises Astro, as its changelog says, npm refuses that install until the same install raises the site's Astro with it, exactly: `npm install --save-exact @kntnt/konzilo@file:vendor/kntnt-konzilo-X.Y.Z.tgz astro@A.B.C`.

What the site template gained between the two releases, the changelog says; a raised pin does not bring it.

npm reads `overrides` from the site's own `package.json` alone, never from the core's, so the template carries those of the core's that keep a site past an advisory, `css-what` and `css-select` for now, held equal to the core's. Where a release's changelog raises or drops one, raise or drop the site's with it.

A site that pins the core by a checkout's path, as `new-site` makes one without `--release`, names that checkout in `.env`'s `KONZILO_CORE` and the two paths in `compose.yaml` instead, and Compose builds the core's images from it, `docker compose up --wait --build` after a change to it; that is for the core's own development.

## A site on a server of its own

A server runs this repository as it is, with the core's server overlay beside its `compose.yaml`, `vendor/konzilo/compose/server.yaml` where the site pins a release, and a settings file of the server's own, `server.env`, beside `.env`, which names the site's hosts, its certificates' CA, Forgejo's mail server, the first Admin and the backup's destinations, and which this repository's `.gitignore` keeps out of Git ([`compose/`](../compose/README.md#a-site-on-a-server-of-its-own)). A server runs a site that pins a release alone, as [A site that pins a release](#a-site-that-pins-a-release) says.

To run the site on a server, push this repository where the server can clone it, make a fresh Ubuntu 26.04 LTS server with two processors at least, and run the line the core's release carries, as root, as the Compose guide at that release's tag gives it, with its SHA-256, which asks for the rest and starts the site ([`compose/`](../compose/README.md#installing-a-site-by-one-line)). It prepares the server, clones this repository into `/srv/konzilo/site`, owned by the account `konzilo`, writes `server.env` of the answers, starts the site, says which DNS records to set, and shows the backup's key once, to be kept apart from the server. Each answer is an option too, for a server installed with no terminal. A server's site starts with no person and no demo content: its first Admin is invited by mail, and its content is written in the editor or brought from a local copy's archive, as [A site brought from an archive](#a-site-brought-from-an-archive) says.

To update it, raise the pin here and push, then run `konzilo update` on the server, as `konzilo` in the site's folder, `sudo -u konzilo -i sh -c 'cd site && konzilo update'`: it checks the new images' signatures, takes a backup, pulls this repository and the images, and starts the new version, bringing the one before back where the new one does not come up, and saying why ([`compose/`](../compose/README.md#updating-a-site-on-a-server)). The site backs itself up to the destinations `server.env` names, and `konzilo restore` brings a backup back, on that server or on a new one the line prepares with the same answers and the backup's key ([`compose/`](../compose/README.md#backing-a-site-up)).

## A site brought from an archive

An archive that `konzilo export` wrote holds the site repository as `site.bundle` beside everything else of the site ([ADR 0006](../docs/adr/0006-move-a-site-with-one-archive.md)). To run it on another machine, clone the site from it, `git clone site.bundle <name>`, which brings its `vendor/` where it pins a release, or name the core's checkout where it pins one by path, as [A site that pins a release](#a-site-that-pins-a-release) says, set this machine's ports and secrets, install it, and run `npx konzilo import <archive>` in its folder before its first `docker compose up --wait`, with `--identity <key file>` for an archive locked to a key pair; one locked by a passphrase asks for it. The archive's own `README.md` says each step. A locked archive, whose file ends in `.age`, is opened first to clone the site from it, with the standard `age` command: `age --decrypt --identity <key file> --output <name>.konzilo <archive>`, or without `--identity` where it asks for the passphrase, and then `tar -x -f <name>.konzilo site.bundle`.

## A site's own demo content

A site that shows itself with posts of its own keeps them in its repository, in `demo-content/` at its root, which Git tracks. They are fictional, as the core's are, and never a live site's content.

- **Its shape** is that of the core's `demo-content/`: published content files of the model the site's own `site-description.json` declares, as [`content-format.md`](../content-format.md) describes them. A post is in its collection's folder by its slug, `articles/harbour-lights.md`, and a term in its taxonomy's, `categories/news.json`; the site's settings are in `settings.json`, and its menus, redirects and services in `menus/<menu>.json`, `redirects.json` and `consent.json`, where it has them; and an image is a master in `media/`, named by its original's stem and hash, `media/golden-harbours-and-the-harbour-898a545757.webp`.
- **A local copy starts from it** in place of the core's, never with both. `npm run dev` and `npm run build` copy it into `content/` when there is none, and `docker compose up --wait` fills a new Forgejo's source repository with it as source files, its media in Git LFS, so that the editor shows it and a save publishes it. A site repository without one gets the core's.
- **A post dated ahead is a scheduled post.** Write it as any other, with the moment it goes live as its `date`, `date: 2026-12-01T07:00:00Z`. `docker compose up --wait` seeds it as scheduled, so that the editor lists it with its moment and the intake publishes it then; `npm run dev` and `npm run build` leave it out of `content/` and say so, since only Compose publishes on time. Once its moment has passed, it is a published post like the others to a new copy, so move its date ahead to keep showing one. Nothing else in the demo content should lead to it, since a copy without Compose has no such post: `npm run dev` and `npm run build` name each link and menu entry that does, by its file, `konzilo: menus/main.json: the entry "Winter" leads to /the-winter-lamps/, The winter lamps, a post dated ahead that is left out, so it leads to no page`, and copy it all the same, leading nowhere, while Compose drops it with a warning of the intake's. Take such a link or entry out of the demo content, or date the post in the past. The page for addresses not found, `not-found.md`, is never scheduled, whatever its date. A site that makes its `demo-content/` by running `konzilo-intake` on source files gets no file for a post not yet live, and runs it with `--now` set after every moment its posts hold; a source file that says `scheduled` then comes with a warning that its moment had passed, since no build saw it wait.
- **A post that says `status: draft` is a draft.** Write it as any other, with `status: draft` after its title and no `date`, since it has not been published. `docker compose up --wait` seeds it as a draft, so that the editor lists it as one, the live preview shows it to anyone signed in there, a Reviewer too, and the public site does not; `npm run dev` and `npm run build` leave it out of `content/` and say so, `konzilo: left out articles/the-unlit-lamps.md, a draft, which only the live preview in Compose shows`, since a copy without Compose has no live preview. A date it has stays its moment in the seed, from which the live preview shows it. As with a post dated ahead, nothing else in the demo content should lead to it: they name each link and menu entry that does, and Compose drops it with a warning of the intake's until the draft is published. `draft` is the only status demo content says. The core's demo content holds one, the article *Distant workshops and the river*.
- **A document is a file with its facts,** a PDF, a JPEG, a PNG or a WebP. Put it in `documents/<slug>.<type>`, `<type>` `pdf`, `jpeg`, `png` or `webp`, with its facts in `documents/<slug>.json` as a build writes them: its `title`, its `type`, the same word, its `size` and `hash`, its `pages`, and its `cover`, a master in `media/` named from there, `../media/<name>`, or `null`, an image's `pages` and `cover` always `null`. Name it from a post by its address, `/documents/<slug>.<type>`, in a field of the type `document`, such as a report's `documents`, or in a link in a body. `docker compose up --wait` seeds it as an upload in the editor leaves it, an entry of the document library with its title, page count and cover, and the post names it by that entry; the first build publishes it while a published post names it, and one only a draft names once the draft is published. `npm run dev` and `npm run build` copy `documents/` as it is. The core's demo content holds no document.
- **Posts that list one another under `publishedWith` are a publishing set,** published together, at the moment the last of them is due, or not at all. Write it on one member, the others by their files' paths in the demo content: `publishedWith: [articles/the-press-release.md]`. Only a post dated ahead or a draft can be a member, since a published post is free of every set. `docker compose up --wait` writes the set into the source repository, so that each member's form names the others under *Published with* and the *Publishing* page shows them waiting together; a mark on a post it seeds published, or a path to one or to no post, it reads as none, and says so in its log, `seed: articles/….md: publishedWith is read as none, …`. `npm run dev` and `npm run build` leave the members out, and the key out of every post they copy. The core's demo content holds no set.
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

  `docker compose up --wait` seeds it as a coming version in the source repository, under an ID of its own that is the same at every seeding, naming its post by the post's ID, so that the public site shows the post as published, and a scheduled one replaces it at its moment. One whose moment, written as a moment, had passed at the first build goes out at that build, with a warning that says so.

  The seed stops, and the start fails, where a coming version

  - names no post under `versionOf`,
  - names a path that is no post of the demo content,
  - names a draft or a post dated ahead, which no copy starts with as published,
  - names a post of another type than the one whose folder it lies beside,
  - names a post in another language than its own folder's,
  - is neither a draft nor given a moment, or
  - gives a moment that is neither a moment nor a span of time.

  The seed's log, `docker compose logs seed`, names the file and what is wrong: `seed: the demo content cannot be seeded: pages-coming/summer-hours.md: versionOf names "pages/opening-hour.md", which is no post of the demo content`. Put it right and start again.

  `npm run dev` and `npm run build` leave every such folder out of `content/`, whatever the moment, and say so, `konzilo: left out pages-coming/summer-hours.md, a coming version, which only the editor in Compose holds`. Demo content sets no coming version to be published with other posts, though a publishing set made in the editor may hold one: `publishedWith` on a coming version is read as none, and the seed says so in its log, `seed: pages-coming/summer-hours.md: publishedWith is read as none, since demo content sets no coming version to be published with other posts`. The core's demo content holds two: a draft of the page *Patient harbours and the lantern*, which is being rewritten, and one of the page *Early lanterns and the library*, whose opening hours change thirty days after the copy is seeded.
- **A public host refuses it,** as it refuses the core's: a build for an origin other than a local copy's, `http://` and `localhost`, `127.0.0.1`, `[::1]` or a name under `.localhost`, with no `content/` stops, and copies nothing.
