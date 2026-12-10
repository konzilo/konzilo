# ADR 0092: Group the editor's navigation under headings, drawn by the core's patch of Sveltia

**Date:** 2026-12-10 · **Status:** Accepted. Settled by Thomas on 2026-12-10: the editor's list of collections is shown in five groups, by what the core already knows of each collection, the same rule on every site: **Content** (*Innehåll*), the post types with an address; **Inserts** (*Inslag*), the post types without one, which a template places; **Terms** (*Termer*), the taxonomies, Authors among them; **Libraries** (*Bibliotek*), the image library and the document library; and **Settings** (*Inställningar*), the site's settings and the menus. Each group stands under a heading, not a line alone, so that it is named, for a screen reader too. The editor's own pages in Sveltia's page switcher are grouped apart, in groups of their own.

Technical choices Thomas may veto, each checked against the convention of its craft:

- **The groups are the core's alone:** a site cannot place a type in a group of its own, nor name a group.
- **A group with nothing a person may open is left out, heading and all,** on a site or for a role: a site with no type without an address shows no *Inserts*. A sidebar's section with nothing under it says nothing (the platforms' sidebars, Apple's *Human Interface Guidelines*, Sidebars).
- **Within each group, the order is the one it had:** the post types and the taxonomies as the site description declares them, the image library before the document library, the settings before the menus.
- **The heading is Sveltia's own label of a group of options:** small and muted, in the editor's colours, `--sui-secondary-foreground-color` at `--sui-font-size-small`, as a section label in a sidebar stands (Apple's *Human Interface Guidelines*, Sidebars; Material Design's navigation drawer, its subheaders), and as Sveltia labels its other groups, such as the asset library's locations.
- **A screen reader hears it as its group's name:** each group is a `group` in Sveltia's `tree` of collections, `aria-labelledby` its heading, as WAI-ARIA names a group of tree items (the Authoring Practices' tree view; ARIA 1.2, `group`). A `heading` would be a child the `tree` may not own, which a screen reader in the tree passes over; the group's name is read as the reader enters it. The heading is no link, cannot be focused or chosen, and the arrow keys, Home and End go from one group's last collection to the next group's first as through one list.
- **The headings' words** are in both catalogues, `listGroups.<group>`: *Content*, *Inserts*, *Terms*, *Libraries*, *Settings*; *Innehåll*, *Inslag*, *Termer*, *Bibliotek*, *Inställningar*.

## Decision

- **A list group** is one run of the editor's navigation under a heading that names it (GLOSSARY).
- **The configuration places each collection in its group** (`src/cms/config.js`): a post type whose `address` is not null under *Content*, one whose `address` is null under *Inserts*, every taxonomy under *Terms*, the image and the document library under *Libraries*, the settings and the menus under *Settings*. It gives Sveltia the collections in the order of their groups, so that every list of them Sveltia draws has that order, and gives the editor the groups, `konzilo.collectionGroups`: `[{ name, collections }]`, each collection by its name, a group with none left out.
- **The editor draws the groups** (`src/cms/list-groups.js`): `shownInGroups()` takes the groups and what Sveltia shows the person, and gives each group its heading in the interface language and the items it holds, in the group's own order, a group with none left out. `inGroups()` places items in groups by the groups' order. The editor hands Sveltia's list the groups through `__KONZILO_COLLECTION_GROUPS__`, which it reads as it draws.
- **The core's patch of Sveltia's list of collections** (`src/cms/patches.json`, [ADR 0029](0029-configure-sveltia-from-the-description-and-patch-its-npm-build.md)) draws one of Sveltia's own groups of options, `ph`, a group, for each list group, in place of the one group Sveltia names *Collections*, with the collections in each drawn as Sveltia draws them. It is two patches, the group's start and its end, and leaves the rest of the list, the files of a singleton and Sveltia's dividers, as it was.
- **What else groups the editor's navigation** takes the same way: its groups' names and order beside where it is registered, `shownInGroups()` with the key it names its items by, a heading in the catalogues' area `listGroups`, and Sveltia's own group of options, or where a place cannot hold one, the nearest Sveltia has, its group named by its heading.

## Why

- A list of a dozen collections in one run makes an editor read all of it to find one; groups named by what the collections are let them go to the group first, as a sidebar's sections do.
- The core knows of every collection what it is, so the same rule gives every site its groups, with nothing to declare.
- Sveltia's own group of options is a heading already, in its look and for a screen reader, and keeps the tree's keyboard as it is, so the patch adds no element, no style and no handling of keys of its own: the smallest that draws a heading.
- The headings drawn from the editor's code, in its interface language, and the groups from the configuration, keep the rule in the core's own code and out of Sveltia's.

## Considered and rejected

- **A divider between the groups,** `{ divider: true }` in the collections, with nothing else. A line names nothing, and a screen reader hears nothing at it.
- **A heading in Sveltia's divider,** a label on each divider drawn as a `heading` inside the one group. A `tree` may own no heading; a screen reader in it would pass the heading over, and the collections would still be one group.
- **The groups' headings written into the configuration** in its interface language. The editor's own pages, which are registered as the editor starts, are named from its code, and both are named alike.
- **Hiding a collection from a role** to fit a group to it. Sveltia shows every collection to everyone who may write, and the forms for Admins are labelled ([ADR 0008](0008-give-customers-three-roles-admin-editor-and-reviewer.md)); a group is left out where nothing in it is shown, should a collection ever be hidden.

## Consequences

- `tests/cms-config.test.js` holds the five groups of a site shaped as the demo, in order, Sveltia's collections in that order, and a site with no type without an address with no *Inserts*; `tests/cms-list-groups.test.js` the headings in English and Swedish, each group's order, a group left out and a key of one's own; `tests/catalogues.test.js` the headings' words.
- `acceptance/list-groups.test.js` holds the list on a site shaped as the demo, in Sveltia on its test repository: the five groups in order with their collections, each heading's look, that it is no link and chooses nothing, a collection chosen by mouse and by the arrow keys, Home and End across a group's end, and the headings in Swedish; and in a site in Compose, an Admin and an Editor each see its four groups in English and in Swedish.
- A raise of Sveltia that moves its list of collections fails the build at the patch, and the patch is looked at again (ADR 0029).
