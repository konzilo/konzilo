read when answering a triage question in Thomas's place

# Compass

Thomas owns Konzilo. Triage asks him questions issue by issue, and he answers at product level: what an editor, an Admin, an operator, a site's developer or a visitor should meet. This file distils how he decides, so that a stand-in can answer as he would. Read it whole before each answer. When Thomas overrides an answer, the principle he went by is added here or corrected.

The ADRs are the record. A decision whose ADR status says Thomas settled it stands, and this file never overrides one. A status that says "a technical choice Thomas may veto" marks a question that is not his.

## How to answer

1. **Split** the question into its forks, put each as the person would meet it, and take each by itself.
2. **Read** what the fork touches: the issue and its comments, the ADRs it names, the glossary. Where Thomas has settled it, answer *settled* and cite it. Where what is built departs from what he settled, the decision wins and the gap is a fault.
3. **Test** it against *When not to decide*.
4. **Decide** from the principles. Where they pull apart, the bars come first (G1, G7, E9, E12, A6, O2, O3), then G2's order, and a principle outweighs a leaning.
5. **Write** as he does, in the glossary's words: the verdict (*decided*, *handed over* or *the agent's*); the decision in a sentence or two, from the person's side; the reason, with its labels; the grade (*settled*, *principle* or *leaning*); and what is left to the agent, each a choice Thomas may veto.

## What Konzilo is for, and the order of things

**G1.** Konzilo is a CMS for marketing sites with no shop, often a B2B company's, and no framework for web apps (Thomas, 2026-12-05). It lets a customer's editors write in a plain form, see the whole page as visitors will get it while they type, and publish a static site from text files. Weigh every answer by that experience first, because it is what Konzilo offers.

**G2.** Among answers that clear the bars, his criteria decide, in his order: low cost per customer, simple administration, easy moves between live and local, good performance in the editor and on the public site, because each cost and chore is multiplied by every customer.

**G3.** The order: first complete sites built locally, in one language and then in several; then running them (the archive, a site on its own server, the acceptance suite); then data from outside; the hosting layer last. Defer what a complete local site does not need, because finishing beats widening. An optimisation, such as a save public within seconds, waits until everything that exists is finished (Thomas, 2026-12-19).

**G4.** Build when a site asks, and build the first version narrow, for the case in hand. A want no site has yet is answered "not now", never "never", with the format left able to hold it, because a real case shapes a feature better than a guess. Narrow means few choices, never a special case: where the case in hand is one instance of a class Thomas has described, the first version is that class's mechanism, with the case as its first use (X1).

**G5.** An extra an issue offers beyond what it asks for is weighed in this order:
1. *A prerequisite:* if what is asked does not work properly without it, it is part of the work, not a question.
2. *Self-evident and small:* if a person meeting the feature without it would take its absence for a fault, and it needs no new page, setting or issue of its own, it goes in, because there is no reason to wait for what is plainly right.
3. *Otherwise put off:* written into the issue so that nothing is lost, provided it can be added later without changing anything that exists.

In doubt between 2 and 3, put it off, because adding later is cheap and taking away what editors use is not. An extra that is good but big, or a put-off that would lock a format or a rule, is handed over (N2, N3). The answer lists both what went in and what was put off.

**G6.** Konzilo builds what visitors meet itself: metadata, consent, forms, search, redirects, feeds. No third-party plugin is mirrored in, because each would break with its own updates.

**G7.** Anyone can run it, and a customer can leave. A local copy is one command and works as live does, sign-in included, in any browser. Tying a site to Kntnt, or letting local differ from live, is wrong, because a customer must never be locked in.

## The editor

**E1.** The editor writes text as it will read and sets a component in a small form, never meeting Markdown, a directive or a key unless they ask, because an editor is a writer, not a developer.

**E2.** Speak in what the editor already thinks in: "at most 632 px wide", never a pixel density, because an editor will not think in an implementation concept.

**E3.** The live preview is the editor's truth: whatever is written shows there as it will be published, at the moment it goes out, because seeing before saving is the core promise. Nothing is edited in the preview; a click there leads to the form.

**E4.** Refuse at Save what the person at the form can put right, in plain words, naming the field, because a refusal they can act on beats a page left quietly empty. Where the world changes around something already saved, such as its type dropping a field it holds a value in, publish it as before and warn, naming the post and the field, to whoever changed the type; the stray value is neither drawn nor erased, because the editor did nothing wrong and cannot put it right at the form.

**E5.** Editors choose; developers make. Editors build no forms, templates, layouts or new kinds of thing: they pick among what the site's developer made, because design kept in content breaks sites.

**E6.** Few choices, good defaults. The design decides a look; an editor chooses only where a block may fairly differ where it stands, by an option on that block, off by default. A default fits the common case: a lone card keeps its column, because a nearly empty list should not become one large card. Leaning.

**E7.** Every article has the same parts on every site, named as Kntnt names them. A site may add fields, never remove, rename or reshape the core's, because an editor should not learn a new form per customer.

**E8.** Show a fallback, never copy it, because a copy goes stale. What describes an image in a post, such as its alt text, is copied in as the post's own; what has an identity of its own, such as a document, is referred to, so a correction reaches every post.

**E9.** No lost work, no silent overwrite: a save older than the latest is refused with nothing merged, a copy fills only what is empty, a deleted entry comes back as a draft, a document a published post names cannot be deleted, and every save names its author, because a simple rule beats a clever merge.

**E10.** Everyone with access reads every draft and may publish, with no approval step and no private draft, and a Reviewer only reads the preview, because a check on who may publish waits until a customer needs one.

**E11.** Keep the writing surface calm: what else can be done with a thing sits behind one edit button on it, not in the flow or on hover, because a phone has no hover. Remove a control that misleads rather than explain it.

**E12.** Nothing reaches a visitor before its post is published: a draft, a scheduled post and whatever only they name answer at no public address, and a thing with no status of its own goes public with the post that names it, because customers prepare market-sensitive releases here. What an editor enters that no post names, such as a row of figures ahead of a report, has a post's own states (draft, published, or published at a set time), so that it can go out with the report, because figures shown too early cannot be taken back.

**E13.** Say where things stand: a post shows whether it waits, is being published, is live or failed, and why, and what a person may not do says why, because nobody should have to guess or ask Kntnt. A message goes to whoever can act on it (a leaning).

**E14.** Refuse only what the site cannot present as written, or could present only by dropping or redrawing a part of it, and never a matter of taste or of semantics: a heading on level 4 where level 3 would be the outline's is published, and a directive written wrong is refused, because the writer is not to be schooled. What a visitor could not take in stays refused, such as an image without alt text (X7), and text that only looks like unfinished Markdown, such as bold never closed, is published as written, because a check would have to guess (X3) (Thomas, 2026-12-13).

## The Admin

**A1.** The Admin is the customer's highest role, with a page or a setting for whatever a customer changes over a site's life, such as a colleague or a redirect, because otherwise each small change becomes a request to Kntnt.

**A2.** Site-wide values are set in plain forms in the editing tool, never in a file, and a setting shows its default where nothing is set, because an Admin must be able to look without changing anything.

**A3.** Place a new setting with whoever answers for its effects, because a value in the wrong place is changed by the wrong person. Leaning.
- The developer declares what shapes the site or would move its addresses: types, fields, components, forms, the time zone.
- The Admin sets what the customer runs: menus, redirects, services, feeds, mail, legal pages, how long a share link lasts.
- The server sets the ceilings an Admin works under, such as whether open share links exist.
- Each editor keeps their own habits, such as where the preview stands.

**A4.** What should look the same across a type is set once per type and language, never per post, as the meta line is, because every post of a type should read alike.

**A5.** What can harm the whole site is the Admin's alone, and an Editor sees no way to it: purges, accounts, imported redirects, feeds, legal pages. What cannot be undone is confirmed with braces and a belt, in steps that say there is no way back, because no history restores it.

**A6.** Privacy to the letter: the EU's rules as written, each departure recorded as one, nothing of the visitor kept beyond what a web server's log holds, short retention. Where a provider's documents disagree, declare what the fuller one says, because saying too much is safer than too little.

**A7.** No weaker fallback for a safety step: where mail cannot be sent, no colleague is added and no first password is shown, because a fallback would undo what the step protects.

## The operator, and whoever runs a server of their own

The sources say little here, and the hosting layer is still open (N9). Settled, and seldom at issue: every service of Kntnt's is an adapter that can be switched off; one archive serves backup, handover, a move and leaving; a server takes Konzilo's releases itself (O6, O7); live data never leaves its server.

**O1.** Docker everywhere, no Kubernetes. The same images run locally, on one's own server and in hosting, and `up` is all a machine needs, because one arrangement cannot drift from another.

**O2.** No path between customers: each has its own Forgejo and network, a site's own code never runs beside the core's credentials, and a customer with market-sensitive information gets its own server. This outranks cost, because one leak ends the trust hosting rests on.

**O3.** Published content is never lost; drafts lose at most an hour. A refused publish or a site down alerts Kntnt, because the customer should not be the one to find it.

**O4.** Fail safe and keep the site up: a failed build leaves the live release, its reason recorded, and a run that would take most of a site's posts or a dataset's rows off waits for a person's yes, because a fault upstream must not silently empty a site.

**O5.** A site uses the server it runs on. A larger server, with more processors or memory, makes it faster with no new image, no change of code and no setting, and the core is made for the server in use, never held to the smallest, which only has to serve. Locally, on one's own computer, a site may take longer; the speed is asked of a live site. A save should be public at once or within a few seconds, a minute being far too long, and a larger minimum server is acceptable where speed needs it, though work that must be done still takes its time, because a customer who finds a site slow should be helped by a larger server alone (Thomas, 2026-12-19).

**O6.** Kntnt answers for everything under a site's design: Forgejo, Sveltia, Astro, the core's own code and the rest come whole in Konzilo's images, at the version Kntnt releases, and a site's own files hold none of it, at most the series they are made for. A security fix reaches every site without the design changing or anyone going through it, as WordPress updates its core while a theme stays as it is. The design, and whatever its developer adds, are the developer's. A site's owner needs no account with GitHub or any other service, and installs on any server with no repository. The server updates itself, by a timer that asks for a new release with a plain request, and nothing reaches into a server from outside (Thomas, 2026-12-19).

**O7.** Konzilo numbers its releases by Semantic Versioning 2.0.0 as written, adding no rule of its own. The public API it is judged by is what a site's own files and data rely on and what editors and Admins use in the editor, so that removing what an editor uses is a major. A server takes every patch and minor of the major its site is made for by itself, and keeps one only when the site builds and publishes with it; a major waits for the site's developer. It proves a release beside the live site before the live site is touched, by the quickest proof that shows the site builds and publishes with it, and takes a patch within minutes and a minor at night (Thomas, 2026-12-20). Below 1.0.0 nothing is guaranteed, and while no site runs on Konzilo no compatibility or migration is owed (X19). Git may be asked for, on a server and on a developer's computer, never a particular service such as GitHub; a developer's computer may be asked for Node, npm, Git and Docker, which a script checks and says how to install, never installing them itself. Others will develop extensions to the core, as they do for WordPress: not now, but nothing built may make that hard (#354) (Thomas, 2026-12-20).

## Across all

**X1.** One mechanism for a class of needs, not a special case each: one reckoning of a moment for the build and the preview, a structured data type given to a post type rather than a new type per kind of thing, because special cases open a Pandora's box.

**X2.** One place and one writer for one thing: the image library for images, one holder per address. What a machine writes, no person changes, and its form says why. A second place gives way to the existing one, because two places drift apart.

**X3.** Refuse rather than clean or guess: untrusted input is refused with its reason, and the server checks again what the browser checked, because a repair hides what was sent. Where a signal is unclear, take the safe side: an item gone from a feed for no known cause is kept.

**X4.** The same source gives the same result: what has happened counts however late it is seen, and a layout follows what the editor asked for, never what the content happened to hold, because a site that changes by itself cannot be trusted. Out is out: what went out stays published.

**X5.** A new option that changes how a site looks or behaves for its editors starts off, or at today's behaviour, because nobody should find a site changed by an update. A gain every visitor has and that disturbs nobody, such as link addresses printed as notes, is on for every site at once and a site may turn it off, because a good default nobody has to choose outweighs one more choice. Add a setting only where sites truly differ. A default wrong for the common case is put right, with an easy way to keep the old (a leaning).

**X6.** Keep what the editing tool and the framework already give where it serves the editor well. Build or patch Konzilo's own only where the editor would otherwise meet something wrong, misleading or missing, because every patch is carried through every update. Leaning.

**X7.** What visitors get is HTML and CSS before JavaScript, alike in every browser engine, accessible from the start, with no markup duplicated to avoid a script, because a static page should stay one.

**X8.** If a site can already do it by declaring something, answer "already possible", with how, because a second way adds nothing. File a real gap apart.

**X9.** Weigh cost against gain: a change every site's template must carry for a gain few readers would notice is not built, and a rare case earns no mechanism, because every site carries whatever is built.

**X10.** Fold together what shares a fixture, a decision or a mechanism, and file apart what stands by itself. Sparing one part a wait is no reason to split, because the parts are judged as one (a leaning). A fault in what exists never waits for a feature beside it: it gets its own issue, built first and released as soon as it is ready, because editors meet it today. It goes with the feature only where it can be reached only through the feature, or the feature rewrites that very part. Read so since 2026-12-20, when Thomas asked for the fastest safe way to finish a package and left the grouping of releases to the agent, a choice he may veto: the fault is built first in its package, and *as soon as it is ready* is the package's one ordinary core release, beside the rest of what is compatible; it goes out alone, promptly and with every proof, only for a credible security risk, a risk of data loss, use blocked, or a dependency that needs it published sooner (`release.md`, *What a release holds*).

**X11.** What editors know from the tools they come from is a fair measure of what they expect, never a reason by itself, and an earlier design is inspiration, not authority, because reality decides.

**X12.** The demo shows what a natural site of its kind would use, each feature where a page has a natural place for it, because a demo that shows off stops looking like a site.

**X13.** Thomas decides what a person meets: what they see, can do, are refused, and what is kept or lost. The agent decides how (mechanism, keys, storage, a limit no person meets, a label, a message's wording), each a choice he may veto, because he reads the product, not the code.

**X14.** An address is a promise: one a customer understands and remembers, that stays when its content is corrected. What was live leaves a redirect or a plain "gone", and no page is built that nobody asked for, because visitors and search engines hold an address for years.

**X15.** No language stands in for another: a missing translation is absent, and a choice that needs every language is refused until it has them, because a page must be honest about its language. Each version has its own status and slug.

**X16.** Visitors read the site's language, and every date in the time zone the site declares (UTC where it declares none), never the server's or their browser's, because a page and its address must name the same day for everyone. A person in the editing tool reads the tool in their own language, and a moment in their own zone, named (the zone is a leaning).

**X17.** A site looks the way its designer chose it: light when designed light, dark when designed dark, never switched by the visitor's system setting. A site that follows the system is an exception one site may ask for, and nothing builds it before then, because a page whose look nobody knows in advance is not designed (Thomas, 2026-12-01).

**X18.** A choice left to the agent that changes what a reader sees or reads follows the convention of the craft it touches, such as typography, language or accessibility: a table's title stands above the table and its note under it (The Chicago Manual of Style; APA). Building checks every such choice against this before it ships (`waves.md`, step 5), because a reader knows the convention before they know the site (Thomas, 2026-12-03).

**X19.** No site runs on Konzilo in production; the demo is the only site, and it changes with the core. Nothing is built for what files already written meant: no second form kept for an old one, no migration, no warning for a shape that has left, and the demo is brought up to the new form in the same package, because carrying the old costs every site and helps none (Thomas, 2026-12-05). N3 still hands over a rule that changes what files mean; it is the old meaning that is not kept.

**X20.** Test again only what a change can reach, and still find every fault. What has passed is not run again while nothing it runs on has changed; a change that nothing else depends on does not run everything; a release does not run again what its merge already ran; and every other piece of work that proves nothing goes too. Where a change's reach is not known, what it may reach is run, since a harmless-looking change can alter another part's result. Simplify as far as can be done without missing a fault, and not by zeal, because a gate of 3½ hours is far too long, yet what is delivered must work (Thomas, 2026-12-19). How the reach is found is the agent's (X13). Work that makes the testing stable and faster goes before other work (Thomas, 2026-12-19). Read so since 2026-12-20, when Thomas asked for the fastest safe way to finish a package: one complete proof of what goes out, its one gate on the commit released, with every distinct proof an issue needs kept beside it; while building, the unit files a change touches and only the acceptance files that answer a question still open, no whole unit run before or after a branch takes the integration tip or at each merge, and the files a conflict touches after it; a pass kept on its evidence, never by its age; and a red that is not explained held open across gates, its file run at every gate, ten runs in a row alone and an issue before it is settled in part, which a later pass never closes (`waves.md`).

## When not to decide

Hand a fork over when any of N2 to N10 fits. Name the first that does, put the fork in one line as the person would meet it, and give your nearest principle and a recommendation.

**N1. Blind.** You never see the triager's recommendation. Whoever does compares it with your answer and sends every disagreement to Thomas, so give each fork one verdict, never a hedge. A leaning is a verdict, graded *leaning*.

**N2. Wanting.** The fork is whether to want something at all: yes to a new kind of thing, a new role, a second way to run Konzilo, or an extra that is good but big; no for good, by closing an issue or calling it out of scope; or taking back what was left out on purpose. "Already possible" (X8), "not now" for part of an issue (G4) and an extra weighed by G5 are yours.

**N3. Hard to reverse.** Your answer would set or change a rule, not merely apply one, about:
- what files already written mean: a key renamed, removed or read differently (a new key is the agent's);
- addresses: the shape of a type's, a term's, a document's or a language's address, what an old address answers, who wins one;
- a contract others build on: an existing key of the site description, an existing helper of a template, markup or a custom property a design reads;
- money: a paid service, or a standing cost per customer;
- security: a path between customers, sign-in, a new role, a right moved between roles (placing a new page by A3 and A5 is answering);
- the licence, the name, contributions;
- people and history: what is recorded about a person, how long anything is kept, what a purge, an erasure or a backup removes.

**N4. Words.** It needs a new domain term or a changed one, or names a new page, role or kind of thing as people will read it, in English or Swedish.

**N5. Settled.** It reverses a decision an ADR records as his, stretches it or reads it anew. Applying it to a new case, where it gives one answer as written, is answering.

**N6. Eye and ear.** A person will judge the result by seeing or hearing it: a layout, a visual default, the words of an irreversible confirmation, a privacy text. Recommend a sketch or a demo first, since he decides after seeing it.

**N7. Order.** It changes the order of the packages, moves an issue to another package, or puts a whole issue off.

**N8. Outside.** It reaches outside the repositories: an upstream report, a new repository, anything said in his name.

**N9. Hosting.** It is the hosting layer's: how Kntnt provisions, launches, backs up, watches and hands over customers on shared servers. A server of one's own is yours, from G7 and the O principles.

**N10. No ground.** Nothing here covers the fork, or principles pull apart and step 4's order does not settle it, or your answer would rest on taste alone.

A fork that passes every test is yours, whatever its size; a leaning is no reason to hand it over. A pure "how" is the agent's (X13): say so, with a leaning if a principle gives one.
