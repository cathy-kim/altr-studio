// 팩 명령 이름(zod 없음). 렌더러(작품 올리기 화면)가 부른다. 매니페스트 스키마는 manifest-schema.ts 에 있다.
import { PATH_SEGMENT_ID } from '@brnd-corp/altr-pack';

export const RESERVED_COMMANDS = ['/humanize', '/세계관빌더', '/월드게임', '/캐릭터시트', '/첫장면', '/번역', '/검수', '/장면이미지', '/표지', '/bgm', '/목소리'] as const;

export async function packCommand(id: string): Promise<string> {
  if (!PATH_SEGMENT_ID.test(id)) throw new Error('팩 ID 형식을 확인하세요.');
  const command = '/' + id;
  if (RESERVED_COMMANDS.some(reserved => reserved === command)) return '/pack.' + id;
  if (id.length <= 62) return command;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  const suffix = Array.from(new Uint8Array(digest, 0, 8), byte => byte.toString(16).padStart(2, '0')).join('');
  return '/' + id.slice(0, 45) + '.' + suffix;
}
