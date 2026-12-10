/**
 * Studio 노션식 편집기의 블록 모델. 팩에는 평문만 저장한다 — 블록은 빈 줄(\n\n)로 나눈 문단이고,
 * 종류는 글자 표기로 되살린다: 지문은 `*…*`, 소제목은 `## ` 로 시작한다. 화면에는 표기 없이 보인다.
 * 읽고 다시 쓰면 바이트 그대로다(문단 안 한 줄 바꿈·앞뒤 공백·연속 빈 줄 모두 보존). 고친 블록만 바뀐다.
 */
export type BlockKind = 'p' | 'act' | 'h';
export interface Block {
  id: string;
  kind: BlockKind;
  text: string;
  /** 원문에서부터 비어 있던 블록(연속 빈 줄). 그대로 두면 저장 때도 남겨 원문 모양을 지킨다. */
  source?: boolean;
}

let seq = 0;
export function blockId(): string {
  seq += 1;
  return 'nb' + seq.toString(36) + Math.random().toString(36).slice(2, 6);
}

const ACT = /^\*([^*\n]+)\*$/u;
const HEADING = /^## ([^\n]+)$/u;

/** 저장된 문단 하나를 종류와 표시용 글로 나눈다. */
export function readBlock(raw: string, headings = false): Pick<Block, 'kind' | 'text'> {
  const act = ACT.exec(raw);
  if (act) return { kind: 'act', text: act[1]! };
  const heading = headings ? HEADING.exec(raw) : null;
  if (heading) return { kind: 'h', text: heading[1]! };
  return { kind: 'p', text: raw };
}

/** 표시용 글을 저장 표기로 되돌린다. 빈 지문·빈 소제목은 빈 문단이다. */
export function writeBlock(block: Pick<Block, 'kind' | 'text'>): string {
  if (block.kind === 'act') { const text = block.text.replace(/[*\n]/gu, ''); return text.trim() ? '*' + text + '*' : ''; }
  if (block.kind === 'h') { const text = block.text.replace(/\n+/gu, ' '); return text.trim() ? '## ' + text : ''; }
  return block.text;
}

/** 빈 줄로 문단을 나눈다(붙여넣기 등). 문단 앞뒤 공백은 깎는다. */
export function splitParagraphs(text: string): string[] {
  return text.replace(/\r\n/gu, '\n').split(/\n{2,}/u).map(part => part.trim()).filter(Boolean);
}

export function toBlocks(text: string, headings = false): Block[] {
  return text.split('\n\n').map(part => ({ id: blockId(), ...(part === '' && { source: true }), ...readBlock(part, headings) }));
}

/** 블록을 평문으로 합친다. 새로 만들었거나 사용자가 비운 블록은 빠진다. */
export function fromBlocks(blocks: Block[]): string {
  return blocks.map(block => ({ block, text: writeBlock(block) }))
    .filter(({ block, text }) => text !== '' || block.source)
    .map(({ text }) => text).join('\n\n');
}

/** 커서 자리에서 블록을 둘로 나눈다(Enter). 뒤쪽은 같은 종류의 새 블록이 되고, 소제목 뒤는 글이 된다. */
export function splitBlock(blocks: Block[], id: string, at: number, end = at): { blocks: Block[]; focus: string } {
  const index = blocks.findIndex(block => block.id === id);
  if (index < 0) return { blocks, focus: id };
  const block = blocks[index]!;
  // 선택한 글은 지우고 나눈다(노션과 같다).
  const next: Block = { id: blockId(), kind: block.kind === 'h' ? 'p' : block.kind, text: block.text.slice(Math.max(at, end)) };
  const out = [...blocks];
  out.splice(index, 1, { ...block, text: block.text.slice(0, Math.min(at, end)) }, next);
  return { blocks: out, focus: next.id };
}

/** 블록 맨 앞에서 Backspace: 앞 블록과 합친다. 합친 자리(앞 블록의 원래 길이)를 돌려준다. */
export function mergeWithPrevious(blocks: Block[], id: string): { blocks: Block[]; focus: string; caret: number } | undefined {
  const index = blocks.findIndex(block => block.id === id);
  if (index <= 0) return undefined;
  const previous = blocks[index - 1]!, block = blocks[index]!;
  const out = [...blocks];
  out.splice(index - 1, 2, { ...previous, text: previous.text + block.text });
  return { blocks: out, focus: previous.id, caret: previous.text.length };
}

export function insertAfter(blocks: Block[], id: string | undefined, kind: BlockKind = 'p', text = ''): { blocks: Block[]; focus: string } {
  const block: Block = { id: blockId(), kind, text };
  const index = id ? blocks.findIndex(item => item.id === id) : blocks.length - 1;
  const out = [...blocks];
  out.splice(index + 1, 0, block);
  return { blocks: out, focus: block.id };
}

export function moveBlock(blocks: Block[], id: string, delta: -1 | 1): Block[] {
  const index = blocks.findIndex(block => block.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= blocks.length) return blocks;
  const out = [...blocks];
  const [moved] = out.splice(index, 1);
  out.splice(target, 0, moved!);
  return out;
}

/** 블록을 지운다. 마지막 하나는 지우지 않고 비운다. */
export function removeBlock(blocks: Block[], id: string): Block[] {
  if (blocks.length <= 1) return [{ id: blocks[0]?.id ?? blockId(), kind: 'p', text: '' }];
  return blocks.filter(block => block.id !== id);
}

export function setKind(blocks: Block[], id: string, kind: BlockKind): Block[] {
  return blocks.map(block => block.id === id ? { ...block, kind } : block);
}

export function setText(blocks: Block[], id: string, text: string): Block[] {
  return blocks.map(block => block.id === id ? { ...block, text } : block);
}
