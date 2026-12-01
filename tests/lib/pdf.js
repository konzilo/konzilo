// A PDF for a test, whole and valid, as a reader opens it: `pages` A4 pages, each filled with one
// colour, the first `first`, as `[red, green, blue]` from 0 to 1, the rest white with a grey band;
// and `size` bytes long where it is given, by a comment after its header that no reader reads.

export function pdfOf({ pages = 1, first = [0.2, 0.4, 0.8], width = 595, height = 842, size = null } = {}) {
  if (size !== null) {
    // The offset at the end grows by a digit or so with the padding, which the second pass takes off.
    let padding = 0;
    for (let pass = 0; pass < 3; pass += 1) {
      const made = pdfWith({ pages, first, width, height, padding: 'x'.repeat(padding) });
      if (made.length === size) return made;
      padding += size - made.length;
      if (padding < 0) throw new Error(`a PDF of ${pages} pages takes more than ${size} bytes`);
    }
    throw new Error(`no PDF of ${pages} pages is ${size} bytes long`);
  }
  return pdfWith({ pages, first, width, height, padding: null });
}

function pdfWith({ pages, first, width, height, padding }) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add(null);
  const tree = add(null);
  const kids = [];
  for (let at = 0; at < pages; at += 1) {
    const paint = at === 0 ? `${first.join(' ')} rg 0 0 ${width} ${height} re f` : `0.6 0.6 0.6 rg 0 ${height / 2 - 20} ${width} 40 re f`;
    const contents = add(`<< /Length ${Buffer.byteLength(paint)} >>\nstream\n${paint}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << >> /Contents ${contents} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(' ')}] /Count ${pages} >>`;

  let text = padding === null ? '%PDF-1.7\n' : `%PDF-1.7\n%${padding}\n`;
  const offsets = objects.map((body, at) => {
    const offset = Buffer.byteLength(text);
    text += `${at + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  text += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(text, 'latin1');
}
