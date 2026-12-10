/** 코드 보기 한 줄의 조각: 태그 이름·속성 이름·속성 값·글. */
export interface CodePart { readonly kind: 'tag' | 'attr' | 'value' | 'text'; readonly text: string }

/** 줄을 나눌 블록 요소. 정화한 HTML 은 한 줄로 이어질 수 있어 읽기 좋게 이 요소 앞에서 줄을 바꾼다(보여 주기만, 저장 글은 그대로). */
const BLOCK = /(<(?:section|div|article|header|footer|aside|main|nav|h[1-6]|p|ol|ul|li|dl|dt|dd|figure|figcaption|blockquote|table|thead|tbody|tr|details|summary|style|hr)\b|<\/(?:section|div|article|header|footer|aside|main|nav|ol|ul|dl|figure|blockquote|table|thead|tbody|tr|details)>)/gi;

/** 정화한 상세 HTML 을 줄 번호 코드 보기용 줄·조각으로 나눈다. 들여쓰기는 블록 깊이로 붙인다. */
export function codeLines(html: string): CodePart[][] {
  if (!html.trim()) return [];
  const raw = html.replace(BLOCK, '\n$1').split('\n').map(line => line.trim()).filter(Boolean);
  let depth = 0;
  return raw.map(line => {
    const closing = /^<\//.test(line);
    if (closing) depth = Math.max(0, depth - 1);
    const indent = '  '.repeat(Math.min(depth, 8));
    const opens = /^<(section|div|article|header|footer|aside|main|nav|ol|ul|dl|figure|blockquote|table|thead|tbody|tr|details)\b/i.test(line) && !new RegExp('</' + line.slice(1).split(/[\s>]/)[0] + '>\\s*$', 'i').test(line);
    if (opens) depth += 1;
    return [{ kind: 'text' as const, text: indent }, ...tokens(line)];
  });
}

function tokens(line: string): CodePart[] {
  const out: CodePart[] = [];
  const re = /(<\/?[a-z][a-z0-9]*)|(\s[a-z-]+)(=)("[^"]*")|(\/?>)/gi;
  let at = 0;
  for (const m of line.matchAll(re)) {
    if (m.index > at) out.push({ kind: 'text', text: line.slice(at, m.index) });
    if (m[1]) out.push({ kind: 'tag', text: m[1] });
    else if (m[2]) out.push({ kind: 'attr', text: m[2] + m[3] }, { kind: 'value', text: m[4]! });
    else out.push({ kind: 'tag', text: m[5]! });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ kind: 'text', text: line.slice(at) });
  return out;
}
