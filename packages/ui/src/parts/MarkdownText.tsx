import type { ReactNode } from 'react';

/** 굵게·기울임·코드 같은 줄 안 서식. HTML 은 해석하지 않고 글자로 둔다. */
export function inlineMarkdown(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const token = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    if (token.startsWith('**') || token.startsWith('__')) out.push(<strong key={at}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) out.push(<code key={at} className="rounded-sm bg-surface px-1">{token.slice(1, -1)}</code>);
    else out.push(<em key={at}>{token.slice(1, -1)}</em>);
    last = at + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * 소개글 그림 줄(![설명](assets/그림.png))의 경로가 이 팩 안 그림인지 본다. 팩 스키마의 그림 경로 규칙과 같다:
 * assets/ 바로 아래 png·jpg·jpeg·webp 한 파일. 절대 경로·상위 경로(..)·하위 폴더·주소(http·data·file)·
 * 퍼센트 인코딩·쿼리는 받지 않는다. 남이 만든 팩이 렌더러에서 열리므로 통과한 경로만 그린다.
 */
export function packImagePath(raw: string): string | null {
  const path = raw.startsWith('./') ? raw.slice(2) : raw;
  return /^assets\/[^./\\%?#\0][^/\\%?#\0]*\.(?:png|jpg|jpeg|webp)$/.test(path) ? path : null;
}

type Block = { kind: 'img'; alt: string; path: string } | { kind: 'h'; level: number; text: string } | { kind: 'ul'; items: string[] } | { kind: 'ol'; items: string[] } | { kind: 'p'; lines: string[] } | { kind: 'hr' };

function blocks(source: string, images: boolean): Block[] {
  const result: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { result.push({ kind: 'p', lines: para }); para = []; } };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const heading = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    const prev = result[result.length - 1];
    if (!line.trim()) { flush(); continue; }
    const image = images ? /^!\[([^\]\n]*)\]\(([^()\s]+)\)$/.exec(line.trim()) : null;
    const path = image ? packImagePath(image[2]!) : null;
    if (image && path) { flush(); result.push({ kind: 'img', alt: image[1]!, path }); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flush(); result.push({ kind: 'hr' }); continue; }
    if (heading) { flush(); result.push({ kind: 'h', level: heading[1]!.length, text: heading[2]!.replace(/\s+#+$/, '') }); continue; }
    if (bullet || numbered) {
      flush();
      const item = (bullet ?? numbered)![1]!;
      if (bullet) { if (prev?.kind === 'ul') prev.items.push(item); else result.push({ kind: 'ul', items: [item] }); }
      else if (prev?.kind === 'ol') prev.items.push(item); else result.push({ kind: 'ol', items: [item] });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return result;
}

interface MarkdownTextProps {
  text: string;
  className?: string;
  /** 팩 안 상대 경로를 그림 주소로 바꾼다. 주면 한 줄짜리 그림 줄을 그림으로 그리고, 없으면 글자로 둔다. */
  assetUrl?: (path: string) => string;
}

/** 작가가 쓴 소개글의 마크다운(제목·목록·굵게·기울임, assetUrl 이 있으면 팩 안 그림)을 서식으로 보여 준다. 링크·HTML 은 글자 그대로다. */
export function MarkdownText({ text, className, assetUrl }: MarkdownTextProps) {
  return (
    <div className={['grid gap-2', className].filter(Boolean).join(' ')}>
      {blocks(text, assetUrl !== undefined).map((b, i) => {
        if (b.kind === 'img') return <img key={i} src={assetUrl?.(b.path)} alt={b.alt} loading="lazy" className="max-h-[420px] w-full rounded-md object-cover" />;
        if (b.kind === 'hr') return <hr key={i} className="border-line" />;
        if (b.kind === 'h') {
          const size = b.level <= 2 ? 'text-base font-semibold text-text' : 'text-sm font-semibold text-text';
          return <p key={i} role="heading" aria-level={Math.min(b.level + 2, 6)} className={size}>{inlineMarkdown(b.text)}</p>;
        }
        if (b.kind === 'ul') return <ul key={i} className="list-disc pl-5">{b.items.map((it, j) => <li key={j}>{inlineMarkdown(it)}</li>)}</ul>;
        if (b.kind === 'ol') return <ol key={i} className="list-decimal pl-5">{b.items.map((it, j) => <li key={j}>{inlineMarkdown(it)}</li>)}</ol>;
        return <p key={i}>{b.lines.flatMap((l, j) => j === 0 ? inlineMarkdown(l) : [<br key={'b' + j} />, ...inlineMarkdown(l)])}</p>;
      })}
    </div>
  );
}
