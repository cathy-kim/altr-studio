import type { Locale } from './settings.ts';

type Source = Node | string | Iterable<string> | Readonly<Record<string, string>>;

export function assertNoHangul(source: Source, locale: Locale): void {
  if (locale === 'ko') return;
  const failures: string[] = [];

  function inspect(text: string, location: string) {
    const match = /[\uac00-\ud7a3\u3130-\u318f]+/u.exec(text);
    if (match) failures.push(`${location}[${match.index}]: ${match[0]}`);
  }

  function visit(node: Node, path: string) {
    if (node.nodeType === 3) inspect(node.textContent ?? '', path);
    if (node.nodeType === 1) {
      const element = node as Element;
      if (['script', 'style', 'template'].includes(element.localName)) return;
      for (const attr of ['aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'aria-placeholder',
        'aria-braillelabel', 'aria-brailleroledescription', 'title', 'alt', 'placeholder', 'label']) {
        const value = element.getAttribute(attr);
        if (value) inspect(value, path + '@' + attr);
      }
      if (element.localName === 'input' || element.localName === 'textarea') {
        inspect((element as HTMLInputElement | HTMLTextAreaElement).value, path + '@value');
      }
      if (element.localName === 'option' && element.closest('datalist')) {
        const value = element.getAttribute('value');
        if (value) inspect(value, path + '@value');
      }
      if (element.shadowRoot) visit(element.shadowRoot, path + '/#shadow-root');
    }
    Array.from(node.childNodes).forEach((child, i) => visit(child, path + '/' + child.nodeName.toLowerCase() + '[' + (i + 1) + ']'));
  }

  if (typeof source === 'string') inspect(source, 'text');
  else if ('nodeType' in source && typeof source.nodeType === 'number') {
    const node = source as Node;
    visit(node, node.nodeName.toLowerCase());
  } else if (Symbol.iterator in source) {
    let i = 0;
    for (const text of source) inspect(text, 'strings[' + i++ + ']');
  } else {
    for (const [key, text] of Object.entries(source)) inspect(text, key);
  }
  if (failures.length) throw new Error(`Hangul in ${locale}:\n` + failures.join('\n'));
}
