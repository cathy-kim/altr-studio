import { isLocale, setLocale } from '@opencharacter/core/locale';
import { parentPort, workerData } from 'node:worker_threads';
import { docxText } from './docx.ts';
import { htmlText } from './html.ts';
import { pdfPages } from './pdf.ts';
import type { Extraction } from './extract.ts';

async function extract({ kind, bytes, maxPages, maxBytes }: Extraction) {
  switch (kind) {
    case 'pdf': return pdfPages(bytes, maxPages, maxBytes);
    case 'docx': return [docxText(bytes, maxBytes)];
    case 'link': return [htmlText(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))];
  }
}

if (isLocale(workerData.locale)) setLocale(workerData.locale);
parentPort?.postMessage(await extract(workerData));
