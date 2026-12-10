/**
 * 이용약관·개인정보처리방침 버전의 정본. 값은 공개 이용약관·개인정보처리방침 문서의 시행일(YYYY-MM-DD)이다.
 * 약관이나 방침을 바꿔 시행일이 바뀌면 여기를 같이 올린다 — 서버는 현재 버전 동의만 받는다.
 */
export const LEGAL_VERSIONS = { terms: '2026-11-26', privacy: '2026-11-26' } as const;

/**
 * 가입 동의. 클라이언트가 /v1/auth/verify 에 함께 보내고, 동의 시각은 서버가 기록한다.
 * ageConfirmed 는 만 14세 이상 확인이다(약관 제4조, 방침 '만 14세 미만 아동').
 */
export interface SignupConsent { terms: string; privacy: string; ageConfirmed: true }

export function currentSignupConsent(): SignupConsent {
  return { terms: LEGAL_VERSIONS.terms, privacy: LEGAL_VERSIONS.privacy, ageConfirmed: true };
}

/** 현재 버전 약관·방침에 동의하고 만 14세 이상을 확인한 값만 참이다. */
export function isCurrentSignupConsent(value: unknown): value is SignupConsent {
  if (typeof value !== 'object' || value === null) return false;
  const consent = value as Record<string, unknown>;
  return consent.terms === LEGAL_VERSIONS.terms && consent.privacy === LEGAL_VERSIONS.privacy && consent.ageConfirmed === true;
}
