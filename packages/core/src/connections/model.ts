import type { ChatProviderId } from '@brnd-corp/altr-pack';

/**
 * AI 연결(구독 로그인·직접 API)의 공용 타입. Studio 와 본 앱(Story)이 같이 쓴다.
 * 본 앱의 엔진 인터페이스는 이 파일을 다시 내보내기만 한다.
 */
export type ConnectionId = ChatProviderId;

/** Claude Code 에 넘기는 모델 별칭. 기본은 sonnet. opus 는 구독 사용 창을 더 빨리 쓴다. */
export const CLAUDE_MODELS = ['sonnet', 'opus', 'haiku'] as const;
export type ClaudeModel = (typeof CLAUDE_MODELS)[number];
export const DEFAULT_CLAUDE_MODEL: ClaudeModel = 'sonnet';
export function isClaudeModel(value: unknown): value is ClaudeModel {
  return typeof value === 'string' && (CLAUDE_MODELS as readonly string[]).includes(value);
}
/** settings.json 의 claudeModel. 없거나 모르는 값이면 기본값. */
export function claudeModelOf(settings: unknown): ClaudeModel {
  const value = typeof settings === 'object' && settings !== null ? (settings as Record<string, unknown>).claudeModel : undefined;
  return isClaudeModel(value) ? value : DEFAULT_CLAUDE_MODEL;
}

export interface ConnectionStatus {
  id: ConnectionId;
  connected: boolean;
  detail?: string;
  /** 저장된 토큰이 있지만 풀 수 없다(키체인 잠김·키 변경). 다시 로그인하면 복구된다. */
  unreadable?: boolean;
  /** 로그인한 계정 이메일. 알 수 있을 때만. */
  account?: string;
  /** 표시용 요금제 이름(예: Max 20x). */
  plan?: string;
  /** 로그인·토큰 만료 시각(epoch ms). */
  expiresAt?: number;
  /** 직접 API 키의 끝 4자리만(••••abcd). 그 이상은 화면에 내보내지 않는다. */
  tokenHint?: string;
  /** Claude: 앱이 만든 계정 폴더(app)인지, 사용자의 Claude Code 기본 로그인(external)인지. */
  managed?: 'app' | 'external';
  /** 직접 API 가 알려진 프리셋(Gemini AI Studio)을 가리킨다. 다시 연결할 때 그 프리셋 폼을 연다. */
  preset?: 'gemini' | 'anthropic';
  /** refresh token 이 있어 만료 전에 저절로 갱신된다. */
  autoRefresh?: boolean;
}

/** 화면에서 시작하는 구독 로그인. Claude 는 앱 전용 계정 폴더에 Claude Code 로그인을 띄우고, 직접 API 는 키 입력으로 연결한다. */
export type LoginId = 'chatgpt' | 'grok' | 'claude';
