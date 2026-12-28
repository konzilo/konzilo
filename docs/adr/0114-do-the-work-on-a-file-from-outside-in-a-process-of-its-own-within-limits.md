# ADR 0114: Do the work on a file from outside in a process of its own, within limits

**Date:** 2026-12-27, amended 2026-12-28 · **Status:** Accepted as a technical choice; Thomas may veto. Each of these is one he may veto: the limits below, of memory and of time; that a picture which takes too much is told of rather than shown smaller by some other way; that which files took too much is kept, and by the release; that the editor says *Too large to show here* in the picture's place, and still lets the image be chosen; and that a drawing the site could not be built with is refused as its image is read, rather than at the page that shows it.

## Decision

- **What takes a time or a memory that a file's size does not tell is done in a process of its own,** and never in the program that asks for it: the reading of a design, which was so before ([ADR 0100](0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)), the making of an image's master ([ADR 0022](0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md)), the small pictures an editor chooses among ([ADR 0055](0055-choose-images-in-a-body-from-a-library-and-copy-their-texts-into-the-post.md)), and, since 2026-12-28, the reading of an incoming feed and of each of its items ([ADR 0079](0079-mirror-an-incoming-feeds-items-as-published-posts-that-only-the-feed-reader-changes.md)). One module does it for all four, `src/apart/`, and work of another kind on a file from outside goes through it too.
- **The process is ended at a limit,** and the program that asked goes on. There are three: the memory the system counts as the process's own, whatever it is held for, since a picture is opened outside what JavaScript holds; the processors' time, which a busy server does not make longer; and the clock, as a last resort. A thread of the process looks at the first two a hundred times a second. Whoever asked is told which it was. On Linux the process has also put itself first for the kernel to end where the memory of the container runs out, so that it is never the program that is ended.
- **What the limits are:**

  | Work | Memory | Processors' time | Clock |
  | --- | --- | --- | --- |
  | A design, looked through | 304 MB | | 60 s |
  | A small picture, in the service for editors | 304 MB | 20 s | 60 s |
  | A feed's answer, or one item of it, in the service for editors | 304 MB | 10 s | 60 s |
  | A master, in a build or in the live preview | 640 MB | 60 s | 5 min |

- **An image no master can be made of is refused alone,** and never stops the build or the preview: one whose file is not whole; one of more pixels than sharp opens, 268 million; one that takes more than the limits; and one whose file cannot be read at all. Each refusal says what to do. One whose process the system ended, as where several at once took all the memory there was, is tried once more when no other is at work. Where no process can be started nothing is known of any image, and the run stops.
- **A process is kept for as many masters as there are to make,** one for each that is made at once, and none is started where every master is there already. So a site's first build takes as long as it did, and one with nothing new starts nothing. The process that makes small pictures rests for ten seconds between them, since a library shows many. What a process held from the files before never counts against a file: one that passes the limit of memory in a process that has done others is tried in a new one.
- **Which files took too much is kept,** by what the file is, so that each is tried once: a small picture's by the version of the file, beside the small pictures; a master's by the original's SHA-256, in a file of the builder's and one of the preview's, `heavy-originals.json`, outside the content folder. Both hold for the release that found it so, since another may have other limits. What ran out of time by the clock alone is not kept, since the server may have been the cause; nor is a small picture's answer the first time the system ended its process, which it may do for what the service itself holds just then. That answer stands once it has happened twice.
- **A drawing is held to what the site's build does with it later:** at most 200 elements inside one another and 1,000 attributes on one, its first tag within the first 1,000 bytes of its master, and one that sharp can draw as a sharing image. The build of every page would else fail on what only the intake can refuse. One far wider than it is high, or the other way, is no fault: it is drawn as large as sharp draws it, and enlarged from there. A photograph inside a drawing is left out of what the check and the optimiser read, so that a drawing of 30 MB with one is made in the same room as another. The check itself takes a time that grows with the file's size alone, since it is made of every drawing at every build.
- **A file is read no further than tells that it is larger than one may be,** 30 MB for an image, and a folder `design/` of more than 100 MB is not read at all.

## Why

- An editor can upload such a file without knowing it, and anyone who may push to the source can put one there. Before this, a file cut short, or one intricate drawing, kept every page of the site from being published until somebody found which file it was; and a picture saved as interlaced or progressive, of a few megabytes, ended the service for editors each time the image library was opened.
- No limit on a file's size would do. An interlaced PNG of 300 kB opens to 300 MB, and a drawing of 230 kB with a style for each of its parts takes the optimiser seven seconds, one of twice that four times as long. A limit low enough to stop them would refuse ordinary photographs and maps.
- A limit on pixels would not either: a photograph of 100 megapixels is made smaller as it is read, and takes 100 MB, while a progressive one of a third as many takes as much.

## Considered and rejected

- **A thread of its own.** It can be ended, but what sharp and libvips hold belongs to the whole process, so its memory can neither be counted nor given back, and a drawing that breaks libvips takes the program with it.
- **A process for each file.** One takes a tenth to two tenths of a second to start, which for a site of three thousand photographs is minutes at its first build.
- **A container of its own for the work.** The kernel would hold it to its memory, but it is one more service to run, watch and give a share of the server, on every site, for work that comes in bursts.
- **The time by the clock alone.** On a server busy with something else an ordinary photograph would be refused.
- **Refusing progressive and interlaced files.** Most progressive photographs are small enough, and nothing is wrong with them.
- **Doing a design's look-through only where it has changed.** It is one process for each build of a site with a design of its own, two tenths of a second.

## What practice has shown

- **What ended the service.** In Compose, with no swap, as on a server, the kernel ended the service for editors at each of four openings of the library that held such a picture, and the service came again each time, since nothing was kept of it. With the process of its own it is the same service throughout, and the answer is kept.
- **A site's builds,** 150 photographs, on a Mac, before and after:

  | | One at once | Four at once |
  | --- | --- | --- |
  | The first build | 29.8 s → 29.8 s | 8.2–8.5 s → 8.0 s |
  | A usual one, nothing new | 0.16 s → 0.10 s | 0.10 s → 0.08 s |
  | One new image | 0.15 s → 0.27 s | 0.11 s → 0.21 s |

- **On Linux, in a container of 1.5 GB with four processors,** the first build took 37.6 s with one at once and 9.5–9.7 s with four before, and takes 37–40 s and 10.3 s. As first written, the processes took all of the container's memory with four at once, and the kernel ended two of them: the C library kept what each picture was opened in, for as many threads as there are processors eight times over. With two heaps, and what is large given back at once (`MALLOC_ARENA_MAX`, `MALLOC_MMAP_THRESHOLD_`), all four with the program take about 800 MB at most, where the program alone took 950 MB before. So a master is counted as 160 MB among those made at once ([ADR 0005](0005-build-every-container-for-security-and-performance-and-guard-both-with-budgets.md)).
- **The service for editors held what it had downloaded** until Node cleared up after itself, up to 200 MB after ten photographs of 17 MB each, and in the room left the kernel ended two of ten that could be opened. It now lets go of each piece as it is copied and of each file once its picture is made, and holds under 50 MB. Nor does it hold what waits for its turn or for a slow browser. In its 384 MB with no swap, each of these ended it where all were asked for at once and none was read to its end: 24 drawings of 12 MB, 60 of 29 MB, and 24 and 60 images of 9 MB that were not in Git LFS. Now all are answered, and it holds at most 200 MB.
- **What a picture takes to open,** in a process that does nothing else: an ordinary JPEG, PNG or WebP of 100 megapixels 150–240 MB, a progressive JPEG of 50 megapixels 290–430 MB and one of 100 megapixels 450–680 MB, by how its colours are stored, and an interlaced PNG of 100 megapixels 600 MB. So nearly every such picture becomes a master, and the largest progressive ones are refused, with what to do.
