// Stripe 호스팅 결제 주소 판정: 웹 구매·데스크톱(plugin-market.ts)·결제 화면이 같은 규칙을 쓴다.
// 마켓 서버는 STRIPE_MODE 에 따라 cs_test_(테스트) 또는 cs_live_(실결제) 세션을 만든다. 둘 다 받고,
// 나머지(https://checkout.stripe.com 오리진, 자격 증명 없는 주소, 세션 id 형식)는 그대로 엄격하게 본다.
// 렌더러 묶음에 들어가므로 zod 같은 값 의존성을 두지 않는다(데스크톱 렌더러 묶음 경계 시험이 본다).

export type StripeCheckoutMode = 'test' | 'live';

export const STRIPE_CHECKOUT_ORIGIN = 'https://checkout.stripe.com';

// Stripe id 는 영문·숫자·밑줄이다(서버 stripeId 와 같은 문자 집합). 접두사 뒤가 비어 있으면 받지 않는다.
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9_]{1,240}$/u;
const SESSION_IN_PATH = /(?:^|\/)cs_(test|live)_[A-Za-z0-9_]+(?:\/|$)/u;

/** 체크아웃 세션 id 의 모드. cs_test_·cs_live_ 가 아니거나 형식이 어긋나면 undefined. */
export function stripeSessionMode(sessionId: unknown): StripeCheckoutMode | undefined {
  if (typeof sessionId !== 'string') return undefined;
  const match = SESSION_ID.exec(sessionId);
  return match ? match[1] as StripeCheckoutMode : undefined;
}

/** Stripe 호스팅 결제 주소면 URL, 아니면 undefined: https://checkout.stripe.com 오리진이고 자격 증명이 없어야 한다. */
export function stripeCheckoutAddress(url: unknown): URL | undefined {
  if (typeof url !== 'string' || !URL.canParse(url)) return undefined;
  const address = new URL(url);
  if (address.origin !== STRIPE_CHECKOUT_ORIGIN || address.username || address.password) return undefined;
  return address;
}

/** 서버 checkout 응답({ sessionId, url })을 검사해 열어도 되는 결제 주소(href)를 돌려준다. 어긋나면 undefined. */
export function verifiedStripeCheckoutUrl(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  const { sessionId, url } = result as { sessionId?: unknown; url?: unknown };
  if (!stripeSessionMode(sessionId)) return undefined;
  return stripeCheckoutAddress(url)?.href;
}

/**
 * 이미 검사한 결제 주소의 경로에 든 세션 id 로 모드를 읽는다(화면 문구용: 테스트면 '테스트' 를 붙인다).
 * Stripe 호스팅 주소는 /c/pay/<세션 id> 꼴이다. 경로에서 읽을 수 없으면 undefined(화면은 테스트 표기 없이 그린다).
 */
export function stripeCheckoutUrlMode(url: string): StripeCheckoutMode | undefined {
  const address = stripeCheckoutAddress(url);
  if (!address) return undefined;
  const match = SESSION_IN_PATH.exec(address.pathname);
  return match ? match[1] as StripeCheckoutMode : undefined;
}
