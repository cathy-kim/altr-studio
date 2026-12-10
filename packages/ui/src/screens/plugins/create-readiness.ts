/**
 * 만들기 전 확인. 홈 입력 바에 도구 명령 없이 문장만 쓰면 실행 쪽은 '플러그인 명령 하나를 고르세요' 로 끝나고,
 * 그 오류는 화면 구석 한 줄로만 보였다(말없이 실패). 보내기 전에 무엇이 모자란지 알아내 입력 바가 알맞은 한 가지 행동을 내놓게 한다.
 */

/** 작품 종류마다 문장만 썼을 때 대신 붙이는 기본 만들기 도구(내장 플러그인 id). */
export const WORK_TOOLS = { character: 'character-sheet', story: 'worldbuilder' } as const;
export type WorkKind = keyof typeof WORK_TOOLS;

export interface ReadinessPlugin {
  id: string;
  command?: string | undefined;
  enabled: boolean;
  name?: string | undefined;
}

export type CreateReadiness =
  /** 바로 보낸다. `prefix` 는 문장 앞에 붙일 기본 도구 명령(공백 포함). 직접 명령을 쓴 경우는 빈 문자열. */
  | { state: 'ready'; prefix: string }
  /** AI 연결이 없다. 연결 창을 연다. */
  | { state: 'connect' }
  /** 기본 도구가 설치돼 있지 않다. 동의를 받아 설치한 뒤 만든다. */
  | { state: 'install'; pluginId: string }
  /** 설치돼 있지만 꺼져 있다. 켜고 만든다. */
  | { state: 'enable'; pluginId: string; name: string }
  /** 이 작품에서만 꺼 두었다. 스킬·도구에서 켜야 한다(여기서 몰래 켜지 않는다). */
  | { state: 'project-off'; name: string };

export function createReadiness({ text, workKind, plugins, projectDisabled, connected }: {
  text: string;
  workKind: WorkKind;
  plugins: ReadinessPlugin[];
  projectDisabled: string[];
  connected: boolean;
}): CreateReadiness {
  if (!connected) return { state: 'connect' };
  // 사용자가 '/' 명령을 직접 썼으면 그 명령의 확인(설치 안내·꺼짐 안내)은 기존 흐름이 맡는다.
  // '/' 한 글자는 아직 명령을 고르는 중이라 명령으로 치지 않는다.
  if (text.trim().split(/\s+/u).some(word => word.length > 1 && word.startsWith('/'))) return { state: 'ready', prefix: '' };
  const pluginId = WORK_TOOLS[workKind];
  const tool = plugins.find(plugin => plugin.id === pluginId);
  if (!tool?.command) return { state: 'install', pluginId };
  const name = tool.name ?? tool.command;
  // 작품에서 꺼 둔 도구는 전역으로 켜도 쓸 수 없으니 먼저 알린다(켜고 만들기로 작품 설정을 넘지 않는다).
  if (projectDisabled.includes(tool.command)) return { state: 'project-off', name };
  if (!tool.enabled) return { state: 'enable', pluginId, name };
  return { state: 'ready', prefix: tool.command + ' ' };
}
