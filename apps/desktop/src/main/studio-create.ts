import { desktopMessages } from './locale/messages/desktopMessages.ts';
import type { ChatProviderId, DraftInput, Rating, StudioEditor } from '@opencharacter/core/studio';

/** Studio 홈 입력: 한 줄(또는 몇 줄) 설명과 종류. 모델을 고르면 그 모델이 초안을 채운다. */
export interface StudioCreateInput {
  text: string;
  kind: DraftInput['kind'];
  provider?: ChatProviderId;
  rating?: Rating;
  /** 비주얼노벨(이야기 종류에만). */
  format?: 'vn';
}

const MAX_TEXT = 8000;
const MAX_NAME = 40;

/** 홈 입력을 편집기 create 가 받는 초안 입력으로 바꾼다. 이름은 첫 줄 앞 40자다. */
export function studioDraftInput(input: StudioCreateInput): DraftInput {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > MAX_TEXT || (input.kind !== 'story' && input.kind !== 'character')) {
    throw new Error(desktopMessages('enterTheTypeCharacterAndRole'));
  }
  const name = Array.from(text.split('\n')[0]!.trim()).slice(0, MAX_NAME).join('');
  return { name, kind: input.kind, genre: input.kind, role: text, persona: text, lore: '',
    ...(input.provider && { provider: input.provider }), ...(input.rating && { rating: input.rating }),
    ...(input.kind === 'story' && input.format === 'vn' && { format: 'vn' as const }) };
}

/** studioCreate: 홈 입력으로 새 작품을 만들고 작품 id 를 돌려준다. 이야기 종류는 scaffold 가 첫 회차를 만든다. */
export function studioCreate(editor: Pick<StudioEditor, 'create'>, input: StudioCreateInput): Promise<string> {
  return editor.create(studioDraftInput(input));
}
