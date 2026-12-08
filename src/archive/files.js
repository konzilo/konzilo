// A folder as a tar, and a tar as a folder: how an export takes what a volume holds, and an import
// puts it there, through a throwaway container's tar, read and written as a stream, so that neither
// holds a part in memory.

import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { pathFault } from './manifest.js';
import { END, fileHeaders, filePadding, folderHeaders, tarMembers } from './tar.js';

// Every file and folder below `folder`, each as { path, folder }, its path from `folder` joined by
// `/`, folders before what they hold, in the order of their names, but a folder `skip(path)` says
// to leave, with what it holds.
export async function* walk(folder, below = '', { skip = () => false } = {}) {
  const names = (await readdir(join(folder, below))).sort();
  for (const name of names) {
    const path = below === '' ? name : `${below}/${name}`;
    const found = await lstat(join(folder, path));
    if (found.isDirectory()) {
      if (skip(path)) continue;
      yield { path, folder: true };
      yield* walk(folder, path, { skip });
    } else if (found.isFile()) {
      yield { path, folder: false, size: found.size };
    } else {
      throw new Error(`${join(folder, path)} is neither a file nor a folder, and no volume is filled with it`);
    }
  }
}

// The tar of what `folder` holds, as chunks: each folder, empty ones among them, and each file, at
// its path from `folder`, as ustar and pax write them.
export async function* folderTar(folder, { mtime = Math.floor(Date.now() / 1000) } = {}) {
  for await (const entry of walk(folder)) {
    if (entry.folder) {
      yield* folderHeaders(entry.path, mtime);
      continue;
    }
    yield* fileHeaders(entry.path, entry.size, mtime);
    let size = 0;
    for await (const chunk of createReadStream(join(folder, entry.path))) {
      size += chunk.length;
      yield chunk;
    }
    if (size !== entry.size) throw new Error(`${join(folder, entry.path)} changed while it was read`);
    yield filePadding(size);
  }
  yield END;
}

// Unpacks the tar in `stream` into `into`, which it makes: its files, its folders and its hard
// links, each a copy of the file it names. A path outside the folder, a symbolic link, or any
// other kind of member is refused, since no volume an export reads holds one.
export async function extractTar(stream, into) {
  await mkdir(into, { recursive: true });
  for await (const member of tarMembers(stream)) {
    const path = member.path.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
    if (path === '' || path === '.') continue;
    if (pathFault(path) !== null) throw new Error(`The tar holds ${member.path}, outside the folder it fills`);
    const target = join(into, path);
    if (member.type === '5') {
      await mkdir(target, { recursive: true });
    } else if (member.type === '0') {
      await mkdir(dirname(target), { recursive: true });
      await pipeline(member.content, createWriteStream(target, { flags: 'wx' }));
    } else if (member.type === '1') {
      const link = member.link.replace(/^(?:\.\/)+/, '');
      if (pathFault(link) !== null) throw new Error(`The tar holds ${member.path}, a link outside the folder it fills`);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(into, link), target);
    } else {
      throw new Error(`The tar holds ${member.path}, of a kind no volume an export reads holds (${JSON.stringify(member.type)})`);
    }
  }
}
