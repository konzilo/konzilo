// What nothing that takes a copy of a site's folder for the site's code is given of it: the one place
// that says so. The builder's copy, the live preview's, the data sources' and a developer's are made
// without it (compose/builder/site-copy.js), and so is what an update lays for its trial build
// (update/site-git.js); a developer's commands neither follow it nor give it back (developer/follow.js).

// By these names in any folder, for npm makes one in a workspace's too, for the computer it runs on.
export const ANYWHERE = Object.freeze(['node_modules']);

// By these at the top of the site's folder alone: what a build makes, the folder's history, and the
// settings and secrets of a local copy or a server, which Compose alone reads.
export const AT_TOP = Object.freeze(['dist', '.astro', '.git', 'local-secrets', '.env', 'server.env']);

// The content a local copy keeps there and the site's own demo content, at the top too, which reach a
// program as source instead; a developer's copy alone has them.
export const CONTENT = Object.freeze(['content', 'demo-content']);
