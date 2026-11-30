// A PDF as the document library's form reads it at upload (ADR 0063): its page count, and its first
// page drawn as a picture, which the form makes the document's cover, converted as an uploaded image
// is (ADR 0022). PDF.js reads the file in a worker of its own (pdf-worker.js) and draws the page
// here, on a canvas no page shows. This module is imported when a PDF is chosen, so that the editor
// loads none of PDF.js before, and nowhere but in the document library's form.

import { getDocument, PDFWorker } from 'pdfjs-dist';

import { coverScale } from './upload.js';

// What the page is drawn on: an OffscreenCanvas where the browser has one.
function canvasOf(width, height) {
  if (typeof globalThis.OffscreenCanvas === 'function') return new globalThis.OffscreenCanvas(width, height);
  return Object.assign(document.createElement('canvas'), { width, height });
}

const pngOf = (canvas) => (typeof canvas.convertToBlob === 'function'
  ? canvas.convertToBlob({ type: 'image/png' })
  : new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the page could not be drawn'))), 'image/png')));

// The PDF `file`, read: { pages, picture }, `picture` its first page as a PNG named as the file is,
// drawn so that its longest side is `longestSide`, as an uploaded image's is at most, within what a
// browser's canvas takes. Throws where PDF.js cannot read it.
export async function readPdf(file, { longestSide }) {
  const port = new Worker(new URL('./pdf-worker.js', import.meta.url), { type: 'module' });
  let worker = null;
  let loading = null;
  try {
    worker = new PDFWorker({ port });
    // The admin host's policy refuses code made from text, which PDF.js otherwise tries for fonts.
    loading = getDocument({ data: new Uint8Array(await file.arrayBuffer()), worker, isEvalSupported: false, disableAutoFetch: true, disableFontFace: false });
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    const natural = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: coverScale(natural, longestSide) });
    const canvas = canvasOf(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
    const context = canvas.getContext('2d');
    // A page is drawn on white, as a reader shows it, where it paints no background of its own.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, canvas, viewport }).promise;
    const blob = await pngOf(canvas);
    const name = `${file.name.replace(/\.[^.]*$/, '') || 'document'}.png`;
    return { pages: pdf.numPages, picture: new File([blob], name, { type: 'image/png' }) };
  } finally {
    try {
      await loading?.destroy();
    } catch {
      // Gone already.
    }
    worker?.destroy();
    port.terminate();
  }
}
