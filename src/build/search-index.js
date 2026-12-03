// The site's search at a build (ADR 0053): the documents of the release in use, made from its
// content files, imported into a new collection that the site's alias switches to, and the web
// server's route to it, with the scoped key that holds the search every query runs. The route is
// written where the web server reads it and no visitor reaches it, never into a release, and
// whole or not at all, since the web server reads it by itself as it changes. Beside it goes the
// search the route runs, for the service's log of searches without results, which asks the index
// whether a search's words find anything as the route would: the alias, the scoped key and the
// collection the alias leads to, by which the service tells an index made anew. A site without
// search asks nothing of Typesense, and its route says that it has none.

import { renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ensureSearchKey, indexSearch, scopedSearchKey } from '../typesense.js';
import { commandWithin } from './command.js';
import { SEARCH_FILE } from '../service/searches-without-results.js';
import { searchRoute } from './web-server.js';

// The site's search documents, its collection's schema and the search every query runs, as the
// site's own installed core makes them (`konzilo-search documents`), reading the content files
// as the site does, with Astro's reader: a program of its own, as the intake and Astro are,
// since the builder has no Astro. `program`: that command's file in the site's dependencies.
// `site`, `content`: the site description's file and the content folder. `limit`: how long it may
// take, in milliseconds (src/arrangement.js), after which it is stopped. Gives
// { schema, parameters, documents }, or throws, saying why.
export function searchDocumentsCommand({ program, site, content, environment, limit }) {
  const command = commandWithin(limit);
  return async () => {
    let stdout;
    try {
      ({ stdout } = await command(process.execPath, [program, 'documents', '--site', site, '--content', content], { env: environment }));
    } catch (error) {
      throw new Error(`the search documents could not be made: ${(error.stderr || error.message).trim()}`);
    }
    return JSON.parse(stdout);
  };
}

// `typesense`: Typesense's origin, such as http://typesense:8108, where the builder indexes and
// the web server's route searches (src/arrangement.js). `key`: its admin key.
// `searchKey`: the site's search key, which searches its collection alone and which the route's
// key is made from. `collection`: the site's alias, named as the site. `site`: its site
// description, as read. `documents()`: as searchDocumentsCommand() gives it. `route`: the file
// the web server reads the route from, which the search the route runs goes beside, in
// `search.json`. Gives a function that makes the index and writes the route, and throws, saying why, when the documents cannot be made or Typesense does not answer
// or refuses one, which leaves the site's collection and the route as they were.
export function siteSearch({ typesense, key, searchKey, collection, site, documents, route }) {
  const write = (file, text) => {
    const writing = `${file}.writing`;
    writeFileSync(writing, text);
    renameSync(writing, file);
  };
  const searchFile = join(dirname(route), SEARCH_FILE);
  return async () => {
    if (site.search === null) {
      write(searchFile, `${JSON.stringify({ collection, key: null, index: null })}\n`);
      write(route, searchRoute({ collection, key: null }));
      return;
    }
    const made = await documents();
    await ensureSearchKey({ typesense, key, collection, searchKey });
    const indexed = await indexSearch({ typesense, key, collection, schema: made.schema, documents: made.documents });
    const scoped = scopedSearchKey(searchKey, made.parameters);
    write(searchFile, `${JSON.stringify({ collection, key: scoped, index: indexed.collection })}\n`);
    write(route, searchRoute({ collection, key: scoped, upstream: typesense }));
  };
}
