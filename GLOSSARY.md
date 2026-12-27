# Konzilo

Konzilo is a core for websites whose editors write in Sveltia CMS with a Crepe body field, and whose visitors get a static site built by Astro from files in git. This glossary holds the words the code and the people use for it.

## People and roles

**Editor**: A person at a customer who writes or publishes content, whatever their role. _Avoid_: author (an article's author is a term), user; "editor" alone for the Editor role or the body field.

**Customer**: An organisation that has a site on Konzilo. _Avoid_: client, tenant.

**Kntnt**: The company that created Konzilo and contributes to it, as Automattic does WordPress and Acquia Drupal, and builds, hosts and runs Konzilo sites in its own hosting: Kntnt Sweden AB, which holds the copyright in Konzilo and its name. Konzilo, never Kntnt, names the project, its code, its packages and anything else of it.

**Admin**: The customer's highest role: manages the customer's users and changes menus, site settings, redirects and services. _Avoid_: site owner, administrator.

**Editor role**: The customer's role for writing: writes content, reads every draft and may publish.

**Reviewer**: The customer's role for someone who must read what is coming without changing anything, such as a chief executive, a board member or a legal adviser: an account of their own, with a second factor, in the site's team `reviewers`, which signs in to the live preview in a tab of its own and sees there what an Editor sees, never enters Sveltia, and cannot save, publish or comment. Not an editor. _Avoid_: viewer, guest, read-only editor, approver.

**Colleague**: A person an Admin adds on the *Users* page, in Swedish *Användare*, as an Admin, an Editor or a Reviewer: an account of their own, made with a password nobody is given, whose first password they choose themselves from a link in the one mail Forgejo sends them. _Avoid_: invitee, member, user (alone).

**Removed account**: The account of a person an Admin has taken off the site: it can no longer sign in or save, and it is kept, so that the person's earlier saves still name them. The *Users* page lists it only when asked to show every account, and an Admin may give it a role again, or delete it for good. _Avoid_: archived (an archive moves a site), deactivated, deleted.

**Deleted account**: A removed account an Admin has then deleted from Forgejo on purpose, after typing its name to confirm, so that it can never be given a role again. Konzilo keeps its name, so that every form's history still names the person behind each of their saves. _Avoid_: purged account.

**Instance administrator**: The account `konzilo` on a site's Forgejo, listed to nobody else, which belongs to whoever runs the machine the site runs on: Kntnt holds it on a hosted site, and on an imported site whoever runs that site does. _Avoid_: Admin.

**Operator**: Whoever runs the machine a site runs on, and may run every command there: a server's owner, or, in its own hosting, a person at Kntnt. _Avoid_: admin, sysadmin.

**Machine account**: A Forgejo account that a program uses, enrolled with a second factor like any other: one read-only per site for the builder and the service, the feed reader's, which writes the posts made from a feed, one per data source, `source-<name>`, which writes what its source gives and alone may change it, the migrator's, `migrator`, which saves what a site's migration steps bring forward, and the version writer's, `version-writer`, which brings a coming version that has gone out into its post's own source file.

## Sites

**Core**: The released whole of this repository: the Crepe field, the intake, the build, the Node service, the live preview, the Astro integration and the `konzilo` command, as images and one npm package, under one version number. _Avoid_: framework, platform.

**Public API**: What a core release is numbered against by Semantic Versioning: what a site's own files and data rely on, what editors and Admins use in the editor, and what a monitor asks a site, as `docs/public-api.md` lists it, which a test holds to the code. What it does not list may change in any release. _Avoid_: interface, contract (the site design contract is a part of it).

**Site**: One website built on Konzilo: its site repository, its source and content repositories and its public pages. _Avoid_: project, instance.

**Site repository**: A repository that holds what is the site's own and none of Konzilo: its `package.json`, which names the site's major as `engines.konzilo` and lists neither the core nor Astro, its `.env`, and, where it has templates of its own, its site description, templates, styles, components and tests, and any demo content of its own; never its content, and no `vendor/` or Compose file of Konzilo's. _Avoid_: site template, theme.

**Site template**: The files Konzilo starts a site from, `site-template/files/`: those `konzilo new-site` writes as the site's own, its `package.json`, `.env`, `.gitignore` and README, and the built-in templates. A change to the first reaches only sites made after it; one to the built-in templates reaches every site that runs them. _Avoid_: starter, theme.

**Built-in templates**: The site template's Astro configuration, site description and `src/`, which a site whose folder holds no Astro configuration runs from the core release in use, with their content model, and which `konzilo eject` writes into the site's folder as the site's own, after which no update changes them. How they look is part of the public API. _Avoid_: default theme, starter templates, fallback.

**Theme**: A site's look and feel as a whole: Konzilo's components and the site's templates with its design applied. Nothing one delivers, installs or imports. _Avoid_: design (for the whole), theme file.

**Design**: The colours, typefaces, sizes, spacing and settings of Konzilo's components that give a site its look, with the logo and icon it brings, which are the site's content once imported: a design file and the assets it names, made in Konzilo Design or by hand, and imported whole by an Admin. _Avoid_: theme, design package.

**Design file**: The JSON file of a design, which holds its values and settings and names its assets by paths relative to itself. _Avoid_: theme.json, theme file.

**Default design**: The design a site has until an Admin imports one: Konzilo's own, which the demo has too and Konzilo Design starts a new design from. It is starting material, so a design made from it is its maker's. _Avoid_: built-in design, base theme.

**Surface**: A part of a page with a background and every colour that goes on it, from its text to its buttons, such as the page itself, a band, a card or the footer. Its kind, such as `tint` or `brand`, says which of the design's colours those are, in light and in dark mode. _Avoid_: background (for the whole), colour scheme.

**Site exception**: The additional permission to the license, `SITE-EXCEPTION.md`, that leaves a site's content, its look and its built pages outside the license, and whatever changes what the core does under it. _Avoid_: linking exception.

**Site material**: A site's files that only declare, show or style its content: a declaration or a setting, a template, a style or an asset, a page script, and a test or a tool for these. The site exception leaves it outside the license.

**Starting material**: The part of the core a site begins from, and may take on any terms: the site template, the demo content, the default design and the examples in the core's documents. The typefaces of the default design keep their own licenses.

**Extension**: Stand-alone work that changes or adds to what the core does, through a hook of the core's or of the software it is built on. The license holds for it. _Avoid_: plugin, add-on.

**Stand-alone work**: Work that adds to Konzilo from a repository or a package of its own, and is its author's alone: an extension, or a site's content and look.

**Contributor agreement**: `CONTRIBUTOR-AGREEMENT.md`, by which the author of work that goes into the core keeps its copyright and gives Kntnt Sweden AB a license to release it on any terms. _Avoid_: copyright assignment.

**Site description**: The one file, `site-description.json`, that declares a site's content model: in its site repository where the site has templates of its own, else the built-in templates' from the release in use. _Avoid_: schema, config.

**Content model**: A site's post types, taxonomies, fields, allowed elements, menus and settings.

**Built-in type**: One of the core's own post types, `canvas`, `page` and `article`, which a site uses by naming it, and whose fields are the core's; a site may add its own. _Avoid_: core type, default type.

**Canvas**: The built-in type of a blank page, without the site's header and footer, built of components alone; in Swedish *arbetsyta*, as design tools name a canvas. _Avoid_: landing page (for the type), blank template.

**Page**: The built-in type of a page with the site's header and footer, and its date, name in breadcrumbs, teaser and search and sharing fields. _Avoid_: static page.

**Article**: The built-in type whose fields are the article parts, the same on every site, with its authors, its category and its topics. _Avoid_: post (for the type), blog post, story.

**Author**: A person credited with an article: a term of the built-in taxonomy `authors`, with a name, a biography and a portrait, the term's image. Not the editor who saves it. _Avoid_: byline (for the person), writer.

**Byline**: The names of an article's authors, in the order the editor gave them, the main author first, a list a template shows in the meta line. _Avoid_: author line.

**Meta line**: The line between a post's standfirst and its body that shows its byline, its date and its category, written by its type's format: text with variables in braces, such as `{authors}`, which an Admin sets per type and language, never per post. _Avoid_: byline (for the whole line), dateline.

**Category**: The term of the built-in hierarchical taxonomy `category` an article is filed under, one or none. _Avoid_: section, department.

**Topic**: A term of the built-in taxonomy `topics`, what an article is about, as many as fit. _Avoid_: tag, keyword.

**Field**: A value a post type declares beside its title and body: one of the core's own, the search and sharing fields, a post's terms, or one of the site's own. _Avoid_: custom field, property.

**Moment field**: A post's field of the type `moment`, which holds a day and a time of day, such as when an event starts: taken in the editor's browser's time zone, which the form names, kept to the second in UTC as the post's own date is, and shown in the site's time zone by `longMoment()`. Not a field of the type `date`, which holds a day with no zone. _Avoid_: datetime field, timestamp.

**Field group**: One section of a post's form, with an optional heading and one menu, *Revert Changes*, *Restore Default* and *Clear*, over every field it covers, such as the working name, the name in breadcrumbs and the slug. Only the form has it; a source file holds the fields flat. _Avoid_: group (alone, for search, sharing and structured data in the source, or a settings group), fieldset, panel.

**Article parts**: The fields of the core's that name the parts of an article: the eyebrow, the main headline and the subheadline, the standfirst, the teaser with its image, headline and text, and the name in breadcrumbs, beside the main image, which is the featured image. A part left empty falls back to another by one set of rules, which the editor and the site share. _Avoid_: deck, kicker, lead (for the standfirst).

**Working name**: A post's title where the post has a main headline of its own: the name lists and menus show, and breadcrumbs too where the post has no name in breadcrumbs and no menu entry leads to it, and the one a new slug is made from. _Avoid_: internal title.

**Teaser**: What shows a post elsewhere, in a list, a search result or a shared link: its image, headline and text, each the post's own or what it falls back to. _Avoid_: card, excerpt (for the teaser as a whole).

**Structured data type**: The schema.org type a post's page names it by in its structured data, such as `AboutPage` or `NewsArticle`: its own choice, else its type's from the site settings, among those its type offers. A kind of article makes the post an article to search engines and social networks, whatever its type. A type of the site's own may also be given a job posting, an event or an office, `JobPosting`, `Event` or `LocalBusiness`, whose properties its fields give as the site description maps them. _Avoid_: schema (alone), schema type.

**Vacancy**: A post of a type given `JobPosting`, a job the customer advertises, whose own page holds its job posting. _Avoid_: job posting (for the post), job ad, opening.

**Job posting**: The `JobPosting` a vacancy's page holds in its structured data, its properties from the vacancy's fields. Not the post, which is a vacancy. _Avoid_: job ad.

**Office**: A post of a type given `LocalBusiness`, one of the customer's places, with its postal address; a vacancy or an event may choose it as its place, and it stands as a `LocalBusiness` in the structured data of each page that shows it, and of no other. _Avoid_: location, branch, store.

**Hierarchical type**: A post type whose posts have parents, so that its addresses and published files follow their paths. _Avoid_: nested type, tree.

**Path**: A post's ancestors' slugs, from the top, and its own, joined by `/`, as `about-us/team`.

**Rule data**: `rules.json`, the core's list of the elements it can publish and what each may hold, which the field and the intake both read. _Avoid_: schema, allowlist.

**Content format**: The shape of the published files, described in one document, `content-format.md`, so that any tool can read them. _Avoid_: schema, export format.

**Demo content**: The fictional content a fresh local copy gets, as files: the site repository's own, in its `demo-content/`, where it has any, else the core's. _Avoid_: sample content, test data.

**Body styles**: The stylesheets a site names for the body text of its posts, which style it alike on the site and in the Crepe field. _Avoid_: theme, prose CSS.

**Site identity**: A site's title, logo and icon. _Avoid_: branding.

**Site icon**: The square image a site is known by in browser tabs, from which every icon size is made. _Avoid_: favicon.

**Site settings**: The site-wide texts and choices outside posts: the identity, the menus, the settings its description declares and the core's settings groups. _Avoid_: options, theme settings.

**Settings group**: Site settings of the core's own, declared with their defaults and the same on every site they apply to, under a name no site setting may take. _Avoid_: core settings.

**Dataset**: Rows of declared columns a site holds as one file, in Swedish *datamängd*, declared in the site description and written either by editors or by one data source, which templates read and a site's components are handed, such as a share's closing prices or a financial calendar; Admins and Editors change one editors write on the *Datasets* page, in Swedish *Datamängder*. Not a post: its rows have no page of their own. _Avoid_: table (for the whole), data feed, collection.

**Row**: One entry of a dataset, in Swedish *rad*, with a value for each of its columns; a row editors write is a draft, published, or published at a set time, as a post is. _Avoid_: record, item (an incoming feed's), entry.

**Column**: One value every row of a dataset has, in Swedish *kolumn*, declared with its name, its type, whether it is required and its label; a text column may be translated, with a value in each of the site's languages. _Avoid_: field (a post type's), attribute.

**Key**: The column or columns that make a dataset's row unique, in Swedish *nyckel*, such as `date`, by which its rows are sorted and a row is put or removed. _Avoid_: ID (a source file's), primary key.

**Insert**: A post of a type without an address, which a setting of the type `insert` may choose and a site's template places, such as a call to action under every article; it has no page of its own, and the live preview draws its body alone while it is edited, chosen or not. _Avoid_: block, snippet, partial, reusable block.

**Chosen post**: A post that a post's field of the type `post` chooses, held in the source by its ID, which follows its title and address, and is left out with a warning while it has no page; such as a case study's industry or a talk's speakers. _Avoid_: relation, reference, linked post; related post, which a list ranks by shared terms.

**Menu**: A list of links a site's design shows, declared in the site description and filled by an Admin; each entry leads to a post's current address or to a link, and may have a line of description under it. _Avoid_: navigation.

**Local**: The copy of a site a developer runs in Compose. _Avoid_: dev site.

**Local name**: A name a local copy may go by, which no browser lets leave the machine: `localhost`, `127.0.0.1`, `[::1]` or a name of any depth under `.localhost`, such as `acme.localhost`. A copy goes by one, `localhost` until its `.env` names another, every host on its own port. _Avoid_: dev domain, local domain.

**Live**: The online copy of a site. _Avoid_: prod.

## Editing and publishing

**Source repository**: The repository in a customer's Forgejo that holds what editors write. _Avoid_: editorial, content repository.

**Source file**: One file in the source repository, named by a generated ID that never changes.

**ID**: A source file's generated name, by which every reference holds its target.

**List group**: One run of the editor's navigation under a heading that names it, or, where a row of icons has no room for one, after a line, named for a screen reader; the core's alone and the same on every site, such as *Content*, *Inserts*, *Terms*, *Libraries* and *Settings* in the list of collections, and *Publishing*, *Forms*, *Addresses and searches*, *Data*, *Privacy* and *People* among the editor's own pages; one with nothing a person may open is left out, with its heading or line. _Avoid_: section, category (a taxonomy's), divider (Sveltia's line, which names nothing).

**Crepe field**: The body field in Sveltia, built on Milkdown's Crepe with Konzilo's own nodes. _Avoid_: block editor, rich text editor.

**Structure field**: The body field of a type that chooses it, a tree of the body's levels, cards within cards, the selected one as a small form, led to by a click on the preview, with a Markdown view of the same body, a textarea with a line down the side of each directive. Its tree marks a block the site refuses, and the component the page marks for it, with the page's red line and a mark on the block's row, and the block's form tells each refusal in full, with a button for each of its acts. Its Markdown view marks the same blocks, a red line down the side of a refused directive and a band behind a refused block, and tells the refusals of the block the caret is in under the text, with the same buttons. A refusal stands on the block that holds its line, and an act has a button only where the block it would change is known to be the one the site refused. _Avoid_: page builder, block editor.

**Kept block**: A block in the Crepe field holding an element it has no form of yet, or one its post type does not take, as its own bytes, shown as source and moved whole. _Avoid_: protected block, raw block.

**Early check**: The body check in the browser, in the Crepe field, behind the count of a page's refusals beside Save where the live preview gives no answer, and at Save, by Sätteri's WebAssembly build. It runs no check of a site's own. The intake remains the check that counts. _Avoid_: client-side validation.

**Intake**: The program that reads the source files, checks each file and the whole set, and writes the content files or refuses. _Avoid_: converter, serializer, gate.

**Body check**: The one implementation that reads a post's body against the rule data and writes it in the exact form, handed its reader so that the intake and the field run the same code. _Avoid_: validator, serializer.

**Lock**: An Editor's hold on a form while one tab of theirs has it open, so that no other tab can save it; it ends when the form is left or the tab stops answering. _Avoid_: check-out, reservation.

**Takeover**: Taking a form's lock from the tab that holds it, which then saves no more and keeps its unsaved changes to read. _Avoid_: steal, force unlock.

**Revision**: A form's content as one save left it, kept in the source repository's history; an Editor sees, compares and restores them. _Avoid_: version, history entry.

**Incoming feed**: An RSS 2.0 or Atom feed of another site that an Admin adds on the *Feeds* page, in Swedish *Flöden*, which the site reads at its interval into a post type of the Admin's choice. Its *item* is one entry of it, known by its ID in the feed. _Avoid_: feed alone where the site's own could be meant, import, subscription.

**Feed reader**: What reads the incoming feeds, a timed duty of the service in its role for editors, and the machine account it saves with, `feed-reader`, which alone may change a post made from a feed. _Avoid_: importer, bot.

**Post made from a feed**: A published post that mirrors an item of an incoming feed: it follows the item's corrections, is deleted when the item is withdrawn, stays when the item falls out of a feed of its latest items, and no Editor changes, unpublishes or deletes it. When its feed is removed it becomes a post like any other. _Avoid_: imported post, syndicated post.

**Data source**: A module of a site's own, in Swedish *datakälla*, declared in its site description, which the core runs on a schedule in a container of its own and whose answer, posts, rows and documents, it saves under the source's own machine account, `source-<name>`, through the intake; an Admin sets it and sees how its runs go on the *Sources* page, in Swedish *Datakällor*. _Avoid_: importer, integration, plugin, connector.

**Post made from a source**: A published post a data source wrote, in Swedish *post från en datakälla*, known by the source's own key for it: it follows the source's corrections, is deleted when the source withdraws it, and no Editor changes, unpublishes or deletes it. When its source is taken out of the site description it becomes a post like any other. _Avoid_: imported post.

**Deleted post**: A post whose source file a save removed, which the source history keeps until it is purged; an Editor finds it on the *Deleted* page, in Swedish *Raderat*, reads it with its revisions, and restores it as a draft under its own ID, its revisions following it back. A term, an image library entry or a document library entry is deleted and restored alike, and so is a coming version, which the page names by its post's title; one whose file went because it went out was never deleted, and is not there. _Avoid_: trashed, archived; trash, bin.

**Refusal**: The intake's or `preSave`'s no to something it cannot publish, or to a save made from a form older than the latest save, naming the post, the block or the field, or the file and line, and the reason, by its name in the catalogues, which the editor shows in the interface language, or, where a site's check of a component gives it, in the site's own words or by a name of the site's with texts by language that the refusal carries. One of a body stands on the block it is about, names the setting of a directive it is about where it is about one, and is told in three parts where there is room: a short name, what is wrong and what to do. Where the editor counts a page's refusals or marks a block with them, its label calls one a *problem*, in Swedish *problem*. _Avoid_: error, fault, validation failure.

**Act**: What would put a refusal right, as data a field knows how to do, never code: one of a closed set, a setting set to a value or taken out, a block added, a heading's level changed or a mark taken out of a text, done to the block it names by its path. A refusal carries its acts where there is one plain way to put it right. _Avoid_: fix, quick fix, action.

**Foreseen refusal**: A refusal of a scheduled post that waits, or of a coming version that waits, told under the coming version's own file, found before its moment by the check after each build, which runs the intake as the site will stand at that moment, or as it stands now where nothing tells it; it refuses nothing yet and publishes nothing. _Avoid_: future refusal, pre-check.

**Warning**: The intake's word about a post it publishes otherwise than it holds, such as a link shown as text while its target has no page. _Avoid_: refusal, error.

**Ledger**: `.post-ids.json` in the content repository, which only the intake writes: per ID the paths a post has had, the addresses it had while live, the source file's hash and its times, and the publishing set it went out with, with the set's moment; what each scheduled post, and each scheduled row of a dataset, was seen waiting for; the hash of the source file each dataset was last taken from; the moment each post that went out by its triggers did; the publishing sets last taken from the source; what each coming version waits for and the moment it went out, with the date it gave its post; and, under `videos`, each post's video facts with the hash of the source file they were asked for. _Avoid_: index, mapping.

**Content files**: The Markdown and JSON files the intake writes; the published state of a site. A file means *published*. _Avoid_: export, dump.

**Content repository**: The git repository of a site's content files and their history. _Avoid_: content repo.

**Publish**: To make a post's status published, or save a published post, in Swedish *publicera*. A draft is published by the choice *Published* in its form and a save, and a scheduled post by that choice too, or by itself at its moment or once its triggers hold; a published post's form shows that it is published in one line, with no status to choose, and each save of it goes out; and a coming version set to published replaces its post at the next build. _Avoid_: deploy, release.

**Unpublish**: To take a published post off the site, in Swedish *avpublicera*: an act of its own in the post's form, which asks first, saying that the page leaves the site, what a visitor then meets at its address, how many coming versions then wait and what they hold back with them, and that the share links of its coming versions end, and then saves the post as a draft. No choice of status does it. The post's coming versions that were on their way wait until it is published again. On a site in several languages it takes one language's translation off. _Avoid_: depublish, withdraw, set to draft, take down.

**Trigger**: What a scheduled post waits for before it goes out, in Swedish *utlösare*: a moment, the default, or the publishing of another post that meets the conditions an Editor gives; a post's triggers are combined by *and* and *or*, and one that has happened counts however late it is seen. _Avoid_: event (for a trigger), condition (for the trigger as a whole), build request.

**Publishing set**: Posts, and coming versions of posts, set to be published with one another, in Swedish *publiceringsgrupp*: they go out together, at the moment the last of them is due, each dated by it, and while one of them is refused or still a draft, none is published; once published each is free of the set, its later changes going out alone. A post's translations form one by default, and so do a coming version's languages, which an Editor may uncouple; the sets an Editor makes are kept in `publishing-sets.json`. A member that waits for the others is *held back*. _Avoid_: release, link, package, held.

**Coming version**: The next state of a post that is published, in Swedish *kommande version*: a whole post saved beside the published one, as a source file of its own that names its post, with a status of its own, a draft come back to in rounds, scheduled for a moment or for triggers, or published; when it goes out it replaces its post, under the post's ID and at the post's address, and is from then the post, no thing of its own, and until then visitors read the post as it was published. A post may have several, which replace one another in the order of their moments. Once it has gone out, the builder brings it into its post's own source file and removes its file, by one save of the version writer's, so that the post's form holds what is out, and the post's History shows that save as a coming version's going out, with who saved the version last. Deleted, by an editor or with its post, it is on the *Deleted* page, and restored from there as a draft. It is no post of its own: it has no address, stands in no list of posts, and no link or chosen post names it. In the editor it has a form of its own, its type's, which says which post it is a coming version of and holds the moment it goes out apart from the post's date, in a collection of the type's coming versions that the navigation leaves out. It is begun by *New coming version* in its post's form, from the post as the form holds it, from another of the post's coming versions or from nothing, and the post's form lists it. A publishing set may hold it, a share link may show it in its post's place until it goes out, and what only it names, a document or an image, is public once it goes out. _Avoid_: draft (of a published post), revision, pending change, staged version.

**Build**: The run that takes the source files through the intake, commits the content files and makes a new release. _Avoid_: deploy, rebuild.

**Trial build**: The build of a site with a new core release beside the live site, from a copy of the build's own work files, which `konzilo update` must pass before it touches the live site; it passes when it is no worse than the live site's last build, and the live site then takes its pages over. _Avoid_: staging build, dry run, test build.

**Build request**: The flag that starts a site's build; requests written during a build give one more build. _Avoid_: trigger, queue.

**Publish status**: What a post shows its editor: *being published*, *live*, with any warning, *failed*, with each refusal, or, for a scheduled post, *scheduled*, with each *foreseen refusal*, what the check after each build found would refuse it at its moment, or as the site stands now where nothing tells its moment; or *held back*, whatever its own status, for a member its publishing set holds back, naming the member that holds it and why. A coming version has one under its own path, a post's but never *live*, since one that has gone out is its post, and two of its own: that it *waits for its post*, while its post is not published, and that it *has no post*. _Avoid_: build status.

**Unconfirmed change**: A change only an Admin may make, to the settings, a menu, the redirects, the services or a legal page, or only the feed reader or a data source, to a post made from a feed or a source or to a dataset a source writes, a deletion too, whose save Forgejo's feed has not yet named the pusher of; and one that waits for an earlier push to be named, an Editor's save or deletion of a feed's post after a release from the feed, and a data source's change to a document no one is yet known to have saved: the site keeps the version last accepted, if any, while the rest of its build goes live, the *Publishing* page says that it goes live, or a deleted post that it leaves the site, once Forgejo has confirmed that an Admin saved it, that it comes from the feed or the source, that the post no longer belongs to its feed, or who saved the document, and the builder takes it once the feed names whose it may be, and refuses it where the feed names anyone else, or where ten minutes pass with no name (ADR 0008). _Avoid_: pending change, unverified change.

**Build log**: The file where each build adds one line of JSON as it ends. _Avoid_: build history.

**Status address**: The one address on a site's admin host that anyone may read, which answers whether the site builds, publishes on time, is backed up and answers, and names nothing of its content. _Avoid_: health page, status page.

**Migration step**: A step, in Swedish *migreringssteg*, that brings a site's content from the shape the code before it read to the shape the code with it reads, and goes forward only. A site's own is a module, numbered, in `migrations/` of its repository: every copy runs each one it has not run yet at its first build with the new code, over every current source file, saved as one save by `migrator`, and records the step reached in its source's `migrations.json`. The core's own bring forward what a release of the core changes the shape of, such as the publisher's country: unnumbered and recorded nowhere, each tells by the file itself whether there is anything to do, and runs at every build before the site's, in the same save, and wherever the site's bring forward what comes in. _Avoid_: migration (alone, which also names Forgejo's and the service's own), upgrade, schema change.

**Mass-deletion guard**: The stop of a build that would take more than half of a site's posts off it, or of a dataset's rows, and more than one, until confirmed by its code; a data source's run that would take more than half of its posts off the site, by withdrawing them or by dating them ahead, or remove more than half of a dataset's rows, is held in the same way until an Admin confirms it, which is also the build's yes for what it removes. _Avoid_: deletion limit.

**Deploy**: Bringing a new version of a site repository's code to the site on its server; never used for content. _Avoid_: publish, release.

**Release**: One complete set of a site's built static pages; the one its `current` link points to is what visitors get. _Avoid_: version, deployment.

**Live preview**: The site from its own templates, in Swedish *liveförhandsvisning*, as it stands at a moment of the timeline, from Astro's dev server on an origin of its own: the page beside the form in Sveltia, at the moment the post being edited goes out, about a second after an editor stops typing, beside a coming version's form its post's page as it will read when the version goes out, and the site in a tab of its own, browsed as a visitor would, by anyone who may read the site's source, a Reviewer too, signed in through Forgejo. _Avoid_: staging, test copy.

**Marked block**: A block of a draft's body that the live preview's page marks as refused, where it stands, while the rest of the page follows the form: the component a refused block stands in, the nearest, or the block at the top of the body where it stands in none, and of two such, one within the other, the outer. It is drawn as it last went through, blurred, wherever it has been moved since, or as a *stand-in*, with a dashed red line and a label that says how many refusals it holds. Not the mark every block of a page of the live preview carries, `data-konzilo-block`, by which a click finds its way to the field. _Avoid_: failing component, broken block.

**Stand-in**: What the live preview draws for a marked block that never went through: an empty box of a fixed height, hatched, written into the preview's own content file as a paragraph that shows nothing. No build has it. _Avoid_: placeholder, which is an embed's panel.

**Timeline**: The moments at which the site will change, *now* first and then each moment a scheduled post or a draft with a moment goes out, or a post whose triggers hold then, or a scheduled coming version replaces its post, named by its post's title, or a row of a dataset goes out by its own state and moment; the live preview shows the site as it stands at one of them, each post as the coming version that went out last by then. _Avoid_: time travel, future view.

**Share link**: A secret link to one post not yet published, or to one coming version of a published post, which lets someone without a login read it in a static preview build for as many days as an Admin sets, until revoked or until the post is published. A coming version's link is made in the coming version's form, shows the version in its post's place, at the post's address, and ends when the version goes out, when the version is deleted, and when its post is unpublished or deleted; a published post itself has none, since it is shared by its address. _Avoid_: public preview, magic link.

**Open share link**: A share link that opens for whoever holds it. _Avoid_: public link, anonymous link.

**Personal share link**: A share link made for one e-mail address and sent there, which opens in a browser only once a one-time code mailed to that address has been typed in, and which tells the editor who opened it and when. _Avoid_: protected link, private link.

**Preview toolbar**: The small bar on every page of the live preview in a tab of its own, which says what the page is built from, a post with its status or a term, and, for someone who may write, leads to its form on the admin host, and lists the timeline, with the moment the page shows; on a post's page it lists the post's coming versions, each leading to the page with that version, a scheduled one at its moment and a draft where it is chosen, and on a page shown with a coming version it says which, and leads to that version's form; it is dragged anywhere, and tucks into a tab on the left or right edge. _Avoid_: admin bar, edit bar.

**Purge**: Removing something from both repositories' histories for good, and from backups as they expire: a deleted post, coming version, term, image library entry or document library entry, with every revision of it, the content files built from it, the rules that led to it, for a post, each coming version of it whose file is gone, and, for an image library entry, its original, and for a document library entry, its PDFs and covers, where nothing else names them, which an Admin purges from the *Deleted* page; or a passage, such as a person's name and telephone number, from every old revision of every file and from every save's message, with nothing in its place, once no current version holds it, which an Admin finds and purges on the *Purge a passage* page, in Swedish *Rensa textavsnitt*. Every save after the oldest one rewritten gets a new identity, and the record of purges names who pushed it. _Avoid_: erasure (a person's submissions'), delete, unpublish, redact.

**Archive**: The one file that moves a site: the site, that is Forgejo's data, the source repository with its LFS objects, the code, the content repository, the service's data and the accounts, and the release in use, both unless one alone is asked for. One that holds the site is a whole archive or a scrubbed archive, locked to a key pair or a passphrase or left unlocked, by an explicit choice each time; one that holds the release alone is neither, and is never locked. _Avoid_: dump, backup (one use of it).

**Whole archive**: An archive that keeps every secret, so that a restore gives back the logins people had: for backups, restores and a move that keeps them. _Avoid_: full backup, complete export.

**Scrubbed archive**: An archive with nothing in it that logs in, resets a login or opens something, so that people set new passwords where it is imported: for leaving, handover and a move to a server. It keeps the customer's data, visitors' data among it unless the export leaves that on the server. _Avoid_: clean export, anonymised archive.

**Backup**: A whole archive of a site, with visitors' data, that its project takes by itself at its level's times and sends, encrypted, to each of its backup destinations, from within the project, holding every save for the seconds it takes a consistent point of the site, so that a save waits and then goes through. A restore takes one back, `konzilo restore`, and makes again every purge made since it was taken. _Avoid_: dump, snapshot (restic's word for one backup kept at a destination), export (which a person runs).

**Backup destination**: Where a site's backups go, one of up to three a server names: a repository restic writes, on an SFTP server, in S3 or a service that speaks it, Azure Blob Storage, Google Cloud Storage, OpenStack Swift or restic's REST server, or in a place rclone reaches, such as Google Drive, OneDrive, Dropbox, WebDAV or FTP over TLS, each encrypted by restic and opened by the backup's key, and holding, beside the backups, the record of what each purge since its oldest backup took. _Avoid_: target, backend (restic's word for a kind of place), remote (rclone's).

**Backup level**: When a backup destination gets its backups and how many it keeps: `basic`, each night, seven days; `standard`, each night, 14 days and four weeks; `extended`, each hour, 48 hours, 30 days, eight weeks and six months; or `custom`, the server's own times and counts. The longest a level keeps is how long a purged passage lives on in a backup. _Avoid_: plan, tier, retention policy (restic's `forget` rules, which a level gives).

**Visitors' data**: What visitors gave a site: each form's submissions and the consent records. An export leaves it on the server where asked, `--no-visitor-data`, as for a copy of a live site on a developer's own machine, and the manifest says so in `visitorsLeftOnServer`. Not the counts, of consent records not stored or of what the site's policy blocked, nor each form's recipients and retention or the consent revisions, which are no visitor's. _Avoid_: personal data (the site's people's names are that too), visitor records.

**First password**: A password that whoever runs a site gives one person by command, `konzilo first-password`, printed once, which the person changes at their first sign-in, setting up a second factor: how people get in after a scrubbed archive is imported where no mail can bring a link, and a reset by command. _Avoid_: temporary password, one-time password (a second factor's code).

**Manifest**: An archive's first member, `konzilo-archive.json`, which says the archive's format, its kind, what it holds, the core and the Forgejo that made it, and every part's size and SHA-256, by which a reading checks the archive whole before it takes anything from it. _Avoid_: index, table of contents.

## Body elements

**Internal link**: A link to another post, or to a term's page, that an editor chooses by search; held by ID in source, written as its target's current public address. _Avoid_: relative link.

**Simple table**: A table published as a Markdown pipe table. _Avoid_: basic table.

**Structured table**: A table with a caption, a note, a footer section or a merged cell, published as an HTML table of one fixed shape, in a `figure` where it has a note. _Avoid_: advanced table.

**Table caption**: A table's title, the table's own `caption`, which stands above it and names it for assistive technology. _Avoid_: table heading.

**Table note**: The line under a table, such as the source of its figures, the `figcaption` of a `figure` that holds the table. _Avoid_: table footer, which is a footer section's rows.

**Merged cell**: A table cell that spans more than one column or row of its section. _Avoid_: joined cell.

**Embed**: Content from one of the services the site embeds from, put in a post by its address, which the visitor's browser loads only once the visitor consents. _Avoid_: oEmbed, iframe, widget.

**Video facts**: What a video's service says of a video a post's body embeds, its title, thumbnail, day, duration and description, from which the page's structured data marks the video up: asked once by the build that takes up a save, kept in the ledger for that source file, and written into the content file as `videoFacts`. _Avoid_: video metadata, oEmbed data.

**Formula**: Mathematics in a body, written as LaTeX and shown as MathML: an *inline formula*, `$…$` in the text, or a *block formula*, on lines of its own between lines of `$$`, the body elements `inline-math` and `block-math`. _Avoid_: equation (for a formula that states no equality), math block, LaTeX block.

**Directive**: A component written in a content file, a leaf (`::name{…}`) or a container (`:::name{…}` around blocks), registered with its attributes and body rule; data, never code. _Avoid_: shortcode, MDX component.

**Component**: A body element written as a directive and drawn by an Astro component: one of Konzilo's, which every site has, such as the hero and the section, or a site component. A site may draw one of Konzilo's by a component of its own; what it may hold stays Konzilo's.

**Site component**: A component a site declares in its site description, by a name that begins with `site-`, beside Konzilo's components, with its label, form, body and attributes, and checked for what it holds by the module of the site's own its description names, whose reasons it may give by name, each with texts by language that the component declares. _Avoid_: custom block, widget.

**Callout**: A component that puts what a reader must not miss in a box of its own, with a status, information, success, a warning or an error, told by its colour, an icon and a word; in Swedish *meddelanderuta*. _Avoid_: alert (which a screen reader is told of at once), notice, admonition.

**Sidenote**: A component of a few lines on what stands right before it, beside the text where the page has room there and else in it, as a fact box does; in Swedish *marginalnot*. It is not a footnote, which a mark in the text leads to and which stands last. _Avoid_: aside (for this), margin note.

**Plain rendering**: The HTML the core gives a directive where the site gives it no component. _Avoid_: fallback.

**Post list**: A list of posts placed in a body, chosen by a query, evaluated at every build and shown by one of the site's presentations. _Avoid_: archive, feed.

**Presentation**: One way a site's design can show a post list, which the site declares with its few options. _Avoid_: template, view.

**Pager**: The integration's links between a post list's pages. _Avoid_: pagination.

**Recommended reading**: The posts the core ranks as related to an article and its template shows under it, three at most: chosen by what the article is about, without the promise that each is about the same. _Avoid_: read more, related posts (for the list under an article).

**Freshness**: What the score of a post related to another is multiplied by for its age, 2^(-age / half-life), so that newer posts rank higher in the recommended reading and in a post list ordered as related: a half at one half-life old, a quarter at two. A post without a date has no age. _Avoid_: recency, decay.

**Half-life**: The days in which a post's freshness halves, 90 by default, set by an Admin in the settings group *Related posts*, where freshness can be switched off too.

## Media

**Original**: The file an editor uploads, kept private in Git LFS: the WebP the editor's browser made of the image chosen, upright, in sRGB, no larger than the site's settings allow and without metadata, or an SVG or a document as it was chosen. _Avoid_: upload, source image.

**Lossless compression**: The choice, made in the image library before an image is uploaded and ticked for a PNG, that keeps every pixel: the original is a lossless WebP, and its master and every version made of it are lossless too. Without it, an image is compressed as hard as can be done without it showing. _Avoid_: lossless mode, PNG quality.

**Master**: The public version of an original that the intake writes at the site's set size and format, without metadata; of an SVG, the SVG itself, checked and optimised. One original gives one master, named by the original, whichever posts and settings show it. _Avoid_: derivative, rendition.

**Image version**: One of the fixed widths a build makes of a master, as WebP, never wider than the master, which a page lists in an image's `srcset` for the browser to choose from by the image's `sizes`. _Avoid_: rendition, derivative, thumbnail.

**Image context**: Where a site draws an image, a body, a gallery, the lightbox, a hero or a card, each with the widths of its versions, its `sizes` and its aspect ratio, from the site's design, or given by the site in its place. _Avoid_: slot, placement.

**Focal point**: What every crop of an image keeps, as two fractions of its width and its height, set in the image library and copied into a post with the image, where the post may move its own copy; an image drawn in a context of another aspect ratio is cropped around it, and around its middle without one. _Avoid_: focus area, hotspot, crop point.

**Featured image**: The image a post is shown with, beside its body, with alt text that belongs to the post. _Avoid_: hero image, cover (a document's).

**Image in body text**: An image placed between the blocks of a body and shown as its image versions, the browser choosing among them by the widths the design draws it at, with alt text and an optional caption that belong to that use. _Avoid_: inline image, figure.

**Image library**: The collection of images an editor chooses from in a body, each with alt text, an optional caption, a display width and a focal point that are copied into the post at the choice. _Avoid_: media library, image bank.

**Display width**: The widest an image standing alone in a body is drawn, in pixels, set in the image library and copied into the post with the image, for a figure saved at twice or three times the size it is meant to be read at, which a file named `@2x` or `@3x` fills in at upload; without one, the image fills the column. It is no density: the image keeps its full pixels for a dense screen. Not the site description's `images.displayWidth`, the width the site usually shows images at. _Avoid_: pixel density, retina, intrinsic size.

**Gallery**: Two or more images in body text shown together, with an optional caption of its own. _Avoid_: slideshow, carousel.

**Lightbox**: An image of a body shown over the page, as large as it can be, in the dialog a page shows things over itself in; a gallery steps through its images there. _Avoid_: popup, for this use.

**Document**: A file, a PDF, a JPEG, a PNG or a WebP, that an editor publishes for visitors to open or download, never drawn on a page, at an address that stays when its file is corrected, public while something published names it. _Avoid_: file, attachment, download, media.

**Document library**: The collection of documents an editor adds and chooses from, each with its title and cover. _Avoid_: file archive, media library.

**Cover**: The picture of a PDF document, made from its first page, which an editor may replace; an image document has none. _Avoid_: thumbnail, preview (Konzilo's word for something else).

**Facts file**: What a published document's facts are kept in beside it: its title, type, size, pages, cover and its file's hash, so that a page can say them without reading the file. _Avoid_: metadata, sidecar.

## Languages

**Site language**: The one language a site is written in, declared in its site description. _Avoid_: locale.

**Language**: One of the languages a site publishes in, declared by its locale, such as `sv_SE`, and written on its pages as its tag, `sv-SE`. _Avoid_: lang.

**Main language**: The first of a site's languages, which `/` leads to and `x-default` names. _Avoid_: default language.

**Language prefix**: The first segment of every public address on a site with several languages, such as `/sv/`. _Avoid_: language slug.

**Translation**: A post that holds another post's content in another language; together they form a translation set, which the published files name by a translation key, and which goes out as a publishing set unless an Editor uncouples it. _Avoid_: version, copy.

**Translated setting**: A site setting with a value in each of a site's languages.

**Translated field**: A field of a site's own written per language, by `"translated": true` or, left out, by being a text; every other field of the site's own holds the same value in every language, written in the main language's form and read from its file. _Avoid_: localized field, synced field.

**Language switcher**: The links on a page to its translations, and to nothing else. _Avoid_: flags.

**Interface language**: The language the editor's interface takes, chosen apart from the site's: the editor's own choice, else the site's default, else the site language where the core has a catalogue for it, else British English. What visitors read follows the content's language instead. _Avoid_: UI language, admin language.

**Catalogue**: The core's texts in one language, each by a stable name; British English is the source and each other catalogue a translation of it. _Avoid_: dictionary, language file.

## Addresses and hosts

**Admin host**: The hostname where editors sign in and Sveltia lives; it never shows editor-written HTML. _Avoid_: backend.

**Public host**: The hostname visitors reach; it serves a site's current release, and passes the reserved paths to the site's services. _Avoid_: frontend.

**Public address**: Where visitors reach a post or a term's page: a path from the site's root. _Avoid_: permalink, URL.

**Token**: A step of a type's address in braces that each post's values fill: `{slug}` or `{path}`, `{year}`, `{month}` and `{day}` from its date, and a field's name, such as `{category}`, for the one term the field takes. A *step* is the text between two slashes of an address. _Avoid_: placeholder, variable.

**Term page**: A page the site builds for each term of a taxonomy that declares an address; on a site in several languages, one under each language's prefix where a published post in that language holds the term or one below it. _Avoid_: archive.

**Live address**: The public address at which the current release shows a post, which the ledger records. It becomes an old address when the post goes live at another. _Avoid_: last URL.

**Old address**: An address a post had while it was live, which leads on to its current address with a permanent redirect. An Admin may remove one on the Redirects page, and it comes back only if the post is live there again and leaves. _Avoid_: alias, old slug.

**Other address**: An address an editor gives a post beside its own, where the site leads on to the post or shows it. _Avoid_: alias, vanity URL.

**Canonical address**: The address search engines are told a post is at: the one an editor gives it, such as its original's where its text was published elsewhere first, else its public address on the public host. _Avoid_: canonical URL, original URL.

**Redirect rule**: What the public site answers at an address no post has as its own; an Admin sees every one and keeps the site's own on the *Redirects* page, in Swedish *Omdirigeringar*. _Avoid_: alias.

**Pattern**: A redirect rule whose source is a regular expression, beginning with `^`, answering last of all holders. _Avoid_: wildcard.

**Reserved address**: An address the core keeps for the site's own files, which no rule or other address may take. _Avoid_: system URL.

**Reserved path**: A path below `/_konzilo/`, which no page may take, through which visitors' browsers reach a site's services. _Avoid_: API.

**Admin path**: The path on the public host, `/admin` unless the site description's `adminPath` names another or switches it off, which leads to the admin host with a temporary redirect, at the site's root and under each language's prefix; no post, term page, other address or rule may take it. _Avoid_: login URL, backdoor.

**Start page**: The page at a site's root, or at each language's prefix: the page an Admin chooses in the site settings, which an editor writes as any page, or else the site's own design's. _Avoid_: home page, front page.

**404 page**: The page an Admin chooses in the site settings, which the site shows with `404` or `410` wherever nothing else answers, with no address of its own. _Avoid_: error page.

**Log of addresses not found**: The counts of the addresses visitors asked for in vain: each address, how often, and when last, kept 30 days, which an Admin reads on the *Addresses not found* page, in Swedish *Adresser som inte hittades*, and makes a rule from. _Avoid_: access log.

**Fold**: Turning the lines the web server wrote to the log of addresses not found, or to the log of searches without results, since the last time into its counts, every five minutes. _Avoid_: rotation, aggregation.

**Log of searches without results**: The counts of the words visitors searched the site for without finding anything: each search's words, in the language of the search page on a site in several, how often, and when last, kept 30 days after they were last searched, which Admins and Editors read on the *Searches without results* page, in Swedish *Sökningar utan träff*. _Avoid_: search log, zero-result log.

**Log of policy violations**: The counts of what the public site's policy blocked, by page, directive and what was blocked, each kept 30 days after it was last seen, which an Admin reads on *Policy violations*. _Avoid_: CSP log.

## Visitor functions

**Service**: In the consent rules, a third party a site's pages may let the visitor's browser reach. _Avoid_: vendor, cookie.

**Node service**: The small program per site, in two roles, that takes visitors' requests and serves editors' screens, with SQLite. _Avoid_: backend, API.

**Kind**: One kind of request the Node service takes, registered in code with its path, methods, types, size limit, check and storage. _Avoid_: route, handler.

**Metadata template**: Text with variables, edited by an Admin, that decides a page's title tag, description or sharing tags. _Avoid_: SEO template.

**Publisher**: The organisation or person behind a site, entered once, its place, trade register and supervisory authority in each language on a site in several, and its country chosen from a list, held as its two-letter code. _Avoid_: owner.

**Search and sharing fields**: The values with which an editor departs, for one post, from its type's templates. _Avoid_: SEO box.

**Summary**: What a post says of itself in a sentence: its excerpt, else its teaser's text, else its standfirst, else the start of its body text. _Avoid_: teaser.

**Breadcrumbs**: The levels a page sits at: the start page, each published page whose address begins the page's address, and the page itself. _Avoid_: trail.

**Feed**: The RSS of a post type or of one term, at the address the site description declares; another site's feed the site reads is an incoming feed. _Avoid_: newsfeed.

**Markdown alternate**: The Markdown version of a built page, at its address with `.md`. _Avoid_: .md copy.

**llms.txt**: The site's index of its pages for AI agents; `llms-full.txt` holds the chosen pages' alternates in one file. _Avoid_: AI sitemap.

**Content signals**: The site's declaration in `robots.txt` of how AI may use its content. _Avoid_: bot blocklist.

**Search index**: A site's collection in Typesense, made anew from its content files by every build. _Avoid_: search database.

**Search key**: The key a site's index is searched with, which may search that index alone. _Avoid_: API key.

**Search page**: The page of a site's design where visitors search. _Avoid_: results page.

**Form**: A set of fields visitors fill in and send, made by a developer as a component, simple or advanced, and chosen by an editor. _Avoid_: contact form, form builder.

**Recipients list**: The email addresses a form's submissions are mailed to, which an Admin keeps in the service for each form, on the *Mail* page, and no file holds. _Avoid_: mailing list.

**Mail adapter**: How the Node service sends the forms' mail, which an Admin chooses on the *Mail* page: none, which is how a site starts, or SMTP, through a mail server the Admin names; a local copy with a local mailbox starts with SMTP to it. _Avoid_: mailer, mail provider.

**Local mailbox**: The SMTP server a local copy runs, Mailpit: it keeps every mail the site sends, the forms' and Forgejo's, sends none on, and shows them on a page of its own on the local machine, at the port `KONZILO_PORT_MAIL` names. A server never runs one. _Avoid_: mail catcher (alone), fake SMTP, mail log.

**Submission**: One sent form, kept in the service for its form's retention. _Avoid_: entry, lead.

**Retention**: The days a form's submissions are kept, which an Admin sets for each form beside its recipients on the *Mail* page, 30 until then, after which the service forgets them; spam is kept 7 days, or its form's retention where that is shorter. _Avoid_: expiry, TTL.

**Erasure**: Removing a person's submissions at their request, which an Admin does on the *Personal data* page after finding them by what the person wrote, leaving nothing of them in the service's data; privacy law's word for it. _Avoid_: deletion (of a person's data), purge (an entry's or a passage's).

**Timing token**: A signed token a form's page asks for once the form comes into use; a submission too soon after it is held as spam. _Avoid_: CSRF token.

**Trap field**: A field hidden from people; a submission that fills it is answered as sent and held as spam. _Avoid_: honeypot.

**Service registry**: `consent.json`, the one list of a site's services, written at every build. _Avoid_: cookie list.

**Consent category**: One of necessary, functional, statistics and marketing. _Avoid_: purpose.

**Consent texts**: What the banner, the settings, the footer controls and the placeholders say. _Avoid_: cookie texts.

**Consent signal**: The page's word on what the visitor allows, per category and per service. _Avoid_: consent mode.

**Consent script**: The script per language a site serves at `/_konzilo/consent/<language>.js`, which shows its consent on pages it does not build. _Avoid_: embed code, banner script.

**Consent choice**: What a visitor allowed, kept in the browser for 12 months, for the site's own origin or for every site below a domain the site description names; a refusal is a choice too. _Avoid_: consent cookie.

**Placeholder**: An embed's panel while the visitor has not allowed its service. _Avoid_: content blocker.

**Consent record**: The site's proof of one choice, kept 13 months without an IP address or user agent, with what its consent revision showed the visitor; an Admin finds a visitor's by their consent ID on the *Consent records* page, in Swedish *Samtycken*. _Avoid_: cookie log.

**Consent revision**: The version of what a visitor consents to; a new one asks every visitor again. _Avoid_: version.

**Departure**: A default of the consent rules a site sets aside on purpose, from a closed list, with its reason. _Avoid_: exception.

**Server-log principle**: What the statistics count before consent: only what a web server's log would hold of each request, with nothing stored in the visitor's browser and no property of the device read; the script reads only the page's address, the page it came from and the clock. _Avoid_: cookieless tracking, anonymous statistics.

**Objection**: A visitor's word that the statistics are not to count their visits, which a site that counts without storage offers, kept beside the consent choice for 12 months; it is no consent, and allowing statistics ends it. _Avoid_: opt-out.

**Tag manager**: A service that loads tags set up outside Konzilo, named with its container. _Avoid_: tracking code.

**Tracker**: Matomo's own script, which counts page views for the site's ID in Matomo, with no container. _Avoid_: tracking code, pixel.

**Legal pages**: The privacy policy, the cookie policy and the accessibility statement: ordinary pages an Admin chooses. _Avoid_: imprint.

**Cookie declaration**: The list of a site's services by category, which the site renders after the cookie policy's body. _Avoid_: cookie table.

**Suggested privacy texts**: Konzilo's texts about its own processing, on a page, a section per feature the site uses, made from the facts the site runs on. _Avoid_: privacy template.

## Running it

**Compose**: The Docker Compose project that runs one site, on a laptop or a server. _Avoid_: stack.

**Hosting layer**: What runs many customers, one Compose project each, in a private repository. _Avoid_: platform.

**Arrangement**: How and where a site's programs are started: Compose, the one the core ships, documents and tests, or another that a hosting layer or a site makes of the same programs, on other machines or several in one container. _Avoid_: deployment, setup.

**Peer address**: Where one of a site's programs reaches another, or Forgejo, Typesense or a local copy's mailbox, inside the site's network: an origin, such as `http://forgejo:3000` in Compose, or, for the mailbox, which takes mail by SMTP, a host and a port, such as `mailbox:1025`; never where a browser reaches a host. _Avoid_: internal URL, service name.

**Fixed folder**: A folder the core's code names by its path, which no setting moves, such as `/control` or `/public`: one folder for every program that takes it, which another arrangement provides as Compose mounts it, writable to the programs that write it and read-only to those that only read it (`compose/README.md`, *The fixed folders*). _Avoid_: mount point, volume (Compose's own).

**Fixed port**: A port one of the core's programs listens on, which no setting moves, beside the ports of the web server's hosts: an arrangement that runs several programs in one container, on one loopback, keeps each free for the program that listens on it (`compose/README.md`, *The fixed ports*). _Avoid_: internal port, default port.

**Test zone**: The DNS zone, on a domain of its own, where agents create and remove throwaway test sites. _Avoid_: sandbox.

**Own server**: A site that its owner runs on a server of their own, by Compose and the same files as a local copy, with a settings file of the server's own, `server.env`, beside the site repository's `.env` and outside Git. _Avoid_: self-hosting, production server.

**Server overlay**: The core's Compose file for a server, `compose/server.yaml`, among the release's Compose files, which Konzilo's command runs each Compose command on a site with, after the release's `compose.yaml`, where the site's folder holds `server.env`: the web server on 80 and 443 with each host by its name and a certificate of its own, every program's origins over `https://`, and the server's settings checked before anything starts. _Avoid_: production compose, override file.

**Person overlay**: The core's Compose file for a local copy on Linux of a person of another user ID than the containers' user's, 1000, or whose Docker runs rootless, `compose/person.yaml`, among the release's Compose files, which Konzilo's command runs each Compose command on the site with, after every other file: a container that runs as the person copies the site's folder and the local passwords into two volumes at each `konzilo up`, and the services read them there. Never used on a server or on macOS. _Avoid_: Linux overlay, user overlay.

**First Admin**: The person a server's settings name, whom the first start that finds no Admin invites by mail, as the *Users* page invites a colleague, so that nobody else can become a new server's Admin. _Avoid_: superuser, initial account, root user.

**Install line**: The line that prepares a fresh Ubuntu server and installs a site on it, run as root, which each core release carries, signed, and whose SHA-256 the Compose guide at the release's tag gives, `konzilo-install.sh`: Docker with user namespaces, a firewall, the system's unattended updates, the account `konzilo` that owns the site, Konzilo's command, the site repository cloned or, where none is named, a site of the server's own made on the built-in templates, `server.env` written from its answers or its options, the release taken, the secrets, the first start, and the update timer. _Avoid_: installer, bootstrap script, setup script.

**Computer's script**: Konzilo's script for a developer's computer, `konzilo-computer.sh`, run as the person, never as root, on macOS or Linux, which each core release carries, signed, and whose SHA-256 the Compose guide at the release's tag gives: it checks Docker, running, with Compose v2, Node, npm and Git, says how to install what is missing and installs none of them, and installs the launcher for the person, without sudo, in a folder of theirs on their PATH. Unlike the install line, it prepares nothing of the machine. _Avoid_: installer, setup script, install line (the server's).

**Launcher**: Konzilo's command, `konzilo`, one on a computer and on a server: in a site's folder it runs the newest core release of the site's major, taken from the release address into the release store, each file checked against its signature first, by that release's own command, and the release in use where the address does not answer; outside a site's folder, the newest release, or the newest of the major `konzilo new-site --major` asks for; on a server, the release the site runs, until `konzilo update` takes another, or an import or a restore that needs another hands itself to it. _Avoid_: wrapper, shim.

**Developer's commands**: The commands of the launcher a developer runs on a site, in its folder, or for `konzilo new-site` where its folder goes: `new-site` and `eject`, which write its files; `up`, `down`, `code` and `compose`, which run Compose on its local copy; and `dev`, `build` and `run`, which run in Konzilo's image with the site's folder mounted. _Avoid_: dev tools, developer CLI.

**Major**: The core releases a site's files are made for, which its `package.json` names as `engines.konzilo`, as an extension names the VS Code it is made for: `"1"`, and below 1.0.0 the minor, `"0.43"`. The launcher and a server take every release of it, never a pre-release and never one older than the release in use. _Avoid_: series, channel, pin.

**Release address**: Where the launcher, `konzilo update` and the update timer ask which core releases there are: a setting, `KONZILO_RELEASE_ADDRESS`, by default GitHub's list of Konzilo's releases, read with no token and no account, which a mirror may answer in the same form. Its releases are core releases of Konzilo, never a site's **Release**, its built pages. _Avoid_: update server, feed.

**Site hold**: What one command that changes a server's site has on it while it runs, `konzilo start`, `update`, `import`, `restore` or `eject`, the install line, or the update timer once it has something to take, to tell or to remove, so that another met meanwhile refuses and changes nothing. The kernel keeps it, on the file `site-hold` beside the site's folder, and lets it go when the command, and each Docker command it began, has ended, however it ended. _Avoid_: lock (an Editor's **Lock** on a form, or a locked **Archive**), mutex.

**Unfinished mark**: A file beside a server's site's folder that says that a command has begun to change the site and has not finished: `update-unfinished`, of an update, with what finishing it or bringing the version before back needs, and `restore-unfinished`, of a restore or an import, with the command that brings the site back over what it left. The next command meets it, and it goes once the command has finished, or the site is brought back. _Avoid_: lock file, flag, state file.

**Release store**: The folder outside every site's folder where the launcher keeps the core releases it has taken, each checked against its signatures, with the release each site's folder runs and the one before it: `~/.local/share/konzilo` under the person's home on a computer, and under the account's on a server. Its releases are core releases of Konzilo, never a site's **Release**, its built pages. _Avoid_: cache, vendor.

**Release in use**: Of a site's folder, as the launcher, the release store and `konzilo update` say it, the core release of Konzilo it runs, which the release store records for it with the one it ran before: the launcher never takes an older one for that folder, runs it where the release address does not answer, and on a server runs it alone until `konzilo update` takes another, or `konzilo import` or `konzilo restore` hands itself to one, which it then is: where the files an archive brings name another major, a later release made what is brought back, or the one in use did not come up on the site. Of a site, as an archive, a backup and a build say it, its **Release** that visitors get, the one its `current` link points to; each is said with what it is of, `Konzilo X.Y.Z` or the site's pages. _Avoid_: current version, active release.

**Server test**: The test, `npm run server`, that makes a throwaway server and fresh names in the test zone, starts a site there as an own server is started, proves what no local copy can, holds it to its budgets, runs the live run against it, takes it off the server for the exit test, and removes the server and its names. _Avoid_: end-to-end test, smoke test, live test.

**Live copy**: A site on a server, over HTTPS with its own certificates, that the acceptance suite runs against in place of a site of its own in Compose, named by the file `KONZILO_LIVE_COPY` gives; the server test makes one on a throwaway server and removes it (ADR 0014). _Avoid_: staging site, test copy, **Local** (a site on a computer).

**Live run**: The part of the acceptance suite run against a live copy, in the server test at each release and, by `npm run server -- --focus live`, on a change to what a site on a server stands on; what needs the machine the site runs on is left out, saying why (ADR 0014). _Avoid_: live test, smoke test, end-to-end test.

**Exit test**: The test that a site can leave the server it runs on, in the server test at each release and, by `npm run server -- --focus exit`, on a change to the archive's code or to what a site on a server stands on: the site is exported scrubbed there, and imported on another machine by somebody with no login of any kind, who lets its Admin in, saves and publishes (ADR 0014). _Avoid_: export test, migration test, restore test (a restore is from a backup).

**Drawn test**: A test that has browsers draw a page of its own, in Konzilo's components and stylesheets, and reads what they made of it, with no site and no container: the files of `tests/design/`, which run together as one file of the acceptance suite, `acceptance/drawn.test.js`, and each alone by `node --test` (ADR 0014). _Avoid_: visual test, component test, snapshot test (none compares with a kept picture).

**Installed browsers**: Google Chrome, Firefox and Safari as people have them on a Mac, in each of which `npm run browsers` signs in, saves and publishes at a release (ADR 0014); not the engines the acceptance suite runs in, which are Playwright's own builds of Chromium, Firefox and WebKit. One that is not installed, or that a person has not yet allowed to be driven, waits, and has not passed; so does Safari while the person's own runs, or without their leave for that run. _Avoid_: real browsers, system browsers.

**Candidate**: The release of the checkout that the server test makes once an invocation, as a release makes it, and all its files prove, its package as `npm pack` made it, which a release publishes once the server test certifies it (ADR 0107). _Avoid_: build, artefact, release candidate (for the stand-ins the server test makes after it, a patch, a newer major and that major's patch, each a plain version, which no release publishes).

**Raise**: The proof that a release keeps what a site holds: a site made and filled by the release before, taken to the candidate by the path that release knows, on a computer by `npm run raise` and on servers in the server test, and then held to what it held: its people, its source, its posts, its visitors' records, its backup and its own files (ADR 0014). _Avoid_: upgrade test, migration test, **Update** (what a site's owner does).

**Focused check**: A run of one scenario of the server test, `npm run server -- --focus <scenario>`, on fresh servers, with the setup it needs and nothing after it, which says so and certifies no release (ADR 0107). _Avoid_: quick server test, partial run, smoke test.

**Budget**: A limit that a measure of the core's images or of a site on a server keeps within, and whose breach fails the run: each image's size, which the gate measures, and a site's start, idle memory, save to the public page and first byte of a page, which the server test measures on one server type, each set by measuring, held in `compose/budgets.json` and said in ADR 0005. _Avoid_: threshold, target, SLO.

**Turn**: The one run at a time on a machine that may start Compose, a browser or an image build of the core, whichever clone or session it comes from: the gate, the acceptance suite or a file of it, a release's image builds and the server test's each take it first, wait while another run holds it, and give it back as they end, and a run one of them starts rides on its turn (ADR 0014). _Avoid_: slot, lock, mutex.

**Progress log**: The file outside any clone that a job of an unattended run, an implementer's, a merger's or the orchestrator's, adds a line to at each step that matters, its moment and what, such as *red test written* or *holding the turn*, by which the watch tells a long job from a stalled one and the run's closing comment times its phases (`docs/agents/waves.md`, *Progress and silence*). _Avoid_: heartbeat (a gate report's), status file.

**Lost observer**: What the watch, `scripts/watch.js`, calls an agent of a run that ended its turn before its report, or with a command of its own left in the background, so that nobody sees its job end: it is resumed by a message to it, or that command is stopped, and no second job is started (`docs/agents/waves.md`, *Progress and silence*). _Avoid_: dead agent, orphan.

**Gate report**: The folder a run of the gate, or of acceptance files run on their own, leaves outside any clone, in `~/.konzilo/gate-reports/` unless `KONZILO_GATE_REPORTS` names another: the machine's baseline and samples, the run's phases and files, a heartbeat, a summary and its failure reports, at most 5 MB a run, the last 30 runs kept (ADR 0101). _Avoid_: log, artefacts, diagnostics.

**Failure report**: What a failed test, a failed start or a stopped run leaves of the site it ran on, taken before the site is removed, in the gate report: each container's state, exit, restarts, health and the tail of its log, Docker's events, what the browsers met, the machine's memory and a verdict, *test failed*, *infrastructure lost*, *start failed* or *interrupted*, with no secret in it (ADR 0101). _Avoid_: dump, trace, crash report.

**Gate record**: The record a machine keeps of its gates, outside any clone, in `~/.konzilo/gate-record.jsonl` unless `KONZILO_GATE_RECORD` names another: what each gate read, ran, kept and found, file by file, with each phase's and file's time, what was found of each red, and each file's runs alone, which the next gate reads to tell which passes it may keep (ADR 0102). _Avoid_: cache, history, database.

**Kept pass**: An acceptance file's pass from an earlier gate that a gate keeps in place of running the file, while nothing it runs on has changed, comments, layout and prose aside: its own text, its reach, or the rest of the tree where its reach was not recorded, the versions a site resolves, the images' packages, and their digests where its reach was not recorded, Node, Docker, the browsers and the system, with no limit of time (ADR 0102). _Avoid_: cached result, skipped test, reused run.

**Open red**: An acceptance file's red that the gate record holds until whoever looked into it closes it, with why: its file runs at every gate and keeps no pass, and a second red of it while open is its red come again, which holds every gate red until it is explained, fixed and closed (ADR 0102). _Avoid_: flake, known failure, quarantine.

**Reach**: What an acceptance file's run reached of the core's tree, measured as it ran by every Node of the run, on this machine and in its sites' containers: each module loaded, file read, opened, looked at or looked for, folder listed, and program started, with the editor's sources where its browser met a site; kept beside the gate record, and compared at the next gate with what changed since the file passed, so that only the files a change reaches run again (ADR 0103). _Avoid_: coverage, dependencies, impact.

**Short check**: A run of chosen acceptance files by an author at work, `npm run gate -- --short`, `npm run acceptance` outside the gate, or fewer than ten runs alone, which says so, earns no gate's green and keeps no pass (ADR 0102). _Avoid_: quick gate, partial gate, smoke test.

**Hosted trial**: A run of a commit's acceptance files on GitHub's standard runners by the workflow `Hosted trial`, only where asked: a plan of at most five groups of whole files, each group on a runner of its own as the gate runs its files, and a check on the Mac that holds each group's result to the plan and to the run GitHub says it was; it counts toward no gate or merge (ADR 0109). _Avoid_: remote gate, CI acceptance, cloud run.

**Browser trail**: What an editor's session in the acceptance suite keeps, in order, of what its browser met in every frame: where each went, the size of the viewport and of each frame, each view transition across documents, and each error, console error and promise rejection, sanitised, its last hundred entries; each error's note carries the part of it before (ADR 0101). _Avoid_: timeline, which is the site's moments.

**Time budget**: The time an acceptance file's run in the gate keeps within, its whole seconds in `acceptance/budgets.json`, set from the file's slowest recorded run with room for what varies: a file without one stops the gate, and a file over it runs once more, alone, after the others, and fails the gate only over it again (ADR 0106). _Avoid_: timeout, test limit, quota.

**Core image**: One of the container images a core release builds, one per role where the roles need different things: the web server's, the builder's, the service's, which `editors` and `visitors` run, Typesense's and the backup's; pushed to `ghcr.io/konzilo`, signed by the core's maintainers' key, listed and scanned, and named by its digest. Forgejo's and the mailbox's are their makers' images. _Avoid_: base image, container (the running one).

**Release's Compose files**: The core's `compose.yaml`, server overlay and person overlay as a core release carries them, `konzilo-compose-X.Y.Z.tgz` beside the package, each core image named by its digest, with the files of the core they name; the release store keeps them as the release's `core/`, and each Compose command on a site is run with them, so that a site runs with no checkout of the core and holds no Compose file. _Avoid_: deploy files.

**Accepted vulnerability**: A known vulnerability rated critical or high, with a fix, that a core release's scan lets through because the fix waits on a program's makers, named with its image, package and version, why and the day after which it stops a release again, in `compose/accepted-vulnerabilities.json`. _Avoid_: ignored vulnerability, exception.

**Pin**: One exact version of what the core is built from or runs, such as Node's or Forgejo's, with its digest where it has one, held in the core's `versions.env` alone. A site holds no pin: it names its major. _Avoid_: dependency.

**Update**: A site's move to a later core release of the major its files name. On a developer's computer the launcher takes the newest release at a command; on an own server the update timer takes it by itself, and `konzilo update` at a person's word, with the commit the site repository's branch has moved to where the site follows one, each after a trial build and a backup, and brings the files and the release before back together where the new ones do not come up. A newer major waits for the site's files to name it, as `engines.konzilo`, which its developer changes, or, for a site on the built-in templates with no repository, its owner by `konzilo update --major`; an older one is never taken. _Avoid_: upgrade, deploy.

**Security fix**: A patch or a minor that fixes a vulnerability, which reaches a site as every later release of its major does: no rule of its own tells it apart. _Avoid_: hotfix.

**Claim**: An update's word on the site's builds, from before it waits for whatever holds them until its new version has made its first build, or the version before is back: while it stands, no purge begins, and no backup or export but the update's own, so that the new version is up in time (ADR 0013). It is a lock that goes with the update's command, however that ends. _Avoid_: turn (the machine's), hold (what a purge, a collection or an update that moves data does while it works).

**Update timer**: The timer on a server, which the install line sets up, that asks the release address every five minutes for the newest core release of the major the site's files name, takes a patch at once and a minor in a night window, each through a trial build, never a new major, and mails the site's Admins what it did; its mode, which `konzilo auto-update` sets, is *take*, *tell* or *off*. _Avoid_: update bot, auto-updater, cron job.
