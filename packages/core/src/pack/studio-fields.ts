import type { Pack } from '@brnd-corp/altr-pack';
import type { StudioChatChange } from '../plugin/api.ts';

/** 채팅 변경 하나의 팩 안 자리. 옛 모양(characterId·field 만 있는 것)도 같은 경로로 읽는다. */
export function studioChangePath(change: StudioChatChange): string | undefined {
  if (change.path) return change.path;
  return change.characterId && change.field ? 'characters/' + change.characterId + '/' + change.field : undefined;
}

/**
 * Studio 가 글로 고칠 수 있는 팩 안 자리(채팅·노드 폼·되돌리기가 같이 쓴다). 경로 모양:
 * characters/<id>/<persona|speech|greeting|scenario>, episodes/<id>/<title|goal|body|advanceWhen|choice>, scenes/<id>/header,
 * lore/<id>/content, variables/<id>/label, arcs/<인물 id>/<단계 id>/text, detail/html(상세 HTML).
 */
/** 작품 상세 HTML(detail.html) 한 자리. 비우면 파일을 지우고 상세는 장르 기본 구역으로 돌아간다. */
export const DETAIL_HTML_PATH = 'detail/html';
const CHARACTER_FIELDS = ['persona', 'speech', 'greeting', 'scenario'] as const;
const EPISODE_FIELDS = ['title', 'goal', 'body', 'advanceWhen', 'choice'] as const;
/** 비워도 되는 칸. 나머지는 비우면 쓰지 않는다. */
const OPTIONAL = new Set(['scenario', 'body', 'choice']);

type CharacterField = typeof CHARACTER_FIELDS[number];
type EpisodeField = typeof EPISODE_FIELDS[number];
const isCharacterField = (f: string): f is CharacterField => (CHARACTER_FIELDS as readonly string[]).includes(f);
const isEpisodeField = (f: string): f is EpisodeField => (EPISODE_FIELDS as readonly string[]).includes(f);

/** 경로가 가리키는 지금 값. 없는 자리면 undefined, 비어 있는 선택 칸이면 빈 글이다. */
export function readStudioText(pack: Pack, path: string): string | undefined {
  const [section, id, field, extra] = path.split('/');
  if (!section || !id) return undefined;
  if (section === 'characters' && field && isCharacterField(field) && extra === undefined) {
    const c = pack.characters.find(x => x.id === id);
    return c ? c[field] ?? '' : undefined;
  }
  if (section === 'episodes' && field && isEpisodeField(field) && extra === undefined) {
    const e = pack.story?.episodes.find(x => x.id === id);
    return e ? e[field] ?? '' : undefined;
  }
  if (section === 'scenes' && field === 'header' && extra === undefined) return pack.story?.scenes?.find(x => x.id === id)?.header;
  if (section === 'lore' && field === 'content' && extra === undefined) return pack.lore.find(x => x.id === id)?.content;
  if (section === 'variables' && field === 'label' && extra === undefined) return pack.story?.variables.find(x => x.id === id)?.label;
  if (section === 'arcs' && field && extra === 'text') return pack.characters.find(x => x.id === id)?.arcs?.find(a => a.id === field)?.text;
  if (path === DETAIL_HTML_PATH) return pack.detailHtml ?? '';
  return undefined;
}

/** 고칠 수 있는 자리 전부(채팅 모델에게 알려 줄 목록). */
export function studioTextPaths(pack: Pack): string[] {
  const out: string[] = [];
  for (const c of pack.characters) {
    for (const f of CHARACTER_FIELDS) out.push('characters/' + c.id + '/' + f);
    for (const a of c.arcs ?? []) out.push('arcs/' + c.id + '/' + a.id + '/text');
  }
  for (const e of pack.story?.episodes ?? []) for (const f of EPISODE_FIELDS) out.push('episodes/' + e.id + '/' + f);
  for (const s of pack.story?.scenes ?? []) out.push('scenes/' + s.id + '/header');
  for (const v of pack.story?.variables ?? []) out.push('variables/' + v.id + '/label');
  for (const l of pack.lore) out.push('lore/' + l.id + '/content');
  out.push(DETAIL_HTML_PATH);
  return out;
}

/**
 * 경로 한 자리를 바꾼 팩. 없는 자리이거나 꼭 있어야 하는 칸을 비우려 하면 null(쓰지 않는다).
 * 바뀐 절(characters·story·lore)만 새 객체가 되므로 저장은 바뀐 절만 하면 된다.
 */
export function writeStudioText(pack: Pack, path: string, text: string): Pack | null {
  if (readStudioText(pack, path) === undefined) return null;
  if (path === DETAIL_HTML_PATH) return { ...pack, detailHtml: text.trim() ? text : '' };
  const [section, id, field] = path.split('/') as [string, string, string];
  const empty = text.trim() === '';
  if (empty && !OPTIONAL.has(field)) return null;
  if (section === 'characters' && isCharacterField(field)) {
    return { ...pack, characters: pack.characters.map(c => {
      if (c.id !== id) return c;
      if (empty) { const { [field]: _drop, ...rest } = c; return { ...rest, ...(field === 'scenario' ? {} : { [field]: text }) } as typeof c; }
      return { ...c, [field]: text };
    }) };
  }
  if (section === 'arcs') {
    return { ...pack, characters: pack.characters.map(c => c.id !== id ? c : { ...c, arcs: (c.arcs ?? []).map(a => a.id === field ? { ...a, text } : a) }) };
  }
  if (section === 'lore') return { ...pack, lore: pack.lore.map(l => l.id === id ? { ...l, content: text } : l) };
  const story = pack.story;
  if (!story) return null;
  if (section === 'episodes' && isEpisodeField(field)) {
    return { ...pack, story: { ...story, episodes: story.episodes.map(e => {
      if (e.id !== id) return e;
      if (empty) { const { [field]: _drop, ...rest } = e; return rest as typeof e; }
      return { ...e, [field]: text };
    }) } };
  }
  if (section === 'scenes') return { ...pack, story: { ...story, scenes: (story.scenes ?? []).map(s => s.id === id ? { ...s, header: text } : s) } };
  if (section === 'variables') return { ...pack, story: { ...story, variables: story.variables.map(v => v.id === id ? { ...v, label: text } : v) } };
  return null;
}
