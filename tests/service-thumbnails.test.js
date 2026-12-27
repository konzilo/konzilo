// Small pictures of originals, with real sharp, against a stand-in for Forgejo: who gets one, what
// one is, and how seldom an original is fetched.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import sharp from 'sharp';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { thumbnails } from '../src/service/thumbnails.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';

describe('small pictures of originals', () => {
  let folder;
  let count = 0;
  let large;

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-thumbnails-${process.pid}-`));
    large = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } }).withExif({ IFD0: { Copyright: 'Someone', ImageDescription: 'A secret place' } }).jpeg().toBuffer();
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const running = async ({ originals = {}, down = false, moment = () => new Date(), ...more } = {}) => {
    const asked = [];
    const answerOf = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    const get = async (url, { headers }) => {
      const { pathname, search } = new URL(url);
      asked.push({ pathname, search, authorization: headers.authorization });
      if (down) throw new Error('nobody home');
      if (pathname === '/api/v1/repos/org/source') return answerOf({ permissions: { push: headers.authorization === 'token may-write' } });
      const contents = /\/contents\/media\/(.+)$/.exec(pathname);
      if (contents) {
        const name = decodeURIComponent(contents[1]);
        if (!Object.hasOwn(originals, name)) return Response.json({}, { status: 404 });
        const { sha, about = () => Response.json({ name, sha, type: 'file' }) } = originals[name];
        return about();
      }
      const media = /\/media\/media\/(.+)$/.exec(pathname);
      if (media) {
        const { bytes } = originals[decodeURIComponent(media[1])];
        return new Response(typeof bytes === 'function' ? bytes() : bytes);
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    const kept = join(folder, `kept-${(count += 1)}`);
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      control: buildControl(join(folder, `control-${count}`)),
      pictures: thumbnails({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', folder: kept, get, ...more }),
      get,
      now: moment,
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    return {
      asked,
      kept,
      address: (of) => `http://127.0.0.1:${server.address().port}/_konzilo/thumbnail?of=${encodeURIComponent(of)}`,
      picture: (of, headers = { authorization: 'token may-write' }, method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/_konzilo/thumbnail?of=${encodeURIComponent(of)}`, { headers, method }),
      close: () => new Promise((go) => {
        server.closeAllConnections();
        server.close(go);
      }),
    };
  };

  const withService = (options, work) => async () => {
    const one = await running(typeof options === 'function' ? options() : options);
    try {
      await work(one);
    } finally {
      await one.close();
    }
  };

  const photo = () => ({ originals: { 'a photo.jpg': { sha: 'abc123', bytes: large } } });

  test('go to whoever may write, and to nobody else', withService(photo, async ({ picture, asked }) => {
    assert.equal((await picture('a photo.jpg', {})).status, 401);
    assert.equal((await picture('a photo.jpg', { authorization: 'nonsense' })).status, 401);
    assert.equal((await picture('a photo.jpg', { authorization: 'token may-read' })).status, 401);
    assert.equal(asked.filter(({ pathname }) => pathname.includes('/media/')).length, 0, 'and no original is fetched for them');
    assert.equal((await picture('a photo.jpg')).status, 200);
    assert.equal((await picture('a photo.jpg', undefined, 'POST')).status, 405);
  }));

  test('are small, upright WebP without anything of the original\'s metadata, and hold no script', withService(photo, async ({ picture }) => {
    const answer = await picture('a photo.jpg');
    assert.equal(answer.headers.get('content-type'), 'image/webp');
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff');
    assert.match(answer.headers.get('content-security-policy'), /default-src 'none'; sandbox/);
    const bytes = Buffer.from(await answer.arrayBuffer());
    assert.ok(bytes.length < large.length / 2);
    const { width, height, format, exif } = await sharp(bytes).metadata();
    assert.deepEqual({ width, height, format, exif }, { width: 640, height: 427, format: 'webp', exif: undefined });
  }));

  test('are fetched from Forgejo with the service\'s own credential, and an original once', withService(photo, async ({ picture, asked, kept }) => {
    assert.equal((await picture('a photo.jpg')).status, 200);
    assert.equal((await picture('a photo.jpg')).status, 200);
    const fetched = asked.filter(({ pathname }) => pathname.endsWith('/media/media/a%20photo.jpg'));
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].authorization, 'token read-token');
    assert.deepEqual(readdirSync(kept), ['abc123.webp'], 'kept by the version of the file, and nothing half-written');
  }));

  test('are asked about in a browser\'s cache by version, private to the one who asked', withService(photo, async ({ picture }) => {
    const first = await picture('a photo.jpg');
    await first.arrayBuffer();
    assert.equal(first.headers.get('etag'), '"abc123"');
    assert.match(first.headers.get('cache-control'), /^private,/);
    assert.equal(first.headers.get('vary'), 'authorization');
    const second = await picture('a photo.jpg', { authorization: 'token may-write', 'if-none-match': '"abc123"' });
    assert.equal(second.status, 304);
    assert.equal((await second.arrayBuffer()).byteLength, 0);
  }));

  test('ask Forgejo about a person once for a whole page of them, and again after a moment', async () => {
    let moment = 1_000_000;
    const one = await running({ ...photo(), moment: () => new Date(moment) });
    try {
      const askedAbout = () => one.asked.filter(({ pathname }) => pathname === '/api/v1/repos/org/source').length;
      await one.picture('a photo.jpg');
      await one.picture('a photo.jpg');
      assert.equal(askedAbout(), 1);
      moment += 30_001;
      await one.picture('a photo.jpg');
      assert.equal(askedAbout(), 2);
    } finally {
      await one.close();
    }
  });

  test('are forgotten after a purge, which may have taken an original one is of, the folder kept as it may be a volume\'s own (ADR 0078)', async () => {
    const kept = join(folder, 'forgotten');
    mkdirSync(kept);
    writeFileSync(join(kept, 'abc123.webp'), 'a picture');
    thumbnails({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', folder: kept, get: async () => assert.fail('asked') }).forget();
    assert.deepEqual(readdirSync(kept), []);
    thumbnails({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', folder: join(folder, 'never-made'), get: async () => assert.fail('asked') }).forget();
  });

  // What a file opens to is not known by its size: this one is 300 kB, and takes some 300 MB.
  test('are none of a file that takes too much memory to open, which is said, and kept by the file\'s version', async () => {
    const heavy = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: '#336699' } }).png({ progressive: true }).toBuffer();
    const one = await running({ originals: { 'heavy.png': { sha: 'abc1', bytes: heavy }, 'a photo.jpg': { sha: 'abc123', bytes: large } }, limits: { memory: 200 } });
    const fetched = () => one.asked.filter(({ pathname }) => pathname.endsWith('/media/media/heavy.png')).length;
    try {
      assert.equal((await one.picture('heavy.png')).status, 413);
      assert.equal((await one.picture('heavy.png')).status, 413);
      assert.equal(fetched(), 1);
      assert.equal((await one.picture('a photo.jpg')).status, 200, 'the others are made');
      // A release may give it more, and tries it once.
      const [about] = readdirSync(one.kept).filter((name) => name.startsWith('abc1.'));
      writeFileSync(join(one.kept, about), '0.0.1');
      assert.equal((await one.picture('heavy.png')).status, 413);
      assert.equal(fetched(), 2);
    } finally {
      await one.close();
    }
  });

  test('are none of an image of more pixels than there is a limit for, which is said as of one too large', async () => {
    const wide = await sharp({ create: { width: 17_000, height: 17_000, channels: 3, background: '#336699' }, limitInputPixels: false }).png().toBuffer();
    const one = await running({ originals: { 'wide.png': { sha: 'abc2', bytes: wide } } });
    try {
      for (let times = 0; times < 2; times += 1) assert.equal((await one.picture('wide.png')).status, 413);
      assert.equal(one.asked.filter(({ pathname }) => pathname.endsWith('/media/media/wide.png')).length, 1);
    } finally {
      await one.close();
    }
  });

  // As Linux ends one where the service's memory runs out, which may be for what the service itself holds.
  test('are tried again of a file whose process the system ended, and no more once it has ended two', async () => {
    const one = await running({ originals: { 'a photo.jpg': { sha: 'abc4', bytes: large } } });
    const fetched = () => one.asked.filter(({ pathname }) => pathname.includes('/media/media/')).length;
    const processes = () => execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' }).split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter((found) => Number(found?.[2]) === process.pid && found[3].includes('apart/child.js'));
    const endedMeanwhile = async () => {
      let answer = null;
      const asking = one.picture('a photo.jpg').then((given) => (answer = given));
      while (answer === null) {
        for (const [, pid] of processes()) {
          try {
            process.kill(Number(pid), 'SIGKILL');
          } catch { /* It has ended by itself. */ }
        }
        await new Promise((go) => { setTimeout(go, 5); });
      }
      return (await asking).status;
    };
    try {
      assert.equal(await endedMeanwhile(), 413);
      assert.equal((await one.picture('a photo.jpg')).status, 200);
      one.asked.length = 0;
      rmSync(one.kept, { recursive: true });
      for (let times = 0; times < 2; times += 1) assert.equal(await endedMeanwhile(), 413);
      assert.equal((await one.picture('a photo.jpg')).status, 413);
      assert.equal(fetched(), 2);
    } finally {
      await one.close();
    }
  });

  test('are read no further than the largest original, whatever Forgejo sends', async () => {
    let sent = 0;
    const endless = new ReadableStream({ pull: (stream) => {
      sent += 1;
      stream.enqueue(new Uint8Array(1024 * 1024));
    } });
    const one = await running({ originals: { 'endless.jpg': { sha: 'abc3', bytes: endless } } });
    try {
      assert.equal((await one.picture('endless.jpg')).status, 413);
      assert.ok(sent < 40, `${sent} MB`);
    } finally {
      await one.close();
    }
  });

  // `text` followed by as much of `letter` as makes `size` bytes, made as it is asked for, and how much was.
  const streamed = (text, letter, size, given = { bytes: 0 }) => new ReadableStream({ pull: (stream) => {
    const piece = Buffer.alloc(Math.min(64 * 1024, size - given.bytes), letter);
    if (given.bytes === 0) piece.write(text);
    given.bytes += piece.length;
    stream.enqueue(new Uint8Array(piece.buffer, piece.byteOffset, piece.length));
    if (given.bytes === size) stream.close();
  } }, { highWaterMark: 0 });

  test('are held next to nothing of, however large and however many are asked for at once by whoever takes none', async () => {
    const MB = 1_000_000;
    const names = Array.from({ length: 24 }, (_, at) => `drawing-${at}.svg`);
    const drawing = () => streamed('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><!--', 'a', 12 * MB);
    const one = await running({ originals: Object.fromEntries(names.map((name, at) => [name, { sha: `5e${at + 10}`, bytes: drawing }])) });
    const before = process.memoryUsage().arrayBuffers;
    let most = 0;
    const timer = setInterval(() => (most = Math.max(most, process.memoryUsage().arrayBuffers - before)), 2);
    try {
      // Each has its answer's beginning, and reads no more of it.
      const waiting = await Promise.all(names.map((name) => new Promise((go, failed) => {
        httpGet(one.address(name), { agent: false, headers: { authorization: 'token may-write' } }, (answer) => go(answer.pause())).on('error', failed);
      })));
      assert.deepEqual([...new Set(waiting.map(({ statusCode, headers }) => `${statusCode} ${headers['content-length']}`))], [`200 ${12 * MB}`]);
      await wait(50);
      assert.ok(most < 100 * MB, `${Math.round(most / MB)} MB held`);
      const [first, ...others] = waiting;
      for (const answer of others) answer.destroy();
      let read = 0;
      for await (const piece of first) read += piece.length;
      assert.equal(read, 12 * MB);
      assert.equal((await one.picture(names[1])).status, 200, 'one that went away stops nothing');
    } finally {
      clearInterval(timer);
      await one.close();
    }
  });

  // An image that is not in Git LFS stands whole in what Forgejo says of it, after what is asked for.
  test('are asked about a few at a time, and an original is not read in what Forgejo says of it', async () => {
    const read = [];
    let asking = 0;
    let most = 0;
    const about = (sha) => async () => {
      asking += 1;
      most = Math.max(most, asking);
      await wait(10);
      asking -= 1;
      const given = { bytes: 0 };
      read.push(given);
      return new Response(streamed(`{"name":"a \\",\\"content\\":.jpg","sha":"${sha}","type":"file","encoding":"base64","content":"`, 'A', 12_000_000, given));
    };
    const names = Array.from({ length: 30 }, (_, at) => `photo-${at}.jpg`);
    const one = await running({ originals: Object.fromEntries(names.map((name, at) => [name, { sha: `ab${at + 10}`, bytes: large, about: about(`ab${at + 10}`) }])) });
    try {
      const answers = await Promise.all(names.map((name) => one.picture(name)));
      assert.deepEqual([...new Set(answers.map(({ status }) => status))], [200]);
      assert.ok(most <= 4, `${most} at once`);
      assert.ok(read.every(({ bytes }) => bytes < 1_000_000), JSON.stringify(read));
    } finally {
      await one.close();
    }
  });

  test('are none of a folder, whatever it holds', async () => {
    const entries = Response.json([{ name: 'a.jpg', sha: 'abc', type: 'file', content: null }]);
    const one = await running({ originals: { folder: { about: () => entries } } });
    try {
      assert.equal((await one.picture('folder')).status, 404);
    } finally {
      await one.close();
    }
  });

  test('give an SVG as itself', withService({ originals: { 'a.svg': { sha: 'def456', bytes: Buffer.from(SVG) } } }, async ({ picture }) => {
    const answer = await picture('a.svg');
    assert.equal(answer.headers.get('content-type'), 'image/svg+xml');
    assert.match(answer.headers.get('content-security-policy'), /sandbox/);
    assert.equal(await answer.text(), SVG);
  }));

  test('say why there is none, and keep nothing of it', withService({ originals: { 'a.gif': { sha: 'aaa', bytes: Buffer.from('GIF89a') }, 'b.jpg': { sha: 'bbb', bytes: Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2]) }, 'c.jpg': { sha: 'ccc', bytes: Buffer.alloc(30 * 1024 * 1024 + 1) } } }, async ({ picture, kept }) => {
    assert.equal((await picture('gone.jpg')).status, 404);
    assert.equal((await picture('a.gif')).status, 415);
    assert.equal((await picture('b.jpg')).status, 415, 'a file that only starts like an image');
    assert.equal((await picture('c.jpg')).status, 413);
    assert.equal(existsSync(kept), false);
  }));

  test('come from the media folder alone, however the name is written', withService(photo, async ({ picture, asked }) => {
    for (const name of ['../settings.json', '..', 'a/../../settings.json', '/etc/passwd', '']) assert.equal((await picture(name)).status, 400, name);
    assert.deepEqual(asked.filter(({ pathname }) => pathname !== '/api/v1/repos/org/source'), []);
  }));

  test('are none when nobody can make them', async () => {
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 't', control: buildControl(join(folder, 'control-none')), get: async () => ({ ok: true, json: async () => ({ permissions: { push: true } }) }) });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/_konzilo/thumbnail?of=a.jpg`, { headers: { authorization: 'token x' } });
    assert.equal(answer.status, 404);
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
  });
});
