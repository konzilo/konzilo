// Values from one process to another by a pipe between them, files among them, so that many megabytes
// are held once at either end: first how long the text is that comes next, in four bytes; then that text,
// JSON, which holds each value, and of bytes how many there are; then the bytes themselves.

/**
 * Writes `values`, each JSON, bytes or a map of files' bytes by their paths, to `stream`, and ends it,
 * unless `ends` is false, where more are to come.
 */
export async function handOver(stream, values, { ends = true } = {}) {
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
  const written = (write) => new Promise((done, failed) => {
    write((error) => (error ? failed(error) : done()));
  });
  // Each once the one before it has gone, which holds none of them twice.
  for (const piece of [size, about, ...pieces]) await written((done) => stream.write(piece, done));
  if (ends) await written((done) => stream.end(done));
}

/**
 * What handOver() writes to the other end of `stream`, one call of it at a time.
 * @returns {() => Promise<unknown[] | null>} Gives the next values, or null where the stream has ended;
 *   throws where it ends before all of them have come.
 */
export function comingFrom(stream) {
  const coming = stream[Symbol.asyncIterator]();
  let rest = Buffer.alloc(0);
  const more = async () => {
    while (rest.length === 0) {
      const { value, done } = await coming.next();
      if (done) return false;
      rest = value;
    }
    return true;
  };
  const next = async (size) => {
    const bytes = Buffer.allocUnsafeSlow(size);
    for (let at = 0; at < size;) {
      if (!await more()) throw new Error('it ended before all had come');
      const copied = rest.copy(bytes, at);
      at += copied;
      rest = rest.subarray(copied);
    }
    return bytes;
  };
  return async () => {
    if (!await more()) return null;
    const about = JSON.parse(await next((await next(4)).readUInt32LE(0)));
    const values = [];
    for (const { value, bytes, files } of about) {
      if (files !== undefined) {
        values.push(new Map());
        for (const [path, size] of files) values.at(-1).set(path, await next(size));
      } else values.push(bytes === undefined ? value : await next(bytes));
    }
    return values;
  };
}
