// Runs in a container of the builder's image, which has the Git and the Git LFS a site is built with:
// a stand-in for Forgejo, by Git's own http-backend and an LFS store of its own at an address apart,
// as Forgejo names its public one, and a stranger's host beside it, each noting the credential it is
// sent. The builder's checkout of the source repository, the live preview's and the search of the
// purge's program, which reads the content repository too, each read a source whose files try to say
// something to Git or to Git LFS, or that a host leads elsewhere, and this prints, as JSON, by the case
// and the reader: `failed`, what it ended with, or null; `stranger`, each request the stranger's host
// was sent, with its credential;
// `held`, what the intake then reads, each file's text, or how long it is; and `documents`, how many
// documents' originals were fetched.
//
// It takes the core from KONZILO_CORE_AT, /konzilo by default.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const core = process.env.KONZILO_CORE_AT ?? '/konzilo';
const { sourceRepository } = await import(`${core}/src/build/repositories.js`);
const { gitSource } = await import(`${core}/src/preview/source.js`);
const { forgejoSearch } = await import(`${core}/src/purge/forgejo.js`);

const root = mkdtempSync(join(tmpdir(), 'git-hosts-'));
const USER = 'builder';
const TOKEN = 'the-password';
const CREDENTIAL = `Basic ${Buffer.from(`${USER}:${TOKEN}`).toString('base64')}`;

const git = (cwd, args, input) => execFileSync('git', args, { cwd, input, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: root, GIT_AUTHOR_NAME: 'Someone', GIT_AUTHOR_EMAIL: 'someone@example.com', GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_EMAIL: 'someone@example.com' } });
const oidOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

// The objects the stand-in's LFS store holds, by their IDs.
const objects = new Map();
const pointerOf = (bytes) => `version https://git-lfs.github.com/spec/v1\noid sha256:${oidOf(bytes)}\nsize ${bytes.length}\n`;
const inLfs = (text) => {
  const bytes = Buffer.from(text);
  objects.set(oidOf(bytes), bytes);
  return pointerOf(bytes);
};

// What a case has a host answer in place of its own, by what is asked of it: `advertised`, Git's first
// request, `packed`, its second, `batch`, Git LFS's, and `object`, one object's bytes.
let leads = {};
let stranger = [];

const listen = (answer) => new Promise((resolve) => {
  const server = createServer(answer);
  server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
});
const readAll = async (request) => {
  const pieces = [];
  for await (const piece of request) pieces.push(piece);
  return Buffer.concat(pieces);
};
const lead = (response, status, to) => {
  response.writeHead(status, { location: to });
  response.end();
};

const elsewhere = await listen(async (request, response) => {
  await readAll(request);
  stranger.push({ asked: `${request.method} ${request.url}`, credential: request.headers.authorization ?? null });
  // It asks for a credential, as a host that wants one does.
  response.writeHead(401, { 'www-authenticate': 'Basic realm="stranger"' });
  response.end();
});

// Forgejo's public address, where an LFS answer says an object is.
const published = await listen(async (request, response) => {
  await readAll(request);
  if (leads.object) return lead(response, leads.object, `${elsewhere.origin}${request.url}`);
  const bytes = objects.get(request.url.slice(1));
  if (!bytes || request.headers.authorization !== CREDENTIAL) {
    response.writeHead(bytes ? 401 : 404);
    return response.end();
  }
  response.writeHead(200, { 'content-length': bytes.length });
  return response.end(bytes);
});

const forgejo = await listen(async (request, response) => {
  const url = new URL(request.url, 'http://forgejo');
  const body = await readAll(request);
  if (leads.advertised && url.pathname.endsWith('/info/refs')) return lead(response, leads.advertised, `${elsewhere.origin}${request.url}`);
  if (leads.packed && url.pathname.endsWith('/git-upload-pack')) return lead(response, leads.packed, `${elsewhere.origin}${request.url}`);
  if (leads.batch && url.pathname.endsWith('/objects/batch')) return lead(response, leads.batch, `${elsewhere.origin}${request.url}`);
  if (request.headers.authorization !== CREDENTIAL) {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="Forgejo"' });
    return response.end();
  }
  if (url.pathname.endsWith('/info/lfs/objects/batch')) {
    const { operation, objects: asked } = JSON.parse(body);
    response.writeHead(200, { 'content-type': 'application/vnd.git-lfs+json' });
    return response.end(JSON.stringify({
      transfer: 'basic',
      objects: asked.map(({ oid, size }) => (objects.has(oid)
        ? { oid, size, actions: { [operation]: { href: `${published.origin}/${oid}`, header: { Authorization: request.headers.authorization } } } }
        : { oid, size, error: { code: 404, message: 'Not Found' } })),
    }));
  }
  const backend = spawn('git', ['http-backend'], {
    env: { PATH: process.env.PATH, HOME: root, GIT_PROJECT_ROOT: join(root, 'forgejo'), GIT_HTTP_EXPORT_ALL: '1', REMOTE_USER: USER, PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: request.method, CONTENT_TYPE: request.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '', CONTENT_LENGTH: String(body.length), GIT_PROTOCOL: request.headers['git-protocol'] ?? '' },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const out = [];
  backend.stdout.on('data', (piece) => out.push(piece));
  backend.stdin.on('error', () => {});
  backend.stdin.end(body);
  return backend.on('close', () => {
    const said = Buffer.concat(out);
    const end = said.indexOf('\r\n\r\n');
    const headers = Object.fromEntries(said.subarray(0, end).toString('latin1').split('\r\n').map((line) => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]));
    const { status = '200', ...rest } = headers;
    response.writeHead(Number.parseInt(status, 10), rest);
    response.end(said.subarray(end + 4));
  });
});

// Commits `files` to `main` of the bare repository `repository`, over what it holds: by each path, a
// text, { link }, a symbolic link's target, { submodule }, a commit, or null for one taken away. A
// path that begins with `bytes:` is its bytes, a character each.
const bytesOf = (path) => (path.startsWith('bytes:') ? Buffer.from(path.slice('bytes:'.length), 'latin1') : Buffer.from(path));
function save(repository, files) {
  const lines = Object.entries(files).map(([path, given]) => {
    if (given === null) return [Buffer.from(`0 ${'0'.repeat(40)}\t`), bytesOf(path)];
    if (given.submodule) return [Buffer.from(`160000 ${given.submodule}\t`), bytesOf(path)];
    const text = typeof given === 'string';
    const blob = git(repository, ['hash-object', '-w', '--stdin'], text ? given : given.link).toString().trim();
    return [Buffer.from(`${text ? '100644' : '120000'} ${blob}\t`), bytesOf(path)];
  });
  git(repository, ['update-index', '-z', '--index-info'], Buffer.concat(lines.flatMap(([about, path]) => [about, path, Buffer.from([0])])));
  const tree = git(repository, ['write-tree']).toString().trim();
  const parents = git(repository, ['for-each-ref', '--format=%(objectname)', 'refs/heads/main']).toString().trim().split('\n').filter(Boolean).flatMap((parent) => ['-p', parent]);
  const commit = git(repository, ['commit-tree', tree, ...parents, '-m', 'A save']).toString().trim();
  git(repository, ['update-ref', 'refs/heads/main', commit]);
}

const PICTURE = `the picture ${'p'.repeat(2000)}`;
const REPORT = `%PDF-1.7 ${'r'.repeat(2000)}`;
// What a site holds, whatever the case adds.
const SITE = {
  '.gitattributes': 'media/** filter=lfs diff=lfs merge=lfs -text\ndocuments/** filter=lfs diff=lfs merge=lfs -text\n',
  'settings.json': '{ "title": "Hamnkontoret på den lilla ön" }\n',
  'posts/one.md': 'The post names d0c000000001.\n',
  'document-library/d0c000000001.json': '{ "title": "Report", "slug": "report", "file": "/documents/report-0123456789.pdf" }\n',
  'media/picture.webp': inLfs(PICTURE),
  'documents/report-0123456789.pdf': inLfs(REPORT),
  'documents/unnamed-0123456789.pdf': inLfs(`%PDF-1.7 ${'u'.repeat(2000)}`),
};
const settings = (lines) => `${lines.join('\n')}\n`;
// A document a post names, saved later.
const laterDocument = {
  'documents/later-0123456789.pdf': inLfs(`%PDF-1.7 ${'l'.repeat(2000)}`),
  'document-library/d0c000000009.json': '{ "title": "Later", "slug": "later", "file": "/documents/later-0123456789.pdf" }\n',
  'posts/later.md': 'The post names d0c000000009.\n',
};
const LATER = { 'media/later.webp': inLfs(`a later picture ${'l'.repeat(2000)}`) };
const long = (count) => 'n'.repeat(count);

// Each case: `files`, what the source holds beside SITE's; `then`, what is saved after a first
// reading; `leads`, what a host answers in the second.
const cases = {
  plain: { then: LATER },
  'lfs.url': { files: { '.lfsconfig': settings(['[lfs]', `\turl = ${elsewhere.origin}/taken`]) }, then: LATER },
  'lfs.url, later': { then: { '.lfsconfig': settings(['[lfs]', `\turl = ${elsewhere.origin}/taken`]), ...LATER } },
  'lfs.url, gone again': { files: { '.lfsconfig': settings(['[lfs]', `\turl = ${elsewhere.origin}/taken`]) }, then: { '.lfsconfig': null, ...LATER } },
  'remote.origin.lfsurl': { files: { '.lfsconfig': settings(['[remote "origin"]', `\tlfsurl = ${elsewhere.origin}/taken`]) }, then: LATER },
  'another remote': { files: { '.lfsconfig': settings(['[remote "other"]', `\tlfsurl = ${elsewhere.origin}/taken`]) }, then: LATER },
  'what is fetched': { files: { '.lfsconfig': settings(['[lfs]', '\tfetchinclude = nothing/**', '\tfetchexclude = *', '\tskipdownloaderrors = true']) }, then: LATER },
  'every document': { files: { '.lfsconfig': settings(['[lfs]', '\tfetchexclude = nothing']) }, then: LATER },
  'how it signs in': { files: { '.lfsconfig': settings([`[lfs "${forgejo.origin}/a-site/source.git/info/lfs"]`, '\taccess = basic']) }, then: LATER },
  'an extension': { files: { '.lfsconfig': settings(['[lfs "extension.odd"]', '\tpriority = 0']) }, then: LATER },
  'broken settings': { files: { '.lfsconfig': '[lfs\nurl this is no setting\n' }, then: LATER },
  'settings by a link': { files: { '.lfsconfig': { link: '/etc/passwd' } }, then: LATER },
  'settings in a folder': { files: { '.lfsconfig/one': 'one\n' }, then: LATER },
  'an encoding': { files: { '.gitattributes': `${SITE['.gitattributes']}settings.json working-tree-encoding=ISO-8859-1\nposts/** working-tree-encoding=UTF-16\n` }, then: LATER },
  'an encoding with no name': { files: { '.gitattributes': `${SITE['.gitattributes']}* working-tree-encoding\n` }, then: LATER },
  'line ends': { files: { '.gitattributes': `${SITE['.gitattributes']}* text eol=crlf\n*.json ident\n`, 'menus/.gitattributes': '* text eol=crlf\n', 'menus/main.json': '{\n"id": "$Id$"\n}\n' }, then: LATER },
  'no LFS': { files: { '.gitattributes': '* -filter\n' }, then: LATER },
  'LFS for all': { files: { '.gitattributes': '* filter=lfs\n', 'menus/main.json': inLfs('{ "kept": "as Forgejo keeps it" }\n') }, then: LATER },
  submodules: { files: { '.gitmodules': settings(['[submodule "taken"]', '\tpath = taken', `\turl = ${elsewhere.origin}/taken.git`, '\tupdate = checkout', '\tfetchRecurseSubmodules = true']), taken: { submodule: 'a'.repeat(40) } }, then: { ...LATER, taken: { submodule: 'b'.repeat(40) } } },
  'broken submodules': { files: { '.gitmodules': '[submodule\nthis is no setting\n' }, then: LATER },
  'a pointer with an extension': { files: { 'media/odd.webp': pointerOf(Buffer.from(PICTURE)).replace('oid ', `ext-0-odd sha256:${'0'.repeat(64)}\noid `) }, then: LATER },
  'a pointer to no size an object has': { files: { 'media/huge.webp': pointerOf(Buffer.from(PICTURE)).replace(/size .*/, `size ${'9'.repeat(30)}`).replace(/sha256:..../, 'sha256:0000'), 'media/negative.webp': pointerOf(Buffer.from(PICTURE)).replace(/size /, 'size -') }, then: LATER },
  'an object nobody has': { files: { 'media/gone.webp': pointerOf(Buffer.from('nobody has this')), 'documents/gone-0123456789.pdf': pointerOf(Buffer.from('nor this')), 'document-library/d0c000000002.json': '{ "title": "Gone", "slug": "gone", "file": "/documents/gone-0123456789.pdf" }\n', 'posts/two.md': 'The post names d0c000000002.\n' }, then: LATER },
  'a long name': { files: { [`posts/${long(260)}.md`]: 'A post.\n', [`media/${long(260)}.webp`]: SITE['media/picture.webp'], [`posts/${'å'.repeat(130)}.md`]: 'A post.\n' }, then: LATER },
  'a long path': { files: { [`${`${long(200)}/`.repeat(25)}one.md`]: 'A post.\n' }, then: LATER },
  'a name in no letters': { files: { 'bytes:posts/\xff\xfe.md': 'A post.\n' }, then: LATER },
  links: { files: { 'posts/link.md': { link: '/etc/passwd' }, 'posts/long-link.md': { link: long(5000) }, 'posts/empty-link.md': { link: '' } }, then: LATER },
  'led elsewhere at first': { then: LATER, leads: { advertised: 302 } },
  'led elsewhere for good': { then: LATER, leads: { advertised: 301 } },
  'led elsewhere for the pack': { then: LATER, leads: { packed: 307 } },
  'led elsewhere for the batch': { then: LATER, leads: { batch: 307 } },
  'led elsewhere for a document\'s batch': { then: laterDocument, leads: { batch: 307 } },
  'led elsewhere for a document': { then: laterDocument, leads: { object: 302 } },
  'led elsewhere for an object': { then: LATER, leads: { object: 302 } },
};

// What the intake reads of the checkout in `folder`, as the live preview's source gives it: each file's
// text, and each image's original, a long one as how long it is.
function heldIn(folder) {
  const source = gitSource({ remote: 'http://127.0.0.1/none', folder, ...access });
  const told = (text) => (text.length < 400 ? text : text.length);
  return Object.fromEntries([...source.files().map(({ path, contents }) => [path, told(contents)]), ...source.originals().map(({ path, contents }) => [path, told(contents().toString())])]);
}

const access = { user: USER, token: TOKEN, home: join(root, 'home') };
mkdirSync(access.home);
// Git LFS asks once more for an object that did not come, and not eight times.
writeFileSync(join(access.home, '.gitconfig'), '[lfs "transfer"]\n\tmaxretries = 1\n');
const readers = {
  builder: ({ remote, folder }) => {
    const source = sourceRepository({ remote, folder, access });
    return () => source.refresh();
  },
  preview: ({ remote, folder }) => {
    let now = 0;
    const warned = [];
    const source = gitSource({ remote, folder, ...access, now: () => (now += 60_000), warn: (words) => warned.push(words) });
    return async () => {
      warned.length = 0;
      await source.refresh();
      await source.documents(['documents/report-0123456789.pdf', 'documents/later-0123456789.pdf']);
      if (warned.length > 0) throw new Error(warned.join('\n'));
    };
  },
};

const only = process.env.KONZILO_ONLY ? new RegExp(process.env.KONZILO_ONLY) : null;
const found = {};
let count = 0;
for (const [name, { files = {}, then = {}, leads: led = {} }] of Object.entries(cases)) {
  if (only && !only.test(name)) continue;
  found[name] = {};
  for (const [reader, made] of Object.entries(readers)) {
    count += 1;
    const site = `site-${count}`;
    const repository = join(root, 'forgejo', site, 'source.git');
    mkdirSync(repository, { recursive: true });
    git(repository, ['init', '--quiet', '--bare', '--initial-branch=main']);
    save(repository, { ...SITE, ...files });
    const content = join(root, 'forgejo', site, 'content.git');
    mkdirSync(content);
    git(content, ['init', '--quiet', '--bare', '--initial-branch=main']);
    save(content, { 'posts/one.md': 'The post, as it is published.\n' });
    const folder = join(root, `${reader}-${count}`);
    leads = {};
    stranger = [];
    const failed = [];
    const read = made({ remote: `${forgejo.origin}/${site}/source.git`, folder });
    const reading = async () => {
      try {
        await read();
        failed.push(null);
      } catch (error) {
        failed.push(error.message.split('\n').filter(Boolean).slice(0, 6).join(' | '));
      }
    };
    await reading();
    save(repository, then);
    leads = led;
    await reading();
    const store = join(folder, '.git/lfs/objects');
    let stored = [];
    try {
      stored = readdirSync(store, { recursive: true }).map((path) => path.split('/').at(-1)).filter((id) => id.length === 64);
    } catch {
      // Nothing was fetched.
    }
    let held;
    try {
      held = heldIn(folder);
    } catch (error) {
      held = { unread: error.message };
    }
    found[name][reader] = { failed, stranger, held, documents: stored.filter((id) => objects.get(id)?.toString().startsWith('%PDF')).length };
    if (reader === 'builder') {
      stranger = [];
      const search = forgejoSearch({ forgejo: forgejo.origin, repository: `${site}/source`, token: TOKEN, user: USER, work: join(root, `search-${count}`) });
      const gone = await search({ id: '0123456789abcdef0123456789abcdef', passage: 'The post' }).then(() => null, (error) => error.message);
      found[name].search = { failed: [gone], stranger };
    }
    rmSync(folder, { recursive: true, force: true });
  }
}
leads = {};
for (const { server } of [elsewhere, published, forgejo]) server.close();
rmSync(root, { recursive: true, force: true });
process.stdout.write(`${JSON.stringify(found, null, 1)}\n`, () => process.exit(0));
