import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { getDocumentProxy } from 'unpdf';

export async function pdfPages(bytes: Uint8Array, maxPages: number, maxBytes: number): Promise<string[]> {
  const doc = await getDocumentProxy(bytes, { useSystemFonts: false, verbosity: 0 });
  if (doc.numPages > maxPages) throw new Error(nodeMessages('pdfPageLimitExceeded'));
  const pages = [];
  let size = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const parts = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      size += Buffer.byteLength(item.str) + 1;
      if (size > maxBytes) throw new Error(nodeMessages('pdfTextLimitExceeded'));
      parts.push(item.str + (item.hasEOL ? '\n' : ' '));
    }
    pages.push(parts.join('').trim());
    page.cleanup();
  }
  return pages;
}
