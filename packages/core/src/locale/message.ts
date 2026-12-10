import type { Locale } from './settings.ts';

export type MessageParams = Record<string, string | number | boolean | Date>;
type Part = string | { name: string } | { pound: true } | { name: string; offset: number; branches: Map<string, Part[]> };

export function compileMessage(source: string) {
  let index = 0;
  function fail(): never { throw new SyntaxError(`Invalid ICU message at ${index}: ${source}`); }

  function take(pattern: RegExp): string | undefined {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) return undefined;
    index = pattern.lastIndex;
    return match[0].trim();
  }

  function argument(): Part {
    index++;
    const name = take(/\s*[\w.-]+\s*/y) ?? fail();
    if (take(/}/y)) return { name };
    if (!take(/,\s*plural\s*,\s*/y)) fail();
    const offset = take(/offset:\s*\d+\s*/y)?.split(':')[1] ?? 0;
    const branches = new Map<string, Part[]>();
    while (source[index] !== '}') {
      const token = take(/(?:=-?\d+(?:\.\d+)?|zero|one|two|few|many|other)\s*/y) ?? fail();
      const selector = token.startsWith('=') ? '=' + Number(token.slice(1)) : token;
      if (!take(/{/y) || branches.has(selector)) fail();
      branches.set(selector, sequence(true));
      take(/\s*/y);
    }
    index++;
    if (!branches.has('other')) fail();
    return { name, offset: Number(offset), branches };
  }

  function sequence(inPlural: boolean): Part[] {
    const parts: Part[] = [];
    while (index < source.length) {
      const c = source[index]!;
      if (c === '}') {
        if (!inPlural) fail();
        index++;
        return parts;
      }
      if (c === '{') parts.push(argument());
      else if (c === '#' && inPlural) { parts.push({ pound: true }); index++; }
      else if (c === "'" && source[index + 1] === "'") { parts.push("'"); index += 2; }
      else if (c === "'" && /[{}#]/.test(source[index + 1] ?? '')) {
        index++;
        let literal = '';
        while (index < source.length) {
          const char = source[index++]!;
          if (char !== "'") { literal += char; continue; }
          if (source[index] !== "'") break;
          index++;
          literal += "'";
        }
        parts.push(literal);
      } else {
        parts.push(takeLiteral());
      }
    }
    if (inPlural) fail();
    return parts;
  }

  function takeLiteral(): string {
    const start = index++;
    while (index < source.length && !"'{}#".includes(source[index]!)) index++;
    return source.slice(start, index);
  }

  const parts = sequence(false);
  return (params: MessageParams, locale: Locale): string => {
    function render(nodes: Part[], count?: number): string {
      return nodes.map(node => {
        if (typeof node === 'string') return node;
        if ('pound' in node) return new Intl.NumberFormat(locale).format(count!);
        if (!Object.hasOwn(params, node.name)) throw new Error('Missing message parameter: ' + node.name);
        const value = params[node.name];
        if (!('branches' in node)) return String(value);
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Expected a number: ' + node.name);
        const adjusted = value - node.offset;
        const branch = node.branches.get('=' + value) ?? node.branches.get(new Intl.PluralRules(locale).select(adjusted)) ?? node.branches.get('other')!;
        return render(branch, adjusted);
      }).join('');
    }
    return render(parts);
  };
}
