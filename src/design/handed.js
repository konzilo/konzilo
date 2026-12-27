// Values from one process to another by a pipe between them, files among them, so that a design of many
// megabytes is held once at either end: first how long the text is that comes next, in four bytes; then
// that text, JSON, which holds each value, and of bytes how many there are; then the bytes themselves.

import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Writes `values`, each JSON, bytes or a map of files' bytes by their paths, to `stream`, and ends it. */
export async function handOver(stream, values) {
  const pieces = [];
  const sized = (bytes) => {
    pieces.push(bytes);
    return bytes.length;
  };
  const about = Buffer.from(JSON.stringify(values.map((value) => {
    if (Buffer.isBuffer(value)) return { bytes: sized(value) };
    if (value instanceof Map) return { files: [...value].map(([path, bytes]) => [path, sized(bytes)]) };
    return { value };
  })));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(about.length);
  await pipeline(Readable.from([size, about, ...pieces]), stream);
}

/** What handOver() wrote to the other end of `stream`; throws where it ends before all has come. */
export async function handedOver(stream) {
  const coming = stream[Symbol.asyncIterator]();
  let rest = Buffer.alloc(0);
  const next = async (size) => {
    const bytes = Buffer.allocUnsafeSlow(size);
    for (let at = 0; at < size;) {
      if (rest.length === 0) {
        const { value, done } = await coming.next();
        if (done) throw new Error('it ended before all had come');
        rest = value;
      }
      const copied = rest.copy(bytes, at);
      at += copied;
      rest = rest.subarray(copied);
    }
    return bytes;
  };
  const about = JSON.parse(await next((await next(4)).readUInt32LE(0)));
  const values = [];
  for (const { value, bytes, files } of about) {
    if (files !== undefined) {
      values.push(new Map());
      for (const [path, size] of files) values.at(-1).set(path, await next(size));
    } else values.push(bytes === undefined ? value : await next(bytes));
  }
  return values;
}
