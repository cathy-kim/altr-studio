function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (original, key: string) => {
    if (key[0] !== '#') return named[key] ?? original;
    const hex = key[1]?.toLowerCase() === 'x';
    const n = parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
    return n <= 0x10ffff ? String.fromCodePoint(n) : original;
  });
}

export function htmlText(bytes: Buffer): string {
  const parts: string[] = [];
  let hidden = '';
  const html = bytes.toString('utf8');
  const tokens = /<[^<>]*>|<|[^<]+/g;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(html))) {
    if (html.startsWith('<!--', match.index)) {
      const end = html.indexOf('-->', match.index + 4);
      if (end < 0) break;
      tokens.lastIndex = end + 3;
      continue;
    }
    const token = match[0];
    if (token[0] !== '<') { if (!hidden) parts.push(decodeEntities(token)); continue; }
    const tag = /^<(\/?)([\w-]+)/.exec(token.toLowerCase());
    const name = tag?.[2];
    if (hidden) { if (tag?.[1] && name === hidden) hidden = ''; }
    else if (!tag?.[1] && (name === 'script' || name === 'style' || name === 'head')) hidden = name;
    else if (name && ['br', 'p', 'div', 'li', 'h1', 'h2', 'tr', 'td'].includes(name)) parts.push(' ');
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}
