// The seam the intake reaches images through, with the real sharp and SVGO: what an
// original is, by its first bytes, and the master it makes; and the strict check of an SVG,
// which refuses rather than cleans.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, test } from 'node:test';
import { optimize } from 'svgo';
import { imagesFrom, isWholeMaster, mastersAtOnce, namedOriginals, originalFacts, rasterLook, svgMaster } from '../src/intake/images.js';
import { svgFacts } from '../src/intake/svg.js';
import { isLosslessWebp } from '../src/format/originals.js';
import { CATALOGUES } from '../src/catalogues.js';
import { british } from '../src/refusals.js';
import { sharp } from './lib/images.js';

// A reason by its name, in British English, as the command line writes it.
const words = (key) => new RegExp(`^${CATALOGUES.en[`refusal.${key}`].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '[\\s\\S]*')}$`);
const picture = ({ width = 600, height = 400, format = 'jpeg', ...options } = {}) => sharp({ create: { width, height, channels: 3, background: '#a33' } })[format](options);

const png = await picture({ format: 'png' }).toBuffer();

// The chunk a WebP's image is in: `VP8L` lossless, `VP8 ` lossy.
const chunkOf = (bytes) => bytes.subarray(12, 16).toString('latin1');

describe('a raster original', () => {
  test('becomes a WebP named by its hash, measured as its master', async () => {
    const bytes = await picture().toBuffer();
    const facts = await originalFacts(bytes);
    assert.equal(facts.hash, createHash('sha256').update(bytes).digest('hex'));
    assert.equal(facts.extension, 'webp');
    assert.equal(facts.width, 600);
    const master = await sharp(facts.contents).metadata();
    assert.equal(master.format, 'webp');
    assert.equal(master.space, 'srgb');
  });

  test('gives the same bytes each time', async () => {
    const bytes = await picture({ format: 'png' }).toBuffer();
    const [one, two] = [await originalFacts(bytes), await originalFacts(bytes)];
    assert.ok(one.contents.equals(two.contents));
  });

  test('is scaled down only, to 2520 pixels on its longest side', async () => {
    const large = await originalFacts(await picture({ width: 3000, height: 1500 }).toBuffer());
    assert.deepEqual([large.width, large.height], [2520, 1260]);
    const small = await originalFacts(await picture({ width: 300, height: 200 }).toBuffer());
    assert.deepEqual([small.width, small.height], [300, 200]);
  });

  test('is looked at without its master, with the same said of it', async () => {
    const turned = await sharp({ create: { width: 4001, height: 2667, channels: 3, background: '#a33' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const sizes = [[3000, 1500], [2999, 1777], [7, 5000], [2520, 2520], [300, 200]];
    const moving = await sharp([png, await picture({ format: 'png' }).negate().toBuffer()], { join: { animated: true } }).webp().toBuffer();
    for (const bytes of [turned, ...await Promise.all(sizes.map(([width, height]) => picture({ width, height }).toBuffer())), moving, Buffer.from('no picture')]) {
      const { contents, ...said } = await originalFacts(bytes);
      assert.deepEqual(await rasterLook(bytes), said);
    }
  });

  test('is turned upright, and keeps no metadata', async () => {
    const bytes = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#a33' } }).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'Someone' } } }).toBuffer();
    const facts = await originalFacts(bytes);
    assert.deepEqual([facts.width, facts.height], [400, 600]);
    const master = await sharp(facts.contents).metadata();
    assert.equal(master.exif, undefined);
    assert.equal(master.orientation, undefined);
  });

  // The editor's mark of *Lossless compression* is the original's own encoding.
  test('is lossless where the original is a lossless WebP, and lossy otherwise, a PNG among them', async () => {
    const pixels = { width: 300, height: 200, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } };
    const lossless = await sharp({ create: pixels }).webp({ lossless: true }).toBuffer();
    const master = await originalFacts(lossless);
    assert.equal(chunkOf(master.contents), 'VP8L');
    const [kept, given] = await Promise.all([master.contents, lossless].map((bytes) => sharp(bytes).raw().toBuffer()));
    assert.ok(kept.equals(given), 'every pixel kept');
    for (const bytes of [await sharp({ create: pixels }).webp({ quality: 90 }).toBuffer(), await sharp({ create: pixels }).png().toBuffer()]) {
      assert.equal(chunkOf((await originalFacts(bytes)).contents), 'VP8 ');
    }
  });

  test('reads the mark behind an extended header too, as an image with a profile or transparency has it', async () => {
    const pixels = { width: 30, height: 20, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 0.5 } };
    const [lossless, lossy] = await Promise.all([{ lossless: true }, { quality: 90 }].map((options) => sharp({ create: pixels }).withIccProfile('srgb').webp(options).toBuffer()));
    assert.deepEqual([lossless, lossy].map(chunkOf), ['VP8X', 'VP8X']);
    assert.equal(isLosslessWebp(lossless), true);
    assert.equal(isLosslessWebp(lossy), false);
    assert.equal(isLosslessWebp(png), false);
    assert.equal(isLosslessWebp(lossless.subarray(0, 20)), false, 'nor a WebP cut short');
  });

  test('stops at a chunk whose size would not move the reading forward or runs past the end', () => {
    const riff = (...chunks) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), ...chunks]);
    assert.equal(isLosslessWebp(riff(Buffer.from('ABCD'), Buffer.from([0xf8, 0xff, 0xff, 0xff]))), false, 'a size with its top bit set');
    assert.equal(isLosslessWebp(riff(Buffer.from('ABCD'), Buffer.from([0xff, 0xff, 0xff, 0x7f]), Buffer.from('VP8L'))), false, 'a size past the end');
  });

  test('a master already made of it is left alone, by the hash in its name', async () => {
    const bytes = await picture().toBuffer();
    const digits = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    const existing = await sharp({ create: { width: 500, height: 300, channels: 3, background: '#3a3' } }).webp().toBuffer();
    const images = await imagesFrom([{ path: 'media/a.jpg', contents: bytes }], new Map([[`some-post-${digits}.webp`, existing]]));
    assert.ok(images('media/a.jpg').contents.equals(existing));
    assert.equal(images('media/gone.jpg'), null);
  });

  // The live preview's first run makes a master of every original a post names, which takes a
  // while one at a time on a site with many (ADR 0032).
  test('masters made several at a time are each the one made alone, and no more originals are read at once', async () => {
    let reading = 0;
    let most = 0;
    const originals = await Promise.all(['#a33', '#3a3', '#33a', '#aa3', '#3aa'].map(async (background, place) => {
      const bytes = await sharp({ create: { width: 300 + place, height: 200, channels: 3, background } }).png().toBuffer();
      return { path: `media/${place}.png`, contents: () => {
        reading += 1;
        most = Math.max(most, reading);
        setImmediate(() => {
          reading -= 1;
        });
        return bytes;
      } };
    }));
    const alone = await imagesFrom(originals);
    most = 0;
    const together = await imagesFrom(originals, new Map(), { atOnce: 3 });
    for (const { path } of originals) assert.ok(together(path).contents.equals(alone(path).contents), path);
    assert.ok(most > 1 && most <= 3, `read ${most} at once`);
  });

  // The live preview keeps each master as it is made, so that one stopped on the way makes only the
  // rest at its next start (ADR 0032).
  test('each master made is told of as it is made, whole, before another original is read, and one already there or refused is not', async () => {
    const given = Object.fromEntries(await Promise.all(['there', 'first', 'second'].map(async (name, place) => [name, await picture({ width: 310 + place, format: 'png' }).toBuffer()])));
    const met = [];
    const original = (path, bytes) => ({ path, contents: () => {
      met.push(`read ${path}`);
      return bytes;
    } });
    const there = await sharp(given.there).webp().toBuffer();
    const digits = createHash('sha256').update(given.there).digest('hex').slice(0, 10);
    const told = [];
    const images = await imagesFrom([
      original('media/there.png', given.there),
      original('media/first.png', given.first),
      original('media/moving.gif', Buffer.from('GIF89a')),
      original('media/drawing.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="4" height="4"/></svg>')),
      original('media/second.png', given.second),
    ], new Map([[`there-${digits}.webp`, there]]), { made: async (one) => {
      // Longer than reading the next original takes, were it not waited for.
      await new Promise((go) => setTimeout(go, 5));
      told.push(one);
      met.push(`made ${one.path}`);
    } });
    assert.deepEqual(met, ['read media/there.png', 'read media/first.png', 'made media/first.png', 'read media/moving.gif', 'read media/drawing.svg', 'made media/drawing.svg', 'read media/second.png', 'made media/second.png']);
    for (const { path, ...one } of told) {
      const { hash, extension, contents } = images(path);
      assert.deepEqual(one, { hash, extension, contents }, path);
    }
  });

  test('a master already there that is not whole is made again and told of, once, and one that is whole is not', async () => {
    const originals = {
      'media/raster.png': await picture({ width: 310, format: 'png' }).toBuffer(),
      'media/drawing.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><g><rect width="4" height="4"/><path d="M1 1h4"/></g></svg>'),
      'media/empty.svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="12"/>'),
    };
    const given = Object.entries(originals).map(([path, contents]) => ({ path, contents }));
    const run = async (masters) => {
      const told = [];
      const images = await imagesFrom(given, masters, { made: async ({ path }) => told.push(path) });
      return { told, images };
    };
    const first = await run(new Map());
    const whole = new Map(given.map(({ path }) => {
      const { hash, extension, contents } = first.images(path);
      return [path, [`a-${hash.slice(0, 10)}.${extension}`, contents]];
    }));
    assert.deepEqual((await run(new Map(whole.values()))).told, []);
    for (const [path, [name, contents]] of whole) {
      assert.equal(isWholeMaster(contents), true, path);
      for (const length of [0, 7, contents.length >> 1, contents.length - 1]) {
        const cut = contents.subarray(0, length);
        assert.equal(isWholeMaster(cut), false, `${path}, ${length} bytes`);
        const { told, images } = await run(new Map([...whole.values(), [name, cut]]));
        assert.deepEqual(told, [path], `${length} bytes`);
        assert.ok(images(path).contents.equals(contents), `${path}, ${length} bytes`);
      }
    }
  });

  // As many as the container has processors, each original, up to 30 MB, with its master and
  // sharp's work on it in a process of its own, given 160 MiB of the memory left beside the program's own
  // share, 896 MiB (ADR 0005): in the live preview's 1.5 GB four at most, and in the builder's 3 GB
  // thirteen.
  test('makes as many masters at once as the container has processors, as its memory holds them beside the program itself', () => {
    const GIB = 1024 ** 3;
    for (const memory of [1.5 * GIB, 3 * GIB]) {
      assert.equal(mastersAtOnce({ processors: 2, memory }), 2);
      assert.equal(mastersAtOnce({ processors: 4, memory }), 4);
    }
    assert.equal(mastersAtOnce({ processors: 8, memory: 1.5 * GIB }), 4);
    assert.equal(mastersAtOnce({ processors: 64, memory: 1.5 * GIB }), 4);
    assert.equal(mastersAtOnce({ processors: 8, memory: 3 * GIB }), 8);
    assert.equal(mastersAtOnce({ processors: 64, memory: 3 * GIB }), 13);
  });
});

describe('what is refused, saying what to do instead', () => {
  test('a moving image', async () => {
    const other = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#3a3' } }).png().toBuffer();
    const moving = await sharp([png, other], { join: { animated: true } }).webp().toBuffer();
    assert.match(british((await originalFacts(moving)).reason), words('image-moving'));
  });

  for (const [what, bytes] of [
    ['a GIF', Buffer.from('GIF89a')],
    ['a HEIC', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic')])],
    ['a TIFF', Buffer.from('II*\0')],
    ['a BMP', Buffer.from('BM6')],
    ['this file', Buffer.from('plain text')],
  ]) {
    test(`${what}, whatever its name says`, async () => {
      const reason = british((await originalFacts(bytes)).reason);
      assert.match(reason, words('image-kind'));
      assert.ok(reason.includes(what), reason);
    });
  }

  test('a file larger than 30 MB', async () => {
    assert.match(british((await originalFacts(Buffer.alloc(30 * 1024 * 1024 + 1))).reason), words('image-large'));
  });

  test('a pointer left where the image should be', async () => {
    assert.match(british((await originalFacts(Buffer.from('version https://git-lfs.github.com/spec/v1\noid sha256:abc\n'))).reason), words('image-pointer'));
  });

  test('a file that only starts as an image, and an image cut short or damaged, as not whole', async () => {
    assert.match(british((await originalFacts(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).reason), words('image-broken'));
    for (const format of ['jpeg', 'png', 'webp']) {
      const whole = await sharp({ create: { width: 900, height: 600, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).toFormat(format).toBuffer();
      const { reason } = await originalFacts(whole.subarray(0, whole.length >> 1));
      assert.match(british(reason), words('image-broken'), format);
    }
  });

  test('an image of more pixels than the site can open, by how many it has and may have', async () => {
    const vast = await sharp({ create: { width: 16_500, height: 16_500, channels: 3, background: '#357' }, limitInputPixels: false }).png().toBuffer();
    const { reason } = await originalFacts(vast);
    assert.equal(british(reason), 'this image has 273 megapixels, and the site takes 268 at most; save it with fewer pixels, and upload it again');
  });
});

describe('one file among a site\'s originals', { timeout: 120_000 }, () => {
  const svg = (inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${inner}</svg>`);
  // A drawing with a style for each of its many parts, which the optimiser compares one by one.
  const intricate = svg(`<style>${Array.from({ length: 9_000 }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: 9_000 }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}`);
  const whole = { path: 'media/whole.png', contents: () => png };

  // Whatever is wrong with one, the rest have their masters.
  const beside = async (path, contents, options = {}) => {
    const images = await imagesFrom([{ path, contents }, whole], new Map(), { atOnce: 2, ...options });
    assert.equal(images('media/whole.png').extension, 'webp');
    return images(path);
  };

  test('that is cut short is refused, and every other has its master', async () => {
    const photo = await sharp({ create: { width: 900, height: 600, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg().toBuffer();
    assert.match(british((await beside('media/cut.jpg', photo.subarray(0, 9_000))).reason), words('image-broken'));
  });

  test('that cannot be read at all is refused, and every other has its master', async () => {
    const { reason } = await beside('media/gone.jpg', () => {
      throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' });
    });
    assert.match(british(reason), words('image-broken'));
  });

  test('that takes the optimiser too long is refused, the program working on meanwhile', async () => {
    let turns = 0;
    const timer = setInterval(() => { turns += 1; }, 10);
    const start = performance.now();
    const { reason } = await beside('media/intricate.svg', intricate, { limits: { work: 2_000 } });
    clearInterval(timer);
    assert.match(british(reason), words('svg-heavy'));
    assert.ok(performance.now() - start < 15_000, `${Math.round(performance.now() - start)} ms`);
    assert.ok(turns > 50, `${turns} turns`);
  });

  test('that opens to more than there is room for is refused, and every other has its master', async () => {
    const photo = await sharp({ create: { width: 9_000, height: 6_000, channels: 3, background: '#357' } }).png({ progressive: true }).toBuffer();
    assert.match(british((await beside('media/vast.png', photo, { limits: { memory: 200 } })).reason), words('image-heavy'));
  });
});

describe('an SVG', () => {
  const svg = (inner, attributes = 'viewBox="0 0 10 10"') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attributes}>${inner}</svg>`);

  test('stays an SVG, optimised, with the same bytes each time', async () => {
    const bytes = svg('<!-- a comment --><rect   width="10" height="10"/>');
    const facts = await originalFacts(bytes);
    assert.equal(facts.extension, 'svg');
    assert.equal(facts.svg, true);
    assert.deepEqual([facts.width, facts.height], [10, 10]);
    assert.doesNotMatch(facts.contents.toString(), /a comment/);
    assert.ok(svgMaster(bytes.toString()).equals(facts.contents));
  });

  // As a drawing program saves one. Read a character at a time, it would take more than there is for one, and
  // what sharp reads a drawing by takes no such text of 10 MB unless it is told to.
  test('with a large photograph inside it is made within what there is for one, the photograph as it was', async () => {
    const photograph = await sharp({ create: { width: 2300, height: 1500, channels: 3, background: '#357', noise: { type: 'gaussian', mean: 120, sigma: 30 } } }).png().toBuffer();
    const drawing = (image) => svg(`<!-- a comment --><image width="2300" height="1500" xlink:href="data:image/png;base64,${image.toString('base64')}"/><use   href="#a"/>`, 'viewBox="0 0 2300 1500"');
    const bytes = drawing(photograph);
    assert.ok(bytes.length > 11_000_000, `${bytes.length} bytes`);
    const { reason, width, contents } = (await imagesFrom([{ path: 'media/a.svg', contents: bytes }]))('media/a.svg');
    assert.equal(reason && british(reason), undefined);
    assert.equal(width, 2300);
    // As the optimiser itself makes one of a small image, which it can read whole.
    const small = drawing(photograph.subarray(0, 60_000));
    assert.ok(svgMaster(small.toString()).equals(Buffer.from(optimize(small.toString(), { multipass: true }).data)));
    assert.ok(contents.includes(photograph.toString('base64')));
    assert.ok(contents.length < bytes.length);
  });

  test('is refused for what a photograph inside it hides, and one within what is no still image', () => {
    const inside = (data) => svg(`<image width="1" height="1" href="data:image/png;base64,${data}"/>`);
    const long = png.toString('base64') + 'A'.repeat(5_000);
    assert.equal(svgFacts(inside(long)).reason, undefined);
    assert.match(british(svgFacts(inside(`${long}*`)).reason), /outside the file/);
    assert.match(british(svgFacts(inside('A'.repeat(5_000))).reason), /outside the file/);
    assert.match(british(svgFacts(svg(`<style>a{background:url(data:image/png;base64,${long});}@import "https://elsewhere.example/a.css";</style>`)).reason), /@import/);
  });

  for (const [what, bytes] of [
    ['no reference', svg('<rect width="10" height="10"/>')],
    ['a reference inside', svg('<defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="1" height="1"/><use href="#g"/>')],
    ['a still image inside', svg(`<image width="1" height="1" href="data:image/png;base64,${png.toString('base64')}"/>`)],
    ['a width and a height for proportions', svg('<rect width="1" height="1"/>', 'width="10" height="10"')],
    ['its encoding declared', Buffer.from('<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')],
    ['an escape in its style that leads nowhere', svg('<style>.a\\:b{fill:url(#g)}</style><rect class="a:b" width="1" height="1"/>')],
    ['a very long path', svg(`<path d="M0 0${'L1.25 2.5'.repeat(50_000)}z"/>`)],
    ['a plain document type', Buffer.from('<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>')],
  ]) {
    test(`takes ${what}`, () => assert.equal(svgFacts(bytes).reason, undefined));
  }

  for (const [what, bytes, says] of [
    ['a script', svg('<script>alert(1)</script>'), /a script/],
    ['a script of another prefix', svg('<x:script xmlns:x="http://www.w3.org/2000/svg">alert(1)</x:script>'), /a script/],
    ['a javascript: address', svg('<a href="javascript:alert(1)"><rect/></a>'), /javascript/],
    ['an event handler', svg('<rect onclick="alert(1)"/>'), /event handler onclick/],
    ['a foreignObject', svg('<foreignObject/>'), /foreignObject/],
    ['an element of XHTML', svg('<div xmlns="http://www.w3.org/1999/xhtml"/>'), /XHTML/],
    ['a reference outside, in href', svg('<image href="https://example.com/a.png"/>'), /outside the file/],
    ['a reference outside, in xlink:href', svg('<use xlink:href="other.svg#a"/>'), /outside the file/],
    ['a reference outside, in src', svg('<rect src="https://example.com/"/>'), /outside the file/],
    ['a CSS url()', svg('<rect fill="url(https://example.com/a)"/>'), /outside the file/],
    ['a CSS url() in a style', svg('<style>rect { fill: url("a.svg#b"); }</style>'), /outside the file/],
    ['a CSS url() that nothing closes, which a browser reads to the end', svg('<rect fill="url(https://example.com/a"/>'), /outside the file/],
    ['an @import', svg('<style>@import "a.css";</style>'), /@import/],
    ['an image-set()', svg('<rect style="fill: image-set(\'a.png\' 1x)"/>'), /image-set/],
    ['a moving image inside', svg(`<image href="data:image/gif;base64,${Buffer.from('GIF89a').toString('base64')}"/>`), /outside the file/],
    ['an xml-stylesheet', Buffer.from('<?xml-stylesheet href="a.css"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>'), /stylesheet/],
    ['an internal subset', Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>'), /document type/],
    ['an unknown entity', svg('<text>&x;</text>'), /malformed/],
    ['an animation that sets a reference', svg('<a><animate attributeName="href" to="https://example.com/"/></a>'), /animation/],
    ['an animation that sets a handler', svg('<set attributeName="onclick" to="alert(1)"/>'), /animation/],
    ['no proportions', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'), /proportions/],
    ['malformed XML', Buffer.from('<svg viewBox="0 0 1 1"><rect></svg>'), /malformed/],
    ['another encoding declared', Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><svg viewBox="0 0 1 1"/>'), /encoding/],
    ['bytes that are no UTF-8', Buffer.concat([Buffer.from('<svg viewBox="0 0 1 1"><text>'), Buffer.from([0xff]), Buffer.from('</text></svg>')]), /UTF-8/],
    ['compression', gzipSync(svg('<rect/>')), /compression/],
    ['another root', Buffer.from('<html viewBox="0 0 1 1"/>'), /no <svg>/],
    ['an import with a comment in the middle of it', svg('<style>@imp<!-- -->ort "https://elsewhere.example/a.css";</style>'), /@import/],
    ['an import part of which is character data', svg('<style><![CDATA[@imp]]>ort "https://elsewhere.example/a.css";</style>'), /@import/],
    ['an import spelt with CSS\'s escapes', svg('<style>@\\69 mport "https://elsewhere.example/a.css";</style>'), /@import/],
    ['a CSS url() spelt so', svg('<rect fill="\\75\\000072l(https://example.com/a)"/>'), /outside the file/],
    ['an import far into a long style', svg(`<style>${'a{fill:red}'.repeat(20_000)}@import "https://elsewhere.example/a.css";</style>`), /@import/],
    ['a size that is no number', svg('<rect/>', 'viewBox="0 0 1.2.3 5"'), /proportions/],
    ['elements deeper than sharp reads', svg(`${'<g>'.repeat(200)}<rect/>${'</g>'.repeat(200)}`), /at more than 200 levels/],
    ['an element with a great many attributes', svg(`<g ${Array.from({ length: 1_001 }, (_, at) => `a${at}="1"`).join(' ')}/>`), /more than 1,000 attributes/],
  ]) {
    test(`refuses ${what}`, () => {
      const problem = british(svgFacts(bytes).reason);
      assert.match(problem ?? '', says);
      assert.match(problem, words('svg'));
    });
  }

  // A drawing of a few kilobytes is looked through at once, whatever stands in it.
  for (const [what, bytes] of [
    ['an address that nothing closes, before many spaces', svg(`<style>url(${' '.repeat(20_000)}</style>`)],
    ['many addresses that nothing closes', svg(`<g x="${'url('.repeat(100_000)}"/>`)],
    ['proportions of many digits that are none', svg('', `viewBox="0 0 ${'1'.repeat(20_000)} ${'1'.repeat(20_000)}x"`)],
    ['a width of many digits that is none', svg('', `width="${'1'.repeat(200_000)}x" height="1"`)],
    ['as many attributes on one element as the file has room for', svg(`<g ${Array.from({ length: 200_000 }, (_, at) => `a${at}="1"`).join(' ')}/>`)],
    ['a name space for each of its elements inside one another', svg(`${'<g xmlns:a="b">'.repeat(20_000)}${'</g>'.repeat(20_000)}`)],
    ['a great deal of text after its root', Buffer.concat([svg(''), Buffer.from('x'.repeat(5_000_000))])],
  ]) test(`with ${what} is looked through in no time`, { timeout: 5_000 }, () => {
    const start = performance.now();
    svgFacts(bytes);
    assert.ok(performance.now() - start < 1_000, `${Math.round(performance.now() - start)} ms`);
  });

  // The first tag of a drawing may hold a `>`, and what stands before it may look like one.
  test('has the size its own first tag says', async () => {
    const sizeOf = async (text) => {
      const { width, height } = await originalFacts(Buffer.from(text));
      return [width, height];
    };
    const opened = '<svg xmlns="http://www.w3.org/2000/svg"';
    assert.deepEqual(await sizeOf(`<!-- <svg width="5" height="7"> -->${opened} viewBox="0 0 90 40"><rect width="1" height="1"/></svg>`), [90, 40]);
    assert.deepEqual(await sizeOf(`${opened} aria-label="a > b" viewBox="0,0,90.5,40"><rect width="1" height="1"/></svg>`), [90.5, 40]);
    assert.deepEqual(await sizeOf(`${opened} width="30px" height="20"><rect width="1" height="1"/></svg>`), [30, 20]);
    assert.deepEqual(await sizeOf(`${opened} width="30" height="20" xmlns:tool="https://tool.example/" tool:width="4"><rect width="1" height="1"/></svg>`), [30, 20]);
    assert.deepEqual(await sizeOf(`${opened} viewBox="0 0 none 5" width="30" height="20"><rect width="1" height="1"/></svg>`), [30, 20]);
  });

  // What the site's build does with a drawing later, it has to be able to do, or no page of the site is built.
  test('that the site could not be built with is refused: its first tag too long to be measured, or nothing sharp can draw', async () => {
    const doubled = (levels) => `<defs><g id="a0"><rect width="4" height="4"/></g>${Array.from({ length: levels }, (_, at) => `<g id="a${at + 1}"><use href="#a${at}"/><use href="#a${at}" x="1"/></g>`).join('')}</defs><use href="#a${levels}"/>`;
    for (const [bytes, says] of [
      [svg('<rect width="4" height="4"/>', `viewBox="0 0 10 10" class="${'c '.repeat(700)}"`), /a first tag of more than 1,000 characters/],
      [svg('<rect width="4" height="4"/>', 'viewBox="0 0 0.2 0.2"'), /cannot be drawn/],
      [svg(doubled(25)), /cannot be drawn/],
    ]) assert.match(british((await originalFacts(bytes)).reason) ?? '', says);
    assert.equal((await originalFacts(svg(doubled(5)))).extension, 'svg');
    // Very wide, very high and very large ones are drawn, as a page shows them.
    for (const box of ['0 0 1200 2', '0 0 10 300', '0 0 21000 29700', '0 0 400000 300000']) assert.equal((await originalFacts(svg('<rect width="1" height="1"/>', `viewBox="${box}"`))).extension, 'svg', box);
  });

  // Whatever the optimiser makes of a style, the intake goes on: the SVG is optimised or refused.
  const optimisedOrRefused = (facts) => {
    if (facts.reason) assert.match(british(facts.reason), words('svg'));
    else assert.equal(facts.extension, 'svg');
  };

  for (const depth of [500, 1000, 5000]) {
    test(`with a selector nested ${depth} deep in its style is optimised or refused, and the intake goes on`, async () => {
      const selector = `${':not('.repeat(depth)}.a${')'.repeat(depth)}`;
      optimisedOrRefused(await originalFacts(svg(`<style>${selector} { fill: red; }</style><rect class="a" width="10" height="10"/>`)));
    });
  }

  test('with a structural delimiter escaped in a selector is optimised or refused, and lets no rule out of it', async () => {
    const facts = await originalFacts(svg('<style>.b:hover, .a\\7d rect\\7b fill\\3a red { fill: blue; } .a\\}rect\\{fill\\:red:hover { fill: blue; }</style><rect class="a}rect{fill:red" width="10" height="10"/><rect class="b" width="1" height="1"/>'));
    optimisedOrRefused(facts);
    const styles = [...(facts.contents?.toString() ?? '').matchAll(/<style>([\s\S]*?)<\/style>/g)].map(([, css]) => css.replace(/&quot;[^&]*&quot;|"[^"]*"/g, '""')).join('');
    assert.doesNotMatch(styles, /rect\{fill:red/);
  });

  test('is refused through the seam too, named by its first bytes', async () => {
    assert.match(british((await originalFacts(svg('<script>alert(1)</script>'))).reason), words('svg'));
    assert.match(british((await originalFacts(gzipSync(svg('<rect/>')))).reason), words('svg'));
  });
});

describe('which originals are read', () => {
  const originalsNamed = (...names) => names.map((name) => ({ path: `media/${name}`, contents: () => {
    throw new Error(`${name} was read`);
  } }));
  const paths = (found) => found.map(({ path }) => path);

  test('those a source file names, in whichever form it gives them', () => {
    const files = [
      { path: 'articles/a.md', contents: '---\nimage: {"src":"/media/featured.webp","alt":"A"}\n---\n\n![B](/media/in-body.webp)\n\n![C](<../media/with space.webp>)\n\n![D](/media/en%20bild.webp)\n\n![E](/media/par\\(1\\).webp)' },
      { path: 'settings.json', contents: '{"logo":{"src":"/media/logo.svg"}}' },
    ];
    const names = ['featured.webp', 'in-body.webp', 'with space.webp', 'en bild.webp', 'par(1).webp', 'logo.svg'];
    assert.deepEqual(paths(namedOriginals(originalsNamed(...names, 'unused.webp'), files)), names.map((name) => `media/${name}`));
  });

  test('not those only the image library names, which no post uses', () => {
    const files = [
      { path: 'image-library/a1.json', contents: '{"src":"/media/waiting.webp","alt":"A"}' },
      { path: 'articles/a.md', contents: '---\n---\n\n![B](/media/used.webp)' },
    ];
    assert.deepEqual(paths(namedOriginals(originalsNamed('waiting.webp', 'used.webp'), files)), ['media/used.webp']);
  });

  test('a document\'s cover where a post names the document, and not one no post names', () => {
    const files = [
      { path: 'document-library/d0c000000001.json', contents: '{"title":"Named","cover":{"src":"/media/named-cover.webp"}}' },
      { path: 'document-library/d0c000000002.json', contents: '{"title":"Unnamed","cover":{"src":"/media/unnamed-cover.webp"}}' },
      { path: 'reports/a.md', contents: '---\nfile: d0c000000001\n---\n' },
    ];
    assert.deepEqual(paths(namedOriginals(originalsNamed('named-cover.webp', 'unnamed-cover.webp'), files)), ['media/named-cover.webp']);
  });
});
