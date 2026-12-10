import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { readZip } from '@opencharacter/core/studio';
import { SaxesParser } from 'saxes';

export function docxText(bytes: Uint8Array, maxBytes: number): string {
  // readZip checks both declared and inflated bytes with fflate.
  const xml = readZip(bytes, { entries: 2000, bytes: maxBytes })['word/document.xml'];
  if (!xml) throw new Error(nodeMessages('docxBodyIsMissing'));
  const parts: string[] = [];
  const namespaces = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']);
  const parser = new SaxesParser({ xmlns: true });
  let inText = false;
  parser.on('doctype', () => { throw new Error(nodeMessages('docxBodyDtdIsUnsupported')); });
  parser.on('opentag', tag => {
    if (!namespaces.has(tag.uri)) return;
    if (tag.local === 't') inText = true;
    if (tag.local === 'tab') parts.push('\t');
    if (tag.local === 'br' || tag.local === 'cr') parts.push('\n');
  });
  parser.on('closetag', tag => {
    if (!namespaces.has(tag.uri)) return;
    if (tag.local === 't') inText = false;
    if (tag.local === 'p') parts.push('\n');
  });
  const append = (text: string) => { if (inText) parts.push(text); };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.write(new TextDecoder('utf-8', { fatal: true }).decode(xml)).close();
  return parts.join('').replace(/\n$/, '');
}
