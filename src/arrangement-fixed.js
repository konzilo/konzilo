// The folders and ports that the core's code fixes, beside the settings by which src/arrangement.js
// places each program (ADR 0002): what another arrangement provides at the same paths, and keeps
// free on a loopback its programs share, since no setting moves them. compose/README.md names each,
// under What another arrangement sets, and a test holds the guide and compose.yaml's mounts to this
// list, and the ports to the code that listens on them.

const entries = (list) => Object.freeze(list.map((entry) => Object.freeze(entry)));

// Each folder by the path most of its programs take it at, with the programs that write it and those
// that only read it, each by its name in compose.yaml, and, under `at`, a program that takes it at
// another path, or at the folder a setting of src/arrangement.js names. Forgejo and Typesense are
// the vendors' programs, named where they write or read a folder of the core's.
export const FIXED_FOLDERS = entries([
  { folder: '/site', writes: ['develop'], reads: ['seed', 'builder', 'editors', 'visitors', 'preview', 'sources', 'backup', 'collect', 'trial'] },
  { folder: '/state', writes: ['seed'], reads: ['code', 'backup', 'collect'] },
  { folder: '/builder-secret', writes: ['seed'], reads: ['builder'], at: { builder: 'KONZILO_FOLDER_SECRET' } },
  { folder: '/preview-secret', writes: ['seed'], reads: ['preview'], at: { preview: 'KONZILO_FOLDER_SECRET' } },
  { folder: '/editors-secret', writes: ['seed'], reads: ['editors'], at: { editors: 'KONZILO_FOLDER_SECRET' } },
  { folder: '/purge-secret', writes: ['seed'], reads: ['purge'], at: { purge: 'KONZILO_FOLDER_SECRET' } },
  { folder: '/accounts-secret', writes: ['seed'], reads: ['accounts'], at: { accounts: 'KONZILO_FOLDER_SECRET' } },
  // Typesense takes its configuration where its own `--config` names it, `/secret` in Compose.
  { folder: '/typesense-secret', writes: ['seed'], reads: ['typesense'], at: { typesense: '/secret' } },
  // Where Compose mounts a container's secrets, and the seed and the last step before Forgejo starts
  // read theirs.
  { folder: '/run/secrets', writes: [], reads: ['seed', 'forgejo-secrets'] },
  { folder: '/control', writes: ['builder', 'editors', 'purge', 'backup', 'collect', 'trial'], reads: [], at: { trial: '/live/control' } },
  { folder: '/purge-control', writes: ['editors', 'purge'], reads: ['backup', 'collect'] },
  { folder: '/accounts-control', writes: ['editors', 'accounts'], reads: [] },
  { folder: '/sources-control', writes: ['editors', 'sources'], reads: [] },
  { folder: '/service-data', writes: ['editors', 'visitors', 'backup', 'collect', 'trial-data'], reads: [] },
  { folder: '/public', writes: ['builder'], reads: ['editors', 'visitors', 'backup', 'collect', 'web', 'trial'], at: { web: '/srv/site', trial: '/live/public' } },
  { folder: '/admin-config', writes: ['builder'], reads: ['web'], at: { web: '/srv/admin-config' } },
  { folder: '/search-route', writes: ['builder'], reads: ['editors', 'web'], at: { web: '/srv/search' } },
  { folder: '/share-releases', writes: ['builder'], reads: ['editors'] },
  { folder: '/thumbnails', writes: ['editors'], reads: [] },
  { folder: '/not-found-log', writes: ['web'], reads: ['editors'], at: { web: '/srv/not-found' } },
  { folder: '/not-found', writes: ['editors'], reads: [] },
  { folder: '/searches-log', writes: ['web'], reads: ['editors'], at: { web: '/srv/searches' } },
  { folder: '/searches', writes: ['editors'], reads: [] },
  { folder: '/backup-control', writes: ['purge', 'backup', 'collect'], reads: ['editors', 'web'], at: { web: '/srv/backup-control' } },
  { folder: '/backup-work', writes: ['backup', 'collect'], reads: [] },
  { folder: '/purges-made', writes: ['purge', 'backup', 'collect'], reads: [] },
  { folder: '/forgejo-data', writes: ['forgejo-init', 'forgejo-secrets', 'forgejo'], reads: ['backup', 'collect', 'trial-data'], at: { 'forgejo-init': '/var/lib/gitea', forgejo: '/var/lib/gitea' } },
  // The core's compose/forgejo/templates, which Forgejo's first start copies into Forgejo's own.
  { folder: '/konzilo/templates', writes: [], reads: ['forgejo-init'] },
  // The builder's work folder, KONZILO_FOLDER_WORK, which an update's trial copies the site from, and
  // the copy of the two databases its steps are proved on (ADR 0013).
  { folder: '/live/work', writes: [], reads: ['trial'] },
  { folder: '/trial-data', writes: ['trial-data', 'trial-forgejo'], reads: [], at: { 'trial-forgejo': '/var/lib/gitea' } },
  // Caddy's own, its certificates on a server among them, where the web server's image keeps it.
  { folder: '/data', writes: ['web'], reads: [] },
]);

// Each port a program listens on that no setting moves, beside the web server's hosts' own, with
// whether it listens on the loopback alone or on every address, the service's roles on
// `KONZILO_LISTEN`'s where it names one.
export const FIXED_PORTS = entries([
  { port: 4100, program: 'editors', loopback: false },
  { port: 4200, program: 'visitors', loopback: false },
  { port: 4000, program: 'preview', loopback: true },
  { port: 4001, program: 'preview', loopback: true },
  { port: 2081, program: 'web', loopback: true },
  { port: 2080, program: 'web', loopback: true },
  { port: 2082, program: 'web', loopback: false },
  { port: 3128, program: 'sources-proxy', loopback: false },
]);
