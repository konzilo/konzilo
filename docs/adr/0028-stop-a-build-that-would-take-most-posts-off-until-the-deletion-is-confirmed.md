# ADR 0028: Stop a build that would take most posts off, until the deletion is confirmed

**Date:** 2026-11-03 · **Status:** Accepted as a technical choice; Thomas may veto. Amended 2026-12-05: the guard counts a dataset's rows too, which Thomas settled for spec #125. Technical choices Thomas may veto in that amendment: a dataset's rows are weighed dataset by dataset, by the same share as the posts, more than half and more than one; a row is told by its key, as its cells write it, so a row whose other values change is no deletion; a dataset whose content file lacks a column of its key, or which is no longer declared, loses every row; one code covers the posts and the rows together, and stays the hash of the sorted paths where no row goes; a row a person has said yes to removing in another way is no deletion to the guard, nor part of its code; the build's record keeps how many rows of each dataset would go, and not which; and the reason names the posts and each dataset by its label with how many of how many, `the build would remove 3 of the 5 rows of the dataset ‘Share prices’`, a status message that says what happened and what it waits for, as an operator's and an editor's status messages do.

## Decision

- **What a build takes off.** It removes the published file of every post no longer published. It looks only in the collections the site description names. A post whose file moves, by the ledger, is no deletion.
- **An unusually large share is more than half of the posts the site shows, when that is more than one post,** counted over the whole site, by what leaves the published set, so a bulk change of status is caught. 11 of 20 stops; 10 of 20 goes through; 2 of 3 stops. A single post always goes.
- **A dataset's rows count the same way, dataset by dataset:** more than half of the rows its content file holds, when that is more than one row, gone from the content file the build would write, by key, whatever the reason, a row removed, unpublished, or a dataset no longer declared. 3 of 5 stops; 2 of 5 goes through; 1 of 1 goes. A row whose other values change is no deletion. A dataset the intake refuses keeps its last file, and so removes nothing. A dataset whose content file lacks a column of the key it now declares, or which is no longer declared, loses every row.
- **A stopped build writes and removes nothing,** so the site keeps its current release.
- **The report** says how many posts would go, lists each one's path, says for each dataset that would lose rows its name, its label and how many of how many rows, lists each row by the values of its key, and gives the deletion's code: the first eight hexadecimal digits of SHA-256 over the sorted paths, followed by each row that would go, sorted, as its file and its key, so that a deletion of posts alone keeps the code it had.
- **The reason says what would go:** the posts, how many of how many, and each dataset by its label, how many of how many rows, `the build would remove 11 of the site’s 20 posts and 3 of the 5 rows of the dataset ‘Share prices’, so it waits until the deletion is confirmed`, on the command line, in the build's log, and on the editor's *Publishing* page in its interface language. The build's record keeps how many rows of each dataset would go, not which, since a dataset may hold 100,000 rows.
- **The operator confirms with the code.** The confirmation holds for the next build alone, and only for exactly that deletion, the posts and the rows together. If either has changed by then, the build stops again with a code of its own.
- **A yes given in another way counts.** Rows a person has already said yes to removing, by their dataset and their key, such as an Admin's yes to a data source's run that was held back, are no deletion to the guard: they neither count towards the share nor enter the code, so that the build that writes them does not ask again.
- **A stop is recorded as a failed build,** with that reason. Each post it holds back shows *failed* with it.
- **The pieces.** `deletion(present, result, { confirmed, datasets, declared, granted })` decides, with no input or output of its own: `datasets` the datasets' content files the content folder holds now, `declared` the site description's datasets, `granted` the rows already said yes to, by dataset, each as `rowKey()` gives it. `stopReason()` makes the reason from what it gives. The command exits 3 when the guard stops it.

## Why

- A fault upstream, an empty or partial read, a broken repository or a clock far behind, would otherwise silently empty a site, and a save or a source's fault that empties a dataset would empty every chart and table that reads it. Git would keep the files, but visitors would lose the pages until someone noticed.
- More than half catches such a fault; editorial work seldom takes most of a site's posts off at once, and waiting for a confirmation costs little.
- A code rather than a plain yes means the operator confirms what they saw.

## Considered and rejected

- **A fixed number of posts.** It does not scale.
- **A lower share.** It would stop ordinary bulk cleanups on small sites.
- **A share per collection.** A site with a handful of pages would be stopped whenever two went.
- **Counting rows with the posts, in one share over the whole site.** A dataset of thousands of rows would outweigh every post, and a dataset emptied beside many posts would pass.
- **Telling a row by all its values.** A corrected figure would count as a row removed and one added.
- **Counting the net loss.** A fault that drops many posts while others arrive would pass.
- **A switch that turns the guard off.** It would let through whatever the next build happens to remove.
- **Confirming in the editing tool.** Confirming a deletion is the operator's act.
