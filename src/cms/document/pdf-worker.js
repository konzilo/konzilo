// PDF.js's own worker, in which it reads a PDF, so that the page stays alive while a report of a
// hundred megabytes is parsed (pdf.js). Its module sets itself up as a worker when it loads in one.

import 'pdfjs-dist/build/pdf.worker.mjs';
