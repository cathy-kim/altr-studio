import { emailFromJwt, type ConnectionStatus, type StoredToken } from '@opencharacter/core/studio';

export type TokenDetails = Pick<ConnectionStatus, 'account' | 'expiresAt' | 'autoRefresh' | 'tokenHint'>;

/** 직접 API 키는 끝 4자리만 보인다. 짧은 키는 끝자리도 숨긴다(절반 가까이 드러나지 않게). */
function keyHint(key: string): string {
  return key.length >= 12 ? '••••' + key.slice(-4) : '••••';
}

/**
 * 저장된 토큰에서 화면에 보일 연결 정보만 뽑는다. 토큰 값 자체는 내보내지 않는다.
 * ChatGPT 는 토큰 JWT 의 이메일, 구독 로그인은 refresh token 유무(자동 갱신)와 만료 시각, 직접 API 는 키 끝자리.
 */
export function tokenDetails(id: 'chatgpt' | 'grok' | 'openai-compatible', token: StoredToken): TokenDetails {
  if (id === 'openai-compatible') return { tokenHint: keyHint(token.accessToken) };
  const account = id === 'chatgpt' ? emailFromJwt(token.accessToken) : undefined;
  return {
    autoRefresh: token.refreshToken !== undefined && token.refreshToken !== '',
    ...(account !== undefined && { account }),
    ...(token.expiresAt !== undefined && { expiresAt: token.expiresAt }),
  };
}
