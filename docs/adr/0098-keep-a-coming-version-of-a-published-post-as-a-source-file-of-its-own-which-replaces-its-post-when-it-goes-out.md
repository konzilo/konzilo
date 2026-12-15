# ADR 0098: Keep a coming version of a published post as a source file of its own, which replaces its post when it goes out

**Date:** 2026-12-15 · **Status:** Accepted. Settled by Thomas on 2026-12-15: a coming version is a thing of its own beside the published post, with a form of its own, begun by *New coming version* in the post's form from the post as its form holds it, from another of the post's coming versions, or from nothing; the published post's form always holds what is out, and a save there goes out at once; a coming version's status means what a post's does, a draft come back to in rounds, a scheduled one replacing the post at its moment or by its triggers, a published one at the next build; a post may have several, which replace one another in the order of their moments; a published post's status offers no draft and no scheduled, and taking a post off the site is an act of its own, *Unpublish*, which asks first; nothing is told in a coming version when the published post is changed, nothing is merged and nothing is stopped; the words, *coming version*, *Coming versions*, *New coming version* and *Unpublish*, in Swedish *kommande version*, *Kommande versioner*, *Ny kommande version* and *Avpublicera*; the post's date stays by default when a coming version goes out, its last change is the moment the version went out, and a choice in the coming version, off at first, dates the post by that moment, by a moment or by a trigger alike; in everything else a coming version is as an unpublished post, with six departures, and alike for every type.

Choices of the build that Thomas read on 2026-12-15 and let stand, each of which he may veto:

1. **Two coming versions of one post at one moment** are stopped at Save, naming the other.
2. **A new coming version is saved at its first Save,** as a new post is, and the post's own form is left as it was last saved.
3. ***Unpublish* makes the post a draft.** Its question says that the page leaves the site, what its address then answers, and how many coming versions will wait.
4. **A post that went out at its moment is shown as published.**
5. **The stop at Save of a published post with a problem** names *New coming version* as the way to put the work away, in the place of the status *Draft*.
6. **A post's history shows a version's going out as one revision,** naming who saved the version last. The version's own rounds are not shown there.
7. **What is saved in the post's own form between a version's going out and the form's showing it** is replaced by the version, as a change saved before its moment is, and stays in the history.
8. **A version's going out is no publishing for a trigger of another post.**
9. **A document a scheduled coming version names cannot be deleted from the library;** one only a draft names can.
10. **A legal page's coming version is saved and published by an Admin alone.**

Technical choices of the intake's part, which no convention settles; Thomas may veto:

- **The folder** of a type's coming versions is its collection's name with `-coming` after it, `articles-coming` beside `articles`, and no type's or taxonomy's collection may be given a name that ends so.
- **The keys** a coming version's source file holds beside its type's are `versionOf`, the ID of its post; `moment`, the moment a scheduled one goes out; and `dateByMoment`, which dates the post by the moment the version goes out. No field of a site's own takes one of these names.
- **A moment is read of a scheduled coming version alone.** A published one goes out at the next build whatever `moment` holds, and a `date` that lies ahead keeps no coming version waiting.
- **A draft coming version of a post that is not published is off,** as any draft is. One that is scheduled or published waits for its post.
- **A post is published, for its coming versions,** while its own file is on the site's way: published, or scheduled with its moment or its triggers come, and held back by no publishing set. One whose own file is refused before its content is read, for who changed it, for a status that is none or for a file that cannot be read, is not, and its coming versions wait.
- **Of two coming versions of one post that went out at one moment,** the one whose file's path sorts last is the post.
- **A scheduled coming version whose moment had passed when the site first read it** goes out at once, as from that moment, and says so in a warning under its own path, as a scheduled post does ([ADR 0069](0069-publish-at-once-a-scheduled-post-whose-moment-has-passed-and-say-so.md)).
- **A coming version of a legal page pushed by anyone but an Admin is refused whatever its status,** a draft too, and so is one that names a post made from a feed or from a data source.
- **A coming version in the folder of another type than its post's has no post,** as one whose post's file is gone has none.
- **The translation set a post is of stays the post's** when a coming version replaces it, whatever the version's file says of it, and what marks a post as a feed's or a data source's is read in no coming version.
- **A field held the same in every language** is read, in a coming version, from the version's own file in the main language, as a post's is from the post's ([ADR 0042](0042-publish-a-site-in-several-languages-with-a-prefix-per-language.md)).
- **A video in a coming version's body** is marked up in the structured data from the build after the version's content has become the post's own file's, since the videos' services are asked of a post's own file ([ADR 0090](0090-mark-up-author-pages-embedded-videos-and-questions-and-answers-in-the-structured-data.md)).
- **A migration step that asks for a type's posts is given its coming versions too,** each as a post of the type ([ADR 0091](0091-bring-a-sites-content-forward-by-numbered-migration-steps-when-its-code-changes-its-shape.md)).

Checked against its craft's convention:

- **The words of the refusals and warnings** a coming version gives, in both catalogues, follow those a post gives for the same fault: the fault first, in lower case, then what to do about it after a semicolon, in British English and in Swedish ([ADR 0066](0066-translate-the-editors-texts-through-catalogues-in-an-interface-language-of-its-own.md)).
- **The key `moment` is named in a refusal by a label,** *Moment*, in Swedish *Tidpunkt*, the word the catalogues have for a trigger of that kind, *A moment*, *En tidpunkt*.

## Context

A post has one saved state. A save of a published post goes out at the next build, and a published post set to a draft, or to scheduled with its moment ahead, loses its content file, so that its address answers with the 404 page ([ADR 0031](0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md)). Work on a published post could therefore not be put away until it was right, a change could not be scheduled for a moment, and a published page with a refusal could be neither saved nor made a draft ([ADR 0097](0097-count-a-pages-refusals-beside-save-from-one-list-of-the-open-forms-refusals-and-stop-save-only-for-a-published-or-scheduled-post.md)). A scheduled post holds its moment in `date`, which is also the post's date.

## Decision

- **A coming version** is the next state of a post that is published: a whole post, saved beside the published one, with a form of its own. Until one goes out, visitors go on reading the post as it was published. Once one has gone out it is the post, and no thing of its own.
- **In the source** it is a source file with an ID of its own, in the folder beside its type's collection, `<collection>-coming/<ID>.md`, on a site in several languages one file for each language under the same ID, `<collection>-coming/<tag>/<ID>.md`, as a post's are. It names its post by the post's ID, in `versionOf`. Its other keys are its type's, and it is checked as a post of that type is.
- **Its state is a post's.** A draft is off. A scheduled one waits for its moment, which it holds in `moment`, apart from its `date`, or for its triggers, in `triggers` ([ADR 0076](0076-let-a-scheduled-post-wait-for-triggers-a-moment-or-another-posts-publishing.md)). A published one is on. Its refusals and warnings are reported under its own path.
- **One that is on replaces its post.** The intake writes the post's content file from it, under the post's ID and in the post's entry of the ledger, so that the post keeps its paths, its addresses, its old addresses and the moment the intake first took it. Where it changes the slug, the post's address changes and the old one leads on ([ADR 0036](0036-keep-every-redirect-as-a-rule-and-make-old-addresses-from-what-was-live.md)). Of several that are on, the one that went out last is the post, and the ledger keeps the moment each went out.
- **One that is refused leaves the post as it is,** written from the coming version that went out before it, or from the post's own source file. Only the refused coming version is reported as failed.
- **While its post is not published,** a draft or one that waits, a coming version waits whatever its own moment, and is reported as waiting for its post. One whose post has no source file is off, and reported as having no post. One that names a post made from a feed or from a data source is refused ([ADR 0079](0079-mirror-an-incoming-feeds-items-as-published-posts-that-only-the-feed-reader-changes.md)).
- **The moment and the date are two things.** A coming version may hold a date and a moment, which a post may not. The post's `date` is the version's own; where the version says `dateByMoment: true`, it is the moment the version went out, by a moment or by a trigger alike, which the ledger keeps. The post's `modified` is the moment the version went out, in each case.
- **The moment a coming version went out** is its moment, for one scheduled for a moment; the moment its triggers came to hold, for one that waited for them; and the moment of the build that first took it as published, for a published one.
- **It is no post of its own.** It claims no address, no internal link and no chosen post may name its ID, it stands in no list of posts and is counted by no mass-deletion guard, and its going out is no publishing for a trigger of another post: a post a coming version dated by its moment counts as published, for such a trigger, at the date it had before.
- **Who pushed it** is checked as for a post: a Reviewer's push is refused, and a coming version of a legal page pushed by anyone but an Admin is refused, the page staying as it is ([ADR 0008](0008-give-customers-three-roles-admin-editor-and-reviewer.md), [ADR 0052](0052-choose-the-legal-pages-render-the-cookie-declaration-and-suggest-privacy-texts.md)).
- **The build's record** holds each coming version's file under its own path, as it holds a post's, with its state, the moment it waits for, the post it names, why it waits or is off, and the moment it went out.
- **Brought into the post's own file.** After a build that took a coming version out and made its release current, the builder saves into the source, by a machine account, in one save: the post's own file gets the version's content, with the status published and without the keys only a coming version has, its `date` the moment the version went out where the version dated it so, and the version's file is removed. Until that save the intake's rule gives the same site.
- **The post's form** shows a published post's status as one line with two acts, *New coming version* and *Unpublish*, in the place of the select, and lists the post's coming versions under it: each with its status, its moment, who saved it last and a link to it. A post that is a draft or that waits keeps the select with its three choices.
- **A coming version's form** is its type's, in a collection of its own that the editor's navigation leaves out ([ADR 0092](0092-group-the-editors-navigation-under-headings-drawn-by-the-cores-patch-of-sveltia.md)). Its status has the three choices, its date and its moment are two fields, and a choice in its status group, off at first, dates the post by the moment the version goes out: *Date the post by the moment this version goes out*, in Swedish *Datera posten till tidpunkten då versionen går ut*.
- **In everything else it is as an unpublished post:** who sees and publishes it, its lock and its history ([ADR 0073](0073-lock-a-form-to-the-tab-that-has-it-open-and-refuse-a-save-older-than-the-latest.md), [ADR 0074](0074-show-a-forms-revisions-from-the-source-history-compare-any-two-and-restore-one-into-the-form.md)), the live preview beside its form and in a tab, where it shows its post's page as it will read when the version goes out, and share links ([ADR 0032](0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md)), a moment and triggers with foreseen refusals ([ADR 0031](0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md)), publishing sets and translations ([ADR 0084](0084-publish-posts-in-a-set-together-or-not-at-all-a-posts-translations-by-default.md)), what goes public with it ([ADR 0081](0081-keep-documents-in-a-library-and-publish-each-by-what-names-it-at-an-address-that-stays.md)), the stop at Save ([ADR 0097](0097-count-a-pages-refusals-beside-save-from-one-list-of-the-open-forms-refusals-and-stop-save-only-for-a-published-or-scheduled-post.md)), and the *Deleted* page ([ADR 0077](0077-find-read-and-restore-a-deleted-post-term-or-image-library-entry-from-the-source-history.md)).
- **Six departures.** It stands in no list of posts, and is reached from its post's form and from the *Publishing* page; it has no address; an internal link chooses the post, never a coming version; it waits while its post is unpublished; it is deleted with its post; and a post made from a feed or from a data source has none.
- **Every type alike.** A page, an article, a canvas, an insert and a post of a type of the site's own have coming versions in the same way.

## Why

- A file of its own gives a coming version what every source file has, with nothing built for it: a lock and a history of its own, a place in a publishing set, and a path that a share link, a refusal and the publish status can name. One editor may change the published post while another has a coming version open.
- A folder of its own, and no place in the type's collection, keeps a coming version out of everything that reads the collection as the type's posts: the lists of posts, the list of titles that links and chosen posts search, and the count of the mass-deletion guard.
- Writing the post's content file from the version, under the post's ID, moves nothing that hangs on the post: its address, the links and menus that name it, its old addresses, and what the ledger remembers of it.
- A moment apart from the date lets a correction of an article keep the day the article was published, and lets a page that announces something new be dated by the moment it changes, without an editor being there.
- A refusal that stops only the coming version leaves the published page as it is, which is what a visitor should see of a change that failed.

## Considered and rejected

- **A second status and a second body in the post's own file.** One file would then hold two states with one lock and one history, an urgent change to the published page would be a change to the same file as the work that waits, and a post could have one coming version only.
- **A coming version in its type's own collection, marked by a key.** Everything that reads the collection would have to tell it from a post, and whatever forgot to would list it, link to it or count it.
- **The moment in `date`, as a scheduled post holds it.** A corrected article would then be dated by its correction, with no way to keep its day.
- **An entry of its own in the ledger's posts.** The version would then have paths and addresses of its own to give up when it went out, and the post's would have to be carried over.

## Consequences

- A post whose coming version went out is read from the version's file at every build until the builder's save has brought it into the post's own file. A change saved in the post's own form meanwhile is replaced by the version.
- A coming version that fails at its moment leaves the post as it was, and is reported as failed under its own path, until it is put right or made a draft.
- A site may not name a collection so that it ends in `-coming`, nor a field `versionOf`, `moment` or `dateByMoment`.
- The ledger's entry of a post holds the hash of the post's own source file also while the post is written from a coming version, so that who last changed the post's own file is held to what was last accepted of it.

## What practice has shown

- `tests/intake-coming-versions.test.js` holds the intake to this: a coming version that is a draft, that waits, that is on and that is refused, each beside its post; several of one post in the order of their moments; a slug it changes, with the old address; one whose post is a draft or waits; the date and the last change with `dateByMoment` off and on, by a moment, by a trigger and for a published one; a trigger of another post that its going out does not meet, before and after its content is the post's own file's; a legal page's pushed by an Editor; a link to its ID; a site in two languages; and the ledger's entry of the post before and after.
