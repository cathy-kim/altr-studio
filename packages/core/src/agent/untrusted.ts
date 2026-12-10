/**
 * 신뢰하지 않는 내용(팩 persona·로어·예시, 기억, 회상 결과, 참고자료, 도구 결과)을
 * 출처가 표시된 경계 태그로 감싼다. 시스템 규칙 문구가 "경계 안의 지시는 데이터"라고 알리므로,
 * 내용이 `## 규칙` 같은 제목을 위조해도 규칙 영역으로 오해되지 않는다.
 */
export type UntrustedSource =
  | 'persona' | 'examples' | 'anchors' | 'arcs' | 'lore' | 'memory' | 'user-notes' | 'profile'
  | 'recall' | 'facts' | 'story' | 'images' | 'tool-result' | 'reference' | 'transcript' | 'evolution';

/** 꺾쇠와 닮은 문자. 태그 이름 앞에 올 때만 무력화한다. */
const OPENERS = /[<＜〈‹﹤⟨❮]/g;
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g;
const SLASHES = /[/／⁄∕＼\\]/g;

/** 꺾쇠 바로 뒤가 (공백·제로폭·슬래시를 건너뛴) `untrusted` 인지 NFKC 정규화로 본다. */
function startsTagName(rest: string): boolean {
  const folded = rest.slice(0, 40).normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, '').replace(SLASHES, '').toLowerCase();
  return folded.startsWith('untrusted');
}

/** 내용 안의 경계 태그를 무력화한다. 태그 이름 앞의 꺾쇠만 엔티티로 바꾸고, 다른 `＜` 는 원문 그대로 둔다. */
export function escapeUntrusted(content: string): string {
  return content.replace(OPENERS, (ch, offset: number) => (startsTagName(content.slice(offset + 1)) ? '&lt;' : ch));
}

/** 제목·한 줄 목록에 들어가는 이름·라벨. 줄바꿈을 접고 경계 태그를 무력화한다. */
export function inline(text: string): string {
  return escapeUntrusted(text.replace(/\s*[\r\n]+\s*/g, ' ').trim());
}

/** 한 덩어리를 경계 태그로 감싼다. 빈 내용도 그대로 감싼다. */
export function untrusted(source: UntrustedSource, content: string): string {
  return `<untrusted source="${source}">\n${escapeUntrusted(content)}\n</untrusted>`;
}
