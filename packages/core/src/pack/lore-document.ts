import { Document, isMap, isScalar, isSeq, parse, parseDocument, stringify, visit, YAMLMap, YAMLSeq, type Node } from 'yaml';
import { canonicalJson, CharacterSchema, StorySchema, type Character, type LoreEntry, type Story } from '@brnd-corp/altr-pack';

const SCHEMA_KEYS = new Set(['id', 'keys', 'content', 'extensions']);

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 바뀐 값만 새 노드로 바꾼다. 바뀌지 않은 칸은 원래 노드(주석·따옴표·흐름 표기)를 그대로 둔다. */
function setField(doc: Document, item: YAMLMap, key: string, value: unknown) {
  const old = item.get(key, true) as Node | undefined;
  if (old && same(old.toJSON(), value)) return;
  const node = doc.createNode(value) as Node;
  // 낱말 목록처럼 한 줄로 적어 둔 목록·표는 고친 뒤에도 한 줄로 둔다.
  if (old && (isSeq(old) || isMap(old)) && (isSeq(node) || isMap(node))) node.flow = old.flow;
  if (old) { node.commentBefore = old.commentBefore; node.comment = old.comment; }
  if (old && isScalar(old) && isScalar(node) && typeof value === 'string') node.type = old.type;
  item.set(key, node);
}

/**
 * lorebook YAML 원문에 고친 항목 목록을 반영한다. 같은 id 의 항목은 그 자리의 노드를 고쳐 주석과 서식을 살리고,
 * 없어진 항목은 빼고, 새 항목은 끝에 붙인다. 항목 순서는 entries 순서를 따른다.
 * 원문이 비었으면(새 파일) 블록 YAML 로 새로 쓴다. 항목 목록이 아니면(읽을 수 없는 파일) undefined 를 돌려준다.
 */
export function rewriteLoreDocument(source: string, entries: readonly LoreEntry[]): string | undefined {
  if (!source.trim()) return stringify(entries, { lineWidth: 0 });
  const doc = parseDocument(source);
  if (doc.errors.length) return undefined;
  const root = doc.contents;
  if (!isSeq(root)) return undefined;
  const existing = new Map<string, YAMLMap>();
  for (const item of root.items) {
    if (!isMap(item)) return undefined;
    const id = item.get('id');
    if (typeof id !== 'string' || existing.has(id)) return undefined;
    existing.set(id, item);
  }
  const ordered: Node[] = [];
  for (const entry of entries) {
    const item = existing.get(entry.id);
    if (!item) { ordered.push(doc.createNode(entry) as Node); continue; }
    const value = entry as unknown as Record<string, unknown>;
    for (const key of Object.keys(value)) if (value[key] !== undefined) setField(doc, item, key, value[key]);
    for (const pair of [...item.items]) {
      const key = isScalar(pair.key) ? pair.key.value : pair.key;
      // 스키마가 아는 칸만 지운다. 작가가 직접 적어 둔 다른 칸(priority 등)은 스키마가 모르므로 그대로 둔다.
      if (typeof key === 'string' && SCHEMA_KEYS.has(key) && value[key] === undefined) item.delete(key);
    }
    ordered.push(item);
  }
  // 첫 항목 앞 주석(파일 머리말)은 순서가 바뀌거나 첫 항목이 지워져도 파일 맨 앞에 남긴다.
  const lead = (root.items[0] as Node | undefined)?.commentBefore;
  if (lead !== undefined && ordered[0] !== root.items[0]) {
    (root.items[0] as Node).commentBefore = undefined;
    if (ordered[0]) ordered[0].commentBefore = [lead, ordered[0].commentBefore].filter(Boolean).join('\n');
    else doc.commentBefore = [doc.commentBefore, lead].filter(Boolean).join('\n');
  }
  (root as { items: Node[] }).items = ordered;
  if (!ordered.length) root.flow = true;
  // 고친 노드도 원문처럼 쓴다: 긴 내용과 큰따옴표 글을 접지 않고, 한 줄 목록의 괄호 안 여백은 원문을 따른다.
  return doc.toString({ lineWidth: 0, doubleQuotedMinMultiLineLength: Infinity, flowCollectionPadding: /[[{] \S/.test(source) });
}

// 인물(character.yaml)·이야기(story/episodes.yaml) 저장. Studio 는 값 전체를 넘기지만, 파일은 원문 YAML 을 고쳐 써서
// 바뀐 칸의 줄만 달라지게 한다: 주석·키 순서·블록/한 줄 표기·따옴표는 고치지 않은 곳에서 그대로 남는다.

type Plain = Record<string, unknown>;

function plain(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function equal(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** 새로 만드는 노드. 표·목록은 블록 모양이고, 여러 줄 글은 `|` 블록으로 쓴다. */
function freshNode(doc: Document, value: unknown): Node {
  const node = doc.createNode(value) as Node;
  visit(node, { Scalar(_key, scalar) { if (typeof scalar.value === 'string' && scalar.value.includes('\n')) scalar.type = 'BLOCK_LITERAL'; } });
  return node;
}

/** 바뀐 값의 노드를 새로 만들되 옛 노드의 주석·한 줄 표기·글 표기를 이어받는다. */
function replaceNode(doc: Document, old: Node | undefined, value: unknown): Node {
  const node = freshNode(doc, value);
  if (!old) return node;
  if ((isSeq(old) || isMap(old)) && (isSeq(node) || isMap(node))) node.flow = old.flow;
  node.commentBefore = old.commentBefore;
  node.comment = old.comment;
  if (isScalar(old) && isScalar(node) && typeof value === 'string' && typeof old.value === 'string') {
    // 한 줄이던 칸에 줄바꿈이 들어오면 블록으로, 그 밖에는 원래 표기(따옴표·블록)를 따른다.
    const multiline = value.includes('\n');
    if (!multiline || old.type === 'BLOCK_LITERAL' || old.type === 'BLOCK_FOLDED') node.type = old.type;
  }
  return node;
}

/** 목록 항목을 짝짓는 이름. id 가 있으면 id, 없으면 undefined. */
function itemKey(value: unknown): string | undefined {
  return plain(value) && typeof value.id === 'string' ? value.id : undefined;
}

function keyedAll(values: readonly unknown[]): boolean {
  const keys = values.map(itemKey);
  return keys.every((key) => key !== undefined) && new Set(keys).size === keys.length;
}

/** previous → next 로 바뀐 곳만 고친 노드를 돌려준다. 바뀐 것이 없으면 old 를 그대로 돌려준다. */
function patchNode(doc: Document, old: Node | undefined, previous: unknown, next: unknown): Node {
  if (old && equal(previous, next)) return old;
  if (isMap(old) && plain(previous) && plain(next)) { patchMap(doc, old, previous, next); return old; }
  if (isSeq(old) && Array.isArray(previous) && Array.isArray(next) && old.items.length === previous.length) {
    patchSeq(doc, old, previous, next);
    return old;
  }
  return replaceNode(doc, old, next);
}

function patchMap(doc: Document, map: YAMLMap, previous: Plain, next: Plain) {
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) continue;
    const old = map.get(key, true) as Node | undefined;
    if (!map.has(key)) {
      // 원문에 없던 칸이 읽을 때 채운 기본값(examples: [] 등) 그대로면 쓰지 않는다.
      if (!(key in previous && equal(previous[key], value))) map.set(key, freshNode(doc, value));
      continue;
    }
    // previous 에 없는 칸(스키마가 모르는 원문 값)은 파일의 값과 견준다.
    const before = key in previous ? previous[key] : old?.toJSON();
    const node = patchNode(doc, old, before, value);
    if (node !== old) map.set(key, node);
  }
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined || next[key] !== undefined || !map.has(key)) continue;
    // 지운 칸 앞에 달린 주석은 다음 칸으로 옮겨 남긴다.
    const index = map.items.findIndex((pair) => (isScalar(pair.key) ? pair.key.value : pair.key) === key);
    const pair = map.items[index];
    const following = map.items[index + 1];
    const lead = isScalar(pair?.key) ? pair.key.commentBefore : undefined;
    if (lead && following && isScalar(following.key)) following.key.commentBefore = [lead, following.key.commentBefore].filter(Boolean).join('\n');
    map.delete(key);
  }
}

function patchSeq(doc: Document, seq: YAMLSeq, previous: readonly unknown[], next: readonly unknown[]) {
  const olds = seq.items as Node[];
  let items: Node[];
  if (keyedAll(previous) && keyedAll(next)) {
    // id 가 있는 항목(인물·특성·회차)은 id 로 짝지어, 순서를 바꾸거나 하나를 지워도 나머지 노드가 그대로다.
    const at = new Map(previous.map((value, index) => [itemKey(value)!, index]));
    items = next.map((value) => {
      const index = at.get(itemKey(value)!);
      return index === undefined ? freshNode(doc, value) : patchNode(doc, olds[index], previous[index], value);
    });
  } else if (previous.length === next.length) {
    items = next.map((value, index) => patchNode(doc, olds[index], previous[index], value));
  } else {
    // 길이가 바뀐 id 없는 목록: 값이 같은 항목은 원래 노드를 다시 쓰고, 나머지만 새로 만든다.
    const used = new Set<number>();
    items = next.map((value) => {
      const index = previous.findIndex((candidate, i) => !used.has(i) && equal(candidate, value));
      if (index < 0) return freshNode(doc, value);
      used.add(index);
      return olds[index]!;
    });
  }
  // 첫 항목 앞 주석(목록 머리말)은 첫 항목이 바뀌어도 맨 앞에 남긴다.
  const lead = olds[0]?.commentBefore;
  if (lead !== undefined && items[0] !== olds[0]) {
    olds[0]!.commentBefore = undefined;
    if (items[0]) items[0].commentBefore = [lead, items[0].commentBefore].filter(Boolean).join('\n');
  }
  (seq as { items: Node[] }).items = items;
  if (!items.length) seq.flow = true;
}

/**
 * 원문처럼 쓰는 옵션: 긴 글과 큰따옴표 글(\\n 이스케이프)을 여러 줄로 접지 않고, 한 줄 목록의 괄호 안 여백과 목록 들여쓰기(`key:` 아래 `- ` 를 들여 쓰는지)를 원문에서 따른다.
 */
function writeOptions(source: string) {
  const indentless = /^( *)[^\s#-][^\n]*:[ \t]*\n\1- /m.test(source);
  const indented = /^( *)[^\s#-][^\n]*:[ \t]*\n\1 +- /m.test(source);
  return { lineWidth: 0, doubleQuotedMinMultiLineLength: Infinity, flowCollectionPadding: /[[{] \S/.test(source), indentSeq: !(indentless && !indented) };
}

/** 원문이 JSON 처럼 통째로 한 줄 표기({…}·[…])거나 비었으면 고쳐 쓰지 않고 블록 YAML 로 새로 쓴다. */
function freshDocument(value: unknown): string {
  const doc = new Document(value);
  visit(doc, { Scalar(_key, scalar) { if (typeof scalar.value === 'string' && scalar.value.includes('\n')) scalar.type = 'BLOCK_LITERAL'; } });
  return doc.toString({ lineWidth: 0 });
}

/**
 * YAML 원문에서 previous(원문을 읽은 값)를 next 로 바꾼 글을 돌려준다. 바뀐 칸의 노드만 새로 쓰고, 새 칸은 블록 모양으로 끝에 더하고,
 * 지운 칸은 뺀다. previous 에 없는 원문 칸(스키마가 모르는 작가 칸)은 남긴다. 원문이 비었거나 JSON 모양이면 블록 YAML 로 새로 쓴다.
 * 원문을 읽을 수 없으면 undefined.
 */
export function rewriteYamlDocument(source: string, previous: unknown, next: unknown): string | undefined {
  if (!source.trim()) return freshDocument(next);
  const doc = parseDocument(source);
  if (doc.errors.length) return undefined;
  const root = doc.contents as Node | null;
  if (!root || ((isMap(root) || isSeq(root)) && root.flow)) return freshDocument(next);
  if (equal(previous, next)) return source;
  doc.contents = patchNode(doc, root, previous, next) as typeof doc.contents;
  return doc.toString(writeOptions(source));
}

/**
 * 고쳐 쓰기를 거절한 이유. 원문을 통째로 새로 쓰면 작가가 적은 주석·다른 편집이 조용히 사라지므로, 아래 경우에는 쓰지 않고 거절한다.
 * - `changed`: 원문을 읽은 값이 previous 와 다르다(읽은 뒤 다른 곳에서 파일을 고쳤다).
 * - `unreadable`: 원문이 YAML 로 읽히지 않거나 스키마에 맞지 않는다(파일이 깨졌다).
 * - `unpatchable`: 원문은 previous 와 같은데, 고쳐 쓴 글을 다시 읽은 값이 저장하려던 값과 다르다(원문 모양을 고쳐 쓸 수 없다).
 */
export type DocumentRewriteReason = 'changed' | 'unreadable' | 'unpatchable';

// 개발자용 기록 문구. 사용자에게 보일 말은 부른 쪽(앱)이 reason 으로 자기 언어 문구를 고른다(core 는 화면 언어를 모른다).
const REASON_TEXT: Record<DocumentRewriteReason, string> = {
  changed: 'document rewrite refused (changed): the file changed after it was read',
  unreadable: 'document rewrite refused (unreadable): the file is not valid YAML or does not match the schema',
  unpatchable: 'document rewrite refused (unpatchable): the changed fields cannot be patched in place (for example a YAML alias)',
};

/** 원문 고쳐 쓰기를 거절할 때 던진다. 부른 쪽은 reason 으로 사용자에게 알릴 말을 고른다(message 는 개발자용 영어 기록). */
export class DocumentRewriteError extends Error {
  readonly reason: DocumentRewriteReason;
  constructor(reason: DocumentRewriteReason) {
    super(REASON_TEXT[reason]);
    this.name = 'DocumentRewriteError';
    this.reason = reason;
  }
}

/** YAML 글을 읽어 스키마 값으로 바꾼다. 읽을 수 없거나 스키마에 맞지 않으면 undefined. */
function readText<T>(text: string, read: (value: unknown) => T | undefined): T | undefined {
  try { return read(parse(text)); } catch { return undefined; }
}

/**
 * 고쳐 쓴 글을 돌려준다. 원문이 비었으면(새 파일) 블록 YAML 로 새로 쓴다. 원문이 previous 와 다르거나 깨졌거나,
 * 고쳐 쓴 글을 다시 읽은 값이 next 와 다르면 통째로 새로 쓰지 않고 DocumentRewriteError 를 던진다.
 */
function checked<T>(source: string, previous: T, next: T, rewrite: () => string | undefined, read: (value: unknown) => T | undefined, whole: unknown): string {
  if (!source.trim()) return freshDocument(whole);
  const before = readText(source, read);
  if (before === undefined) throw new DocumentRewriteError('unreadable');
  if (!equal(before, previous)) throw new DocumentRewriteError('changed');
  let text: string | undefined;
  try { text = rewrite(); } catch { text = undefined; }
  const back = text === undefined ? undefined : readText(text, read);
  if (back === undefined || !equal(back, next)) throw new DocumentRewriteError('unpatchable');
  return text!;
}

function readCharacters(value: unknown): Character[] | undefined {
  const list = plain(value) && 'characters' in value ? value.characters : [value];
  const parsed = CharacterSchema.array().min(1).safeParse(list);
  return parsed.success ? parsed.data : undefined;
}

/**
 * character.yaml 원문에 고친 인물 목록을 반영한다. `characters:` 목록 파일은 목록 모양 그대로, 인물 하나만 적힌 파일은
 * 인물이 하나로 남으면 그 모양 그대로 고친다. 인물이 늘면 원래 인물을 첫 항목으로 둔 `characters:` 목록으로 바꾼다.
 * previous 는 원문을 읽은 인물 목록이다. 원문이 비었으면 블록 YAML 로 새로 쓰고, 원문이 previous 와 다르거나 깨졌거나
 * 고쳐 쓸 수 없으면 DocumentRewriteError 를 던진다.
 */
export function rewriteCharactersDocument(source: string, previous: readonly Character[], next: readonly Character[]): string {
  const whole = { characters: next };
  return checked(source, [...previous], [...next], () => {
    const doc = parseDocument(source);
    const root = doc.contents;
    if (doc.errors.length || !isMap(root)) return undefined;
    // JSON 처럼 통째로 한 줄 표기면 고칠 모양이 없으므로 블록 YAML 로 새로 쓴다(값은 previous 와 같음을 확인했다).
    if (root.flow) return freshDocument(whole);
    if (root.has('characters')) return rewriteYamlDocument(source, { characters: previous }, whole);
    if (next.length === 1 && previous.length === 1) return rewriteYamlDocument(source, previous[0], next[0]);
    // 인물 하나짜리 파일에 인물을 더하면: 원래 인물 표를 목록 첫 항목으로 옮긴다(주석은 함께 간다).
    const seq = new YAMLSeq();
    seq.items.push(root);
    const wrapped = new YAMLMap();
    wrapped.set('characters', seq);
    doc.contents = wrapped as typeof doc.contents;
    doc.contents = patchNode(doc, wrapped, { characters: previous }, whole) as typeof doc.contents;
    return doc.toString(writeOptions(source));
  }, readCharacters, whole);
}

function readStory(value: unknown): Story | undefined {
  const parsed = StorySchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * story/episodes.yaml 원문에 고친 이야기를 반영한다. 원문이 비었으면 블록 YAML 로 새로 쓰고, 원문이 previous 와 다르거나
 * 깨졌거나 고쳐 쓸 수 없으면 DocumentRewriteError 를 던진다.
 */
export function rewriteStoryDocument(source: string, previous: Story, next: Story): string {
  return checked(source, previous, next, () => rewriteYamlDocument(source, previous, next), readStory, next);
}
