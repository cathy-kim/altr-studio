import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { open, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { ARCHIVE_LIMITS, buildOcplugin, canonicalJson, getLocale, parseManifest, PATH_SEGMENT_ID, PluginIdSchema, publicationHeaders, readZip, t,
  type CreditPort, type Listing, type MediaInput, type MediaOrder, type MediaQuote, type PluginApi, type PluginManifest, type RegisterInput, type StepUpRequest,
  type WorkExcerpt, isMarket, type Market, verifiedStripeCheckoutUrl } from '@opencharacter/core/studio';
import { createNodeMcpNetwork, createPluginManager, PluginStore, type BuiltinPorts } from '@opencharacter/node/studio';
import { localeSettings } from '@opencharacter/node/studio';
import type { PickFile } from './plugins-ipc.ts';
import { getPinnedProdKeys, isLocalDevUrl } from './prod-keys.ts';
import { importLocalSkill, importSkill, responseBytes } from './import-skill.ts';
import { createPluginConnections } from './plugin-connect.ts';
import type { HostedImages } from '@opencharacter/ui/studio-app';
import { PackRequestError, type PackTransport } from './pack-transport.ts';
import { refreshHostedTokens, type TokenStore } from './auth-store.ts';

declare const __BUILD_MARKET_ORIGIN__: string;

/**
 * 운영 마켓 오리진을 정한다. 빌드 때 고정한 값(`OC_MARKET_ORIGIN` → electron-vite define)이 있으면
 * 그것만 쓰고 실행 환경 변수는 보지 않는다. 고정 값이 없는 빌드(개발·e2e)에서만 실행 환경 변수를 읽는다.
 * 반드시 https 여야 한다. 둘 다 없으면 로컬/e2e 동작을 유지한다.
 */
export function resolveMarketOrigin(built: string | undefined, env: string | undefined): string | undefined {
  const v = built || env;
  if (!v) return undefined;
  if (!v.startsWith('https://')) throw new Error('OC_MARKET_ORIGIN must start with https://');
  return new URL(v).origin;
}

function builtMarketOrigin(): string | undefined {
  // 테스트처럼 define 주입이 없으면 ReferenceError → 고정 값 없음.
  try { return __BUILD_MARKET_ORIGIN__ || undefined; } catch { return undefined; }
}

/** 빌드 때 고정된 운영 마켓 오리진(없으면 개발 환경 변수). */
export const MARKET_ORIGIN: string | undefined = resolveMarketOrigin(builtMarketOrigin(), process.env.OC_MARKET_ORIGIN);

async function readArchive(path: string) {
  const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await fd.stat();
    if (!info.isFile() || info.size > ARCHIVE_LIMITS.bytes) throw new Error(desktopMessages('checkThePackageSize'));
    const bytes = Buffer.alloc(info.size + 1);
    let bytesRead = 0;
    while (bytesRead < bytes.length) {
      const chunk = await fd.read(bytes, bytesRead, bytes.length - bytesRead);
      if (!chunk.bytesRead) break;
      bytesRead += chunk.bytesRead;
    }
    if (bytesRead !== info.size) throw new Error(desktopMessages('packageHasChanged'));
    return bytes.subarray(0, bytesRead);
  } finally { await fd.close(); }
}

type Catalog = Pick<PluginApi, 'market' | 'detail' | 'review' | 'inspect' | 'install' | 'author' | 'wallet' | 'checkout' | 'saveCover' | 'authorSummary' | 'reviewWork'
  | 'authorConnect' | 'authorConnectOnboard' | 'authorPayouts'>;
interface MarketCommunity {
  counts(): Promise<Record<string, number>>;
  reviews(id: string): Promise<NonNullable<Listing['reviews']>>;
  flushInstalls(): Promise<void>;
  linkTarget(id: string): Promise<{ key: string; id: string } | undefined>;
  link(id: string, accountKey: string): Promise<void>;
}
// 게시·검사 거절 중 작가가 고칠 수 있는 원작 관계 규칙은 사유를 그대로 보여 준다.
const PUBLISH_REJECTIONS: Record<string, () => string> = {
  royalty_author_mismatch: () => desktopMessages('theOriginalAuthorAccountDoesNotMatchTheListing'),
  source_plugin_changed: () => desktopMessages('thisVersionMustUseTheSameOriginalWorkAs'),
  source_plugin_not_found: () => desktopMessages('originalListingNotFoundOrNotPublic'),
  invalid_source_plugin: () => desktopMessages('aListingCannotBeItsOwnOriginalWork'),
  derivative_not_allowed: () => desktopMessages('theOriginalWorkSPersonalUseLicenseDoesNot'),
  altr_source_required: () => desktopMessages('forAModifiedAltrPackEnterTheOriginalAltr'),
  // 서버는 두 경우 모두 author_mismatch 로 거절한다: manifest 의 author.id 가 로그인한 계정과 다를 때,
  // 상품 ID 가 이미 다른 작가의 상품일 때.
  author_mismatch: () => desktopMessages('thisAccountCannotPublishTheListingCheckAuthorId'),
};

/** 판매·정산 인증 단계 → 서버 경로(/v1/ 아래). */
const STEP_UP_PATHS: Record<StepUpRequest['action'], string> = {
  'phone-start': 'account/phone/start', 'phone-check': 'account/phone/check',
  'email-start': 'account/step-up/email/start', 'email-check': 'account/step-up/email/check',
};

const CONNECT_ONBOARD = 'authors/me/connect/onboard';
// 온보딩 거절 가운데 화면이 문구를 골라 보여 줄 코드는 그대로 넘긴다.
const CONNECT_ONBOARD_CODES = new Set(['step_up_required', 'stripe_payouts_disabled', 'residence_country_locked', 'connect_account_locked', 'invalid_residence_country']);
// Account Link 는 Stripe 가 호스팅하는 온보딩 주소만 바깥 브라우저로 연다.
function stripeConnectLink(value: unknown): string {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : undefined;
  if (url?.origin !== 'https://connect.stripe.com') throw new Error(desktopMessages('marketRequestFailedHttp') + '502)');
  return url.href;
}

/**
 * 실패 응답을 오류로 바꾼다. 서버가 요청 언어로 준 사유(error.message)가 있으면 상태 숫자 뒤에 붙인다.
 * 예: "마켓 요청 실패 (HTTP 403: 성인 인증이 필요합니다.) [adult_verification_required]". 사유가 없으면 예전처럼 숫자만 둔다.
 * 서버 오류 코드(error.code)가 있으면 다른 IPC 경로와 같이 끝에 " [code]" 로 붙인다: IPC 를 지나면 오류 종류가 사라져 화면은 문구 끝에서 코드를 읽는다(ui labels errorCode).
 */
export async function marketHttpError(response: Response): Promise<Error> {
  // 앞에서 오류 코드를 보려고 본문을 이미 읽은 경로도 있다. 그때는 사유 없이 숫자만 둔다.
  const body = response.bodyUsed ? null : await response.clone().json().catch(() => null) as { error?: { message?: unknown; code?: unknown } } | null;
  const message = body?.error?.message;
  const code = body?.error?.code;
  const reason = typeof message === 'string' && message.trim() ? ': ' + message.trim().slice(0, 200) : '';
  const suffix = typeof code === 'string' && /^[a-z_]{1,64}$/.test(code) ? ' [' + code + ']' : '';
  return new Error(desktopMessages('marketRequestFailedHttp') + response.status + reason + ')' + suffix);
}

export function offlineMarket(error: unknown) {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'TypeError' && error.message === 'fetch failed');
}
type WalletUsage = NonNullable<Awaited<ReturnType<NonNullable<PluginApi['wallet']>>>>['usage'];
type Entitlements = NonNullable<Parameters<typeof createPluginManager>[0]['entitlements']>;
type MarketRequest = (path: string, init?: RequestInit) => Promise<Response>;
type PublicationConsent = Pick<RegisterInput, 'originConfirmed' | 'licenseConfirmed' | 'legacyDraftConfirmed'>;

/**
 * 본 앱이 끼우는 마켓 확장(구현은 비공개). Studio 단독 빌드는 끼우지 않는다: 지갑 기록이 없고,
 * 구매 권한(이용권)이 필요한 플러그인·팩은 설치하지 않으며(무료만), 크레딧 표지와 로컬 작품 게시 묶기도 없다.
 */
export interface MarketPorts {
  /** 지갑 계정과 구독 사용 기록(대화 저장소 db.sqlite). path 는 그 파일, env 는 로컬 서버 계정 범위다. */
  wallet?(path: string, env: NodeJS.ProcessEnv): { setAccount(account: string | null): void; usage(account?: string): WalletUsage };
  /** 플러그인·팩 구매 권한(이용권) 검사. 서버 이용권 조회를 fetch 로 한다. */
  entitlements?(options: { store: PluginStore; subject: string; namespace?: string; keys: ReturnType<PluginStore['keys']>; base: string; fetch: typeof fetch }): Entitlements;
  /** 크레딧으로 그리는 웹툰 표지. */
  coverCredit?(home: string, request: MarketRequest): Promise<NonNullable<BuiltinPorts['coverCredit']>>;
  /** 로컬 작품을 마켓 게시용 파일로 묶는다(작품 전체 .ocpack, 발췌본). */
  publish?: {
    bundle(home: string, packId: string, listing: PluginManifest, consent?: PublicationConsent): Promise<Uint8Array>;
    excerpt(home: string, packId: string, listing: PluginManifest, target: WorkExcerpt, characterId?: string, consent?: RegisterInput): Promise<Record<string, Uint8Array>>;
  };
}

/** 마켓 서버 요청 길(계정 토큰·시장 헤더를 붙이는 fetch). 본 앱이 셀카 구매 같은 확장 요청에 쓴다. */
export interface HostedFetch {
  fetch: typeof fetch;
  /** 서버 오리진. 없으면 서버가 설정되지 않았다. */
  base?: string;
  /** 이 마켓 연결이 이미지·셀카 요청에 붙이는 머리글(세션 id). */
  headers: Record<string, string>;
}

interface DesktopImages extends HostedImages {
  generate(input: Parameters<HostedImages['generate']>[0], device?: string): ReturnType<HostedImages['generate']>;
}
export function desktopMarket(store: PluginStore, pick: PickFile, env: NodeJS.ProcessEnv, isolated = false,
  openUrl: (url: string) => Promise<void> = async () => { throw new Error(desktopMessages('noSignInBrowserAvailable')); },
  pickCoverDestination?: () => Promise<string | null>, developerMode = false,
  isPackaged = true, tokenStore?: TokenStore, onSignedOut?: () => void,
  confirmStdio?: Parameters<typeof createPluginManager>[0]['confirmStdio'],
  onMarketLocked?: (lock: { requested: Market; applied: Market; until: string }) => void, ports: MarketPorts = {}): {
  manager: ReturnType<typeof createPluginManager>; catalog: Catalog; images: DesktopImages; credits?: CreditPort; mcp: ReturnType<typeof createPluginConnections>; community?: MarketCommunity;
  packs: PackTransport;
  imageUsage?: { scope: string; read(id: string, month: string): Promise<number | undefined> };
  cover(id: string, version: string): Promise<Response>;
  coverCredit?(home: string): Promise<NonNullable<BuiltinPorts['coverCredit']>>;
  media: { quote(input: MediaInput): Promise<MediaQuote>; generate(input: MediaOrder): Promise<{ audio: string }> };
  hosted: HostedFetch;
  shareRequest?: (path: string, init?: RequestInit) => Promise<Response>;
} {
  const mcp = createPluginConnections(store.home, createNodeMcpNetwork(), openUrl, isolated, env);
  const base = env.OC_SERVER_URL;
  // 127.0.0.1/localhost/[::1] 로컬 서버만 local-dev 범위; https 호스팅 서버와 서버 없음은 prod 범위
  const isLocalServer = !isPackaged && isLocalDevUrl(base);
  const bearer = env.OC_SERVER_BEARER;
  const subject = env.OC_SERVER_ACCOUNT_ID ?? 'dev';
  // 운영 마켓은 세션 토큰의 계정으로 요청을 받는다. 계정 확인·X-OC-Account·이용권 주체도 로그인한 계정이어야 한다.
  const currentSubject = async () => MARKET_ORIGIN && tokenStore && env.OC_SERVER_ACCOUNT_ID === undefined
    ? (await tokenStore.read())?.accountId ?? subject : subject;
  const walletEnv = { OC_SERVER_URL: base, OC_SERVER_BEARER: bearer, OC_SERVER_ACCOUNT_ID: env.OC_SERVER_ACCOUNT_ID };
  const wallet = ports.wallet?.(join(store.home, 'db.sqlite'), walletEnv);
  // 운영 모드에서는 MARKET_ORIGIN 을 오리진으로, 로컬/e2e 에서는 OC_SERVER_URL 을 오리진으로 쓴다.
  const origin = MARKET_ORIGIN ?? (base && new URL(base).origin);
  const scope = 'account:' + JSON.stringify([origin, subject]);
  const credentialScope = createHash('sha256').update(JSON.stringify([origin, subject, bearer])).digest('hex');
  const preferences = localeSettings(store.home);
  const currentMarket = async () => (await preferences.read()).market;
  // 서버가 쿨다운으로 요청 헤더를 무시하면 적용 시장이 로컬 설정과 다르다. 로컬 설정은 건드리지 않고 마지막 적용 시장만 기억한다.
  let appliedMarket: Market | undefined;
  // 온보딩이 끝나기 전에는 시장을 서버에 저장시키지 않는다(첫 저장은 최종 언어로 일어나야 한다).
  const marketToSend = async () => { const s = await preferences.read(); return s.needsOnboarding ? undefined : s.market; };
  let announcedLock: string | undefined;
  const noteApplied = (response: Response, sent: Headers) => {
    const value = response.headers.get('X-OC-Market-Applied');
    if (isMarket(value)) appliedMarket = value;
    const until = response.headers.get('X-OC-Market-Locked-Until');
    const requested = sent.get('X-OC-Market');
    if (isMarket(value) && isMarket(requested) && requested !== value && until && until !== announcedLock) {
      announcedLock = until;
      onMarketLocked?.({ requested, applied: value, until });
    }
    return response;
  };

  /**
   * 운영 마켓(MARKET_ORIGIN) 전용 fetch.
   * 토큰 저장소에서 accessToken 을 읽어 Bearer 로 붙인다.
   * 401 → refreshToken 으로 갱신(single-flight) 후 1회 재시도 → 그래도 401 이면 토큰 삭제 + signed-out.
   * 네트워크 에러(TypeError 등)에서는 토큰을 삭제하지 않는다.
   */
  const fetchHosted: typeof fetch = async (url, init) => {
    if (!MARKET_ORIGIN || new URL(String(url)).origin !== MARKET_ORIGIN) {
      throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    }
    const makeHeaders = async (): Promise<Headers> => {
      const headers = new Headers(init?.headers);
      headers.set('Accept-Language', getLocale());
      const sentMarket = await marketToSend();
      if (sentMarket) headers.set('X-OC-Market', sentMarket);
      const tokens = tokenStore ? await tokenStore.read() : null;
      if (tokens) headers.set('Authorization', 'Bearer ' + tokens.accessToken);
      return headers;
    };
    const doFetch = async (headers: Headers) =>
      fetch(url, { ...init, headers, redirect: 'error', signal: init?.signal ?? AbortSignal.timeout(15_000) });
    const sentHeaders = await makeHeaders();
    let response = noteApplied(await doFetch(sentHeaders), sentHeaders);
    if (response.status === 401 && tokenStore) {
      const tokens = await tokenStore.read();
      if (tokens) {
        // refreshToken 으로 갱신한다. 릴레이와 같은 refresh 를 공유한다(오리진별 single-flight, auth-store).
        const refreshed = await refreshHostedTokens(tokenStore, MARKET_ORIGIN, onSignedOut);
        // 갱신이 네트워크 문제로 끝내 안 됐는데 토큰은 남아 있으면(로그아웃 아님) 401 을 그대로 올리지 않는다.
        // 연결 오류로 넘겨 오프라인 처리 경로(목록은 내장 작품, 지갑은 remoteUnavailable)를 타게 한다.
        if (!refreshed && await tokenStore.read()) throw new TypeError('fetch failed');
        if (refreshed) {
          const retryHeaders = await makeHeaders();
          response = noteApplied(await doFetch(retryHeaders), retryHeaders);
          // 재시도도 401 이면 토큰 삭제
          if (response.status === 401) {
            await tokenStore.delete();
            onSignedOut?.();
          }
        }
      }
    }
    return response;
  };

  const fetchLocal: typeof fetch = async (url, init) => {
    if (!base || !bearer || !/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(base)
      || new URL(String(url)).origin !== new URL(base).origin) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    const headers = new Headers(init?.headers);
    headers.set('Accept-Language', getLocale());
    headers.set('Authorization', 'Bearer ' + bearer);
    const sentMarket = await marketToSend();
    if (sentMarket) headers.set('X-OC-Market', sentMarket);
    const response = noteApplied(await fetch(url, { ...init, headers, redirect: 'error', signal: init?.signal ?? AbortSignal.timeout(15_000) }), headers);
    if (response.status === 401 || (response.status === 403 && (
      ['/v1/account', '/v1/wallet'].includes(new URL(String(url)).pathname) ||
      (await response.clone().json().catch(() => null))?.error?.code === 'account_mismatch'))) {
      wallet?.setAccount(null);
    }
    return response;
  };

  // 운영 오리진이 설정되어 있으면 fetchHosted, 아니면 fetchLocal 을 쓴다.
  const fetchActive: typeof fetch = MARKET_ORIGIN ? fetchHosted : fetchLocal;
  async function request(path: string, init?: RequestInit, notFoundMessage?: string) {
    const serverBase = MARKET_ORIGIN ?? base;
    if (!serverBase) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    const response = await fetchActive(new URL('/v1/' + path, serverBase), init);
    if (!response.ok) {
      if (response.status === 404 && notFoundMessage) throw new Error(notFoundMessage);
      if (path === 'checkout' && (response.status === 409 || response.status === 400)) {
        const code = (await response.json().catch(() => null))?.error?.code;
        if (code === 'checkout_price_changed' || code === 'invalid_coupon' || code === 'not_purchasable') throw new Error('checkout_price_changed');
        if (code === 'checkout_pending_other_terms') throw new Error(desktopMessages('anotherPaymentIsInProgressForADifferentAmount'));
      }
      if (response.status === 403 && path.endsWith('/review')) {
        const code = (await response.json().catch(() => null))?.error?.code;
        if (code === 'review_too_early') throw new Error(desktopMessages('reviewAvailableADayAfterInstall'));
      }
      if (path === CONNECT_ONBOARD && (response.status === 409 || response.status === 403 || response.status === 503 || response.status === 400)) {
        const code = (await response.clone().json().catch(() => null))?.error?.code;
        if (code === 'payout_country_unsupported') return response;
        if (typeof code === 'string' && CONNECT_ONBOARD_CODES.has(code)) throw new Error(code);
      }
      if (path === 'plugins' || path === 'plugins/inspect') {
        const code = (await response.json().catch(() => null))?.error?.code;
        // 첫 유료 게시의 판매 인증 요구는 화면이 인증 단계를 열도록 코드 그대로 넘긴다.
        if (path === 'plugins' && code === 'step_up_required') throw new Error('step_up_required');
        const reason = typeof code === 'string' && Object.hasOwn(PUBLISH_REJECTIONS, code) ? PUBLISH_REJECTIONS[code]?.() : undefined;
        if (reason) throw new Error(reason + ' (' + code + ')');
      }
      if (path.startsWith('account/phone/') || path.startsWith('account/step-up/')) {
        // 판매 인증 오류(번호 형식·코드 틀림·한도 등)는 서버가 요청 언어로 준 문구를 그대로 보여 준다.
        const message = (await response.json().catch(() => null))?.error?.message;
        if (typeof message === 'string' && message) throw new Error(message);
      }
      throw await marketHttpError(response);
    }
    return response;
  }
  const marketAccountKey = base && bearer ? createHash('sha256').update(base).update('\0').update(bearer).digest('hex') : undefined;
  const serverBase = MARKET_ORIGIN ?? base;
  // 이용권 검사가 없으면(Studio 단독 빌드) 유료 플러그인·팩은 설치하지 않는다(FAIL CLOSED, 무료만).
  const entitlements = (subject: string, keys: ReturnType<PluginStore['keys']>, namespace?: string) =>
    ports.entitlements?.({ store, subject, keys, base: serverBase!, fetch: fetchActive, ...(namespace !== undefined && { namespace }) });
  // 확인 창이 연결되지 않았으면 stdio 플러그인은 설치하지 않는다(FAIL CLOSED). createPluginManager 쪽은 필수 타입이다.
  const localEntitlements = isLocalServer ? entitlements(env.OC_SERVER_ACCOUNT_ID ?? 'dev', store.keys().filter(k => k.scope === 'local-dev' && !k.revoked)) : undefined;
  const manager = createPluginManager({ store, confirmStdio: confirmStdio ?? (async () => false), marketAccountKey: marketAccountKey && (async () => {
    try { return (await identify(marketAccountKey)).key; }
    catch (error) {
      if (!offlineMarket(error)) throw error;
      return store.state().marketAccounts?.[marketAccountKey] ?? 'unverified:' + marketAccountKey;
    }
  }), developerMode: developerMode || env.OC_PLUGIN_DEVELOPER_MODE === '1', keyScope: isLocalServer ? 'local-dev' : 'prod',
    ...(isLocalServer ? localEntitlements && { entitlements: localEntitlements }
      : { pinnedPublicKeys: getPinnedProdKeys(isPackaged) }) });
  mcp.attachManager(manager);
  function resource(id: string) {
    if (!PluginIdSchema.safeParse(id).success) throw new Error(desktopMessages('invalidPluginId'));
    return 'plugins/' + encodeURIComponent(id);
  }
  function packResource(id: string, by: 'pack' | 'product' = 'product') {
    if (!PATH_SEGMENT_ID.test(id)) throw new Error(desktopMessages('invalidPackId'));
    return 'packs/' + (by === 'pack' ? 'by-pack/' : '') + encodeURIComponent(id);
  }
  let identity: Promise<void> | undefined;
  function confirmAccount() {
    const serverBase = MARKET_ORIGIN ?? base;
    if (!identity) identity = (async () => {
      if (!serverBase) throw new PackRequestError(503, undefined);
      const expected = await currentSubject();
      const res = await fetchActive(new URL('/v1/account', serverBase));
      if (!res.ok) throw new PackRequestError(res.status, res.status === 401 || res.status === 403 ? 'account_mismatch' : undefined);
      const account = await res.json();
      if (account?.id !== expected) {
        wallet?.setAccount(null);
        throw new PackRequestError(403, 'account_mismatch');
      }
      wallet?.setAccount(typeof account.accountId === 'string' && account.accountId.trim() ? account.accountId : null);
    })().finally(() => { identity = undefined; });
    return identity;
  }
  async function packResponse(path: string, body?: object) {
    const serverBase = MARKET_ORIGIN ?? base;
    if (!serverBase) throw new Error(desktopMessages('setUpTheLocalPackStoreConnection'));
    await confirmAccount();
    const res = await fetchActive(new URL('/v1/' + path, serverBase), {
      headers: { 'X-OC-Account': encodeURIComponent(await currentSubject()), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    if (!res.ok) {
      const failure = await res.json().catch(() => null);
      throw new PackRequestError(res.status, typeof failure?.error?.code === 'string' ? failure.error.code : undefined);
    }
    return res;
  }
  // 운영 마켓 팩의 서명·이용권은 저장소의 prod 키로 검증한다. 설치본은 키를 받아 둔 적이 없어 unknown_key 로 막혔다.
  // 서버가 알려 준 키 가운데 빌드에 고정한 공개 키와 같은 것만 kid 와 함께 저장한다.
  let prodKeySync: Promise<void> | undefined;
  function syncProdKeys(): Promise<void> {
    if (isLocalServer || !(MARKET_ORIGIN ?? base)) return Promise.resolve();
    const pinned = getPinnedProdKeys(isPackaged);
    if (pinned.length === 0 || store.keys().some(k => k.scope === 'prod' && pinned.includes(k.publicKey))) return Promise.resolve();
    prodKeySync ??= (async () => {
      const served: unknown = await (await request('keys')).json();
      const keys = (Array.isArray(served) ? served : []).flatMap((k: unknown) => {
        const key = k as { kid?: unknown; scope?: unknown; publicKey?: unknown; revoked?: unknown } | null;
        if (!key || typeof key.kid !== 'string' || !key.kid || key.scope !== 'prod' || typeof key.publicKey !== 'string'
          || !pinned.includes(key.publicKey)) return [];
        return [{ kid: key.kid, scope: 'prod' as const, publicKey: key.publicKey, ...(key.revoked === true && { revoked: true }) }];
      });
      if (keys.length) await store.importTrustedKeys([...store.keys().filter(k => k.scope !== 'prod'), ...keys]);
    })().finally(() => { prodKeySync = undefined; });
    return prodKeySync;
  }
  const packs: PackTransport = {
    currentMarket,
    appliedMarket: () => appliedMarket,
    scope,
    credentialScope, confirmAccount,
    origin: base ? new URL(base).origin : 'local',
    async requireOwnership(item) {
      if (!(MARKET_ORIGIN ?? base)) throw new Error(desktopMessages('setUpYourPackStoreAccount'));
      await syncProdKeys();
      const entScope = isLocalServer ? 'local-dev' : 'prod';
      const pinnedForEnt = isLocalServer ? undefined : getPinnedProdKeys(isPackaged);
      const entKeys = store.keys().filter(k => k.scope === entScope && !k.revoked &&
        (entScope !== 'prod' || pinnedForEnt === undefined || pinnedForEnt.includes(k.publicKey)));
      const owned = entitlements(await currentSubject(), entKeys, credentialScope);
      if (!owned) throw new PackRequestError(403);
      await owned.require(item.pluginId, item.version, item.rating === '19');
    },
    async verify(zip, item) { await syncProdKeys(); return manager.readMarketPack(zip, item); },
    async packMarket(adult) {
      if (!(MARKET_ORIGIN ?? base)) return [];
      return (await packResponse('packs?adult=' + (adult ? '1' : '0'))).json();
    },
    async packListing(id, by) {
      if (!(MARKET_ORIGIN ?? base)) return null;
      try { return await (await packResponse(packResource(id, by))).json(); }
      catch (error) {
        if (error instanceof PackRequestError && error.status === 404) return null;
        throw error;
      }
    },
    async download(id) { return responseBytes(await packResponse(packResource(id) + '/download'), ARCHIVE_LIMITS.bytes); },
    async lookupHold(id, turnId) { return (await packResponse(packResource(id) + '/turns/' + encodeURIComponent(turnId))).json(); },
    async hold(id, input) { return (await packResponse(packResource(id) + '/turns/hold', input)).json(); },
    async finish(id, action, holdId) { await packResponse(packResource(id) + '/turns/' + action, { holdId }); },
  };
  let selected: { key: string; path: string } | undefined;
  const sourceApi = (path?: string) => manager.fromSource(async src => {
    if ('file' in src && path) return { zip: await readArchive(path), origin: 'file' };
    if ('skillFile' in src && path) return importLocalSkill(path, src.skillFile);
    if ('mcpUrl' in src || 'localCommand' in src) return mcp.archive(src);
    if ('skillUrl' in src) {
      if (isolated) throw new Error(desktopMessages('externalSkillsCannotBeImportedInIsolatedMode'));
      return importSkill(src.skillUrl);
    }
    if (!('market' in src)) throw new Error(desktopMessages('selectTheOcpluginFromTheMarketOrTheFile'));
    const listing = await marketDetail(src.market);
    const response = await request(resource(src.market) + '/download?version=' + encodeURIComponent(listing.version));
    const data = await responseBytes(response, ARCHIVE_LIMITS.bytes);
    const raw = JSON.parse(new TextDecoder().decode(readZip(data)['plugin.json']));
    if (raw.id !== src.market || raw.version !== listing.version) throw new Error(desktopMessages('packageDoesNotMatchTheRequest'));
    return { zip: data, origin: 'market' };
  });
  const excerptId: NonNullable<PluginApi['author']['excerptId']> = async (packId, target, characterId) => {
    const params = new URLSearchParams({packId,target});
    if (target === 'character' && characterId) params.set('characterId', characterId);
    const result = await (await request('plugins/excerpts/identity?' + params)).json();
    if (typeof result.id !== 'string' || !PATH_SEGMENT_ID.test(result.id)) throw new Error(desktopMessages('couldNotVerifyTheExcerptListing'));
    return result.id;
  };
  async function marketDetail(id: string): ReturnType<PluginApi['detail']> {
    const locale = getLocale();
    const unavailable = t('builtin.editionUnavailable', {}, locale);
    const item: Awaited<ReturnType<PluginApi['detail']>> = await (await request(resource(id) + '?locale=' + locale, undefined, unavailable)).json();
    if ((item.language ?? 'ko') !== locale) throw new Error(unavailable);
    return item;
  }
  // 서버는 설치한 계정만 별점·리뷰를 받는다. 대기 중인 설치 보고를 먼저 비우되, 실패해도 보내기를 막지 않고 서버 판정에 맡긴다.
  async function flushBeforeReview() {
    try { await community?.flushInstalls(); } catch { /* 서버가 403 으로 판정한다 */ }
  }
  const catalog: Catalog = {
    async authorSummary(period) { return (await request('authors/me/summary?period=' + encodeURIComponent(period))).json(); },
    async authorConnect() { return (await request('authors/me/connect')).json(); },
    async authorConnectOnboard(residenceCountry) {
      const response = await request(CONNECT_ONBOARD, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ residenceCountry }) });
      if (response.status === 409) return { refused: 'payout_country_unsupported' };
      const url = stripeConnectLink((await response.json())?.url);
      await openUrl(url);
      return { url };
    },
    async authorPayouts() { return (await request('authors/me/payouts')).json(); },
    async reviewWork(id, stars) {
      await flushBeforeReview();
      await request(resource(id) + '/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stars }) });
    },
    async wallet() {
      const local = () => ({ localOnly: true as const, balance: 0, monthlySpend: 0, purchases: [], topups: [], usage: wallet?.usage() ?? [] });
      if (!(MARKET_ORIGIN ?? base)) return local();
      let response: Response;
      try { response = await fetchActive(new URL('/v1/wallet', (MARKET_ORIGIN ?? base)!), {
        headers: walletEnv.OC_SERVER_ACCOUNT_ID ? { 'X-OC-Account': encodeURIComponent(walletEnv.OC_SERVER_ACCOUNT_ID) } : {},
      }); }
      catch (error) {
        if (error instanceof TypeError || (error instanceof Error && ['TimeoutError','AbortError'].includes(error.name))) {
          return { ...local(), remoteUnavailable: true };
        }
        throw error;
      }
      if (response.status >= 500) return { ...local(), remoteUnavailable: true };
      if (!response.ok) {
        throw await marketHttpError(response);
      }
      const snapshot: Awaited<ReturnType<NonNullable<PluginApi['wallet']>>> & { accountId?: string } = await response.json();
      if (typeof snapshot.accountId !== 'string' || !snapshot.accountId.trim()) {
        wallet?.setAccount(null);
        throw new Error(desktopMessages('couldNotVerifyWalletAccount'));
      }
      wallet?.setAccount(snapshot.accountId);
      const usage = wallet?.usage(snapshot.accountId) ?? [];
      return { ...snapshot, usage: [...snapshot.usage, ...usage].sort((a, b) => b.at - a.at).slice(0, 100) };
    },
    async saveCover(receiptId) {
      if (typeof receiptId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(receiptId)) {
        throw new Error(desktopMessages('checkCoverUsageHistory'));
      }
      if (!pickCoverDestination) throw new Error(desktopMessages('coverSavingIsUnavailable'));
      const path = await pickCoverDestination();
      if (!path) return null;
      if (extname(path).toLowerCase() !== '.png') throw new Error(desktopMessages('saveAsPng'));
      const response = await request('covers/receipts/' + receiptId + '/image');
      if (response.headers.get('content-type')?.split(';')[0] !== 'image/png') {
        await response.body?.cancel();
        throw new Error(desktopMessages('couldNotRetrieveTheCoverImage'));
      }
      const bytes = await responseBytes(response, 24 * 1024 * 1024);
      const temp = join(dirname(path), '.cover-' + randomUUID());
      const fd = await open(temp, 'wx', 0o600);
      try {
        try { await fd.writeFile(bytes); } finally { await fd.close(); }
        await rename(temp, path);
      } finally { await rm(temp, { force: true }); }
      return path;
    },
    async checkout(order, key) {
      const response = await request('checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify(order) });
      // 웹과 같은 판정(core verifiedStripeCheckoutUrl): 테스트(cs_test_)·실결제(cs_live_) 세션의 Stripe 호스팅 결제 주소만 연다.
      const url = verifiedStripeCheckoutUrl(await response.json().catch(() => null));
      if (!url) throw new Error(desktopMessages('couldNotVerifyPaymentUrl'));
      return url;
    },
    async market(query) {
      if (!(MARKET_ORIGIN ?? base)) return [];
      const locale = getLocale();
      const params = new URLSearchParams({ q: query?.query ?? '', adult: query?.adult ? '1' : '0', sort: 'popular', locale });
      const items: Listing[] = await (await request('plugins?' + params)).json();
      return items.filter(item => (item.language ?? 'ko') === locale);
    },
    detail: marketDetail,
    async review(id, rating, body) {
      await flushBeforeReview();
      await request(resource(id) + '/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rating, body }) });
    },
    async inspect(src) {
      if (!('file' in src) && !('skillFile' in src)) return sourceApi().inspect(src);
      selected = undefined;
      const path = await pick('file' in src ? 'archive' : src.skillFile);
      if (!path) throw new Error(desktopMessages('packageSelectionCanceled'));
      const preview = await sourceApi(path).inspect(src);
      selected = { key: canonicalJson(src), path };
      return preview;
    },
    async install(src, consent, target, scope) {
      if (!('file' in src) && !('skillFile' in src)) return sourceApi().install(src, consent, target, scope);
      const file = selected;
      selected = undefined;
      if (!file || file.key !== canonicalJson(src)) throw new Error('INSTALL_TARGET_CHANGED');
      return sourceApi(file.path).install(src, consent, target, scope);
    },
    author: {
      excerptId,
      async sellingCount() { return (await request('authors/me/selling-count')).json(); },
      async register(input) {
        // Studio 게시는 작가 id 를 따로 묻지 않는다: 로그인한 마켓 계정이 작가다.
        const raw = input.authorFromAccount && input.manifest && typeof input.manifest === 'object' && 'author' in input.manifest
          ? { ...input.manifest, author: { ...(input.manifest.author as object), id: await currentSubject() } } : input.manifest;
        const parsed = parseManifest(raw, { origin: 'market' });
        if (!parsed.ok) throw new Error(desktopMessages('invalidWorkDetails'));
        const manifest = parsed.manifest;
        if (input.excerpt && !input.localPackId) throw new Error(desktopMessages('selectASourcePackForTheExcerpt'));
        let files: Record<string, Uint8Array> = {};
        if (input.localPackId !== undefined) {
          if (!ports.publish) throw new Error(desktopMessages('localPackPublishingIsUnavailable'));
          if (input.excerpt) {
            const expectedId = await excerptId(input.localPackId, input.excerpt, input.characterId);
            if (manifest.id !== expectedId) throw new Error(desktopMessages('excerptListingIdDoesNotMatchTheSelectedSource'));
            files = await ports.publish.excerpt(store.home,input.localPackId,manifest,input.excerpt,input.characterId,input);
          } else files['pack.ocpack'] = await ports.publish.bundle(store.home, input.localPackId, manifest, input);
        } else if (manifest.contains.skills.length || Object.keys(manifest.files ?? {}).length) {
          const path = await pick('archive');
          if (!path) throw new Error(desktopMessages('packageSelectionCanceled'));
          files = readZip(await readArchive(path));
          const companion = JSON.parse(new TextDecoder().decode(files['plugin.json']));
          if (companion.id !== manifest.id || companion.version !== manifest.version) throw new Error(desktopMessages('selectedWorkOrVersionDiffers'));
          delete files['plugin.json'];
        }
        const archive = await buildOcplugin({ manifest, origin: 'market', files: Object.entries(files).map(([path, bytes]) => ({ path, bytes })) });
        if (manifest.files && canonicalJson(archive.manifest.files) !== canonicalJson(manifest.files)) throw new Error(desktopMessages('workFileHashMismatch'));
        const headers = publicationHeaders({ ...input, adultConfirmed: manifest.permissions.adult && input.adultConfirmed });
        return (await request(input.inspectOnly ? 'plugins/inspect' : 'plugins', { method: 'POST', headers, body: Buffer.from(archive.zip) })).json();
      },
      async ledger(period) { return (await request('authors/me/ledger?period=' + encodeURIComponent(period))).json(); },
      async stepUp(input) {
        const path = typeof input?.action === 'string' && Object.hasOwn(STEP_UP_PATHS, input.action) ? STEP_UP_PATHS[input.action] : undefined;
        if (!path) throw new Error(desktopMessages('unknownPluginRequest'));
        const { action: _action, ...body } = input;
        return (await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      },
    },
  };
  function credit(action: string, body: object) {
    return fetchActive(new URL('/v1/credits/' + action, serverBase), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  }
  async function finish(action: 'capture' | 'release', input: object) {
    const res = await credit(action, input);
    if (res.status === 409) return { ok: false, code: 409 } as const;
    if (!res.ok) throw new Error(desktopMessages('creditSettlementFailed'));
    const { balance } = await res.json();
    if (!Number.isSafeInteger(balance)) throw new Error(desktopMessages('invalidBalance'));
    return { ok: true, balance } as const;
  }
  const credits: CreditPort = {
    async hold(input) {
      const res = await credit('hold', input);
      if (res.status === 402) return { ok: false, code: 402 };
      if (!res.ok) throw new Error(desktopMessages('creditHoldFailed'));
      const { holdId, amountKrw } = await res.json();
      if (typeof holdId !== 'string' || !Number.isFinite(amountKrw)) throw new Error(desktopMessages('invalidCreditHold'));
      return { ok: true, holdId, amountKrw };
    },
    capture: input => finish('capture', input), release: input => finish('release', input),
  };
  function linkCandidate(state: ReturnType<PluginStore['state']>, id: string, aliases?: string[]) {
    const entry = state.plugins.find(p => p.id === id);
    if (entry && (entry.trust !== 'builtin' && entry.trust !== 'verified' || entry.marketAccountKey === null ||
        entry.marketAccountKey?.startsWith('market:'))) return;
    const pending = Object.entries(state.pendingInstallReports ?? {}).filter(([, ids]) => ids.includes(id));
    if (!entry?.marketAccountKey && !pending.length) return entry ? { entry } : undefined;
    const candidates = entry?.marketAccountKey ? [entry.marketAccountKey] : pending.map(([key]) => key);
    const pendingKey = candidates.find(key => {
      const alias = key.replace(/^unverified:/, '');
      return /^[a-f0-9]{64}$/.test(alias) && (!aliases || aliases.includes(alias));
    });
    if (pendingKey) return { entry, pendingKey };
  }
  async function identify(session: string) {
    const { key, id, aliases } = await (await request('account')).json();
    if (typeof id !== 'string' || !id || typeof key !== 'string' || !/^market:[a-f0-9]{64}$/.test(key) || !Array.isArray(aliases) ||
        !aliases.every(alias => typeof alias === 'string' && /^[a-f0-9]{64}$/.test(alias))) {
      throw new Error(desktopMessages('couldNotVerifyMarketAccount'));
    }
    await store.write(() => {
      const state = store.state(true);
      const accounts = state.marketAccounts ??= {};
      if (accounts[session] === key) return;
      accounts[session] = key;
      store.saveState(state);
    });
    return { key, id, aliases };
  }
  const community: MarketCommunity | undefined = !marketAccountKey ? undefined : {
    async linkTarget(id) {
      if (!linkCandidate(store.state(), id)) return;
      try {
        const account = await identify(marketAccountKey);
        if (linkCandidate(store.state(), id, account.aliases)) return { key: account.key, id: account.id };
      } catch (error) { if (!offlineMarket(error)) throw error; }
    },
    async link(id, accountKey) {
      const { key, aliases } = await identify(marketAccountKey);
      if (accountKey !== key) throw new Error(desktopMessages('marketAccountChangedCheckTheAccountToConnect'));
      await store.write(async () => {
        const state = store.state(true);
        const candidate = linkCandidate(state, id, aliases);
        if (!candidate) throw new Error(desktopMessages('noExistingInstallationCanBeLinkedToThisAccount'));
        const { entry, pendingKey } = candidate;
        if (entry?.trust === 'verified') {
          const download = await request(resource(id) + '/download?version=' + encodeURIComponent(entry.version));
          const bytes = await responseBytes(download, ARCHIVE_LIMITS.bytes);
          if (!await manager.matchesMarketReceipt(bytes, entry))
            throw new Error(desktopMessages('installedPackageDiffersFromThisMarketSRelease'));
        }
        if (entry) entry.marketAccountKey = key;
        const reports = state.pendingInstallReports;
        const outstanding = pendingKey && reports?.[pendingKey];
        if (pendingKey && reports && outstanding) reports[pendingKey] = outstanding.filter(queued => queued !== id);
        store.queueInstallReport(state, key, id);
        store.saveState(state);
      });
      await this.flushInstalls();
    },
    async counts() {
      await identify(marketAccountKey);
      return (await request('plugins/community/builtins')).json();
    },
    async reviews(id) { return (await request(resource(id) + '/reviews')).json(); },
    async flushInstalls() {
      const before = store.state();
      if (!Object.entries(before.pendingInstallReports ?? {}).some(([key, ids]) => key.startsWith('market:') && ids.length)) return;
      let key: string;
      try { key = (await identify(marketAccountKey)).key; }
      catch (error) { if (offlineMarket(error)) return; throw error; }
      const pending = store.state().pendingInstallReports?.[key] ?? [];
      for (const id of pending) {
        try { await request(resource(id) + '/installed', { method: 'POST', headers: { 'X-Market-Account': key } }); }
        catch (error) { if (offlineMarket(error)) return; continue; }
        await store.write(() => {
          const state = store.state(true);
          const reports = state.pendingInstallReports;
          const queued = reports?.[key];
          if (reports && queued) reports[key] = queued.filter(value => value !== id);
          store.saveState(state);
        });
      }
    },
  };
  const jsonHeaders = { 'Content-Type': 'application/json', 'X-OC-Image-Session': crypto.randomUUID() };
  const images: DesktopImages = {
    async status() {
      // 웹훅이 닿지 않는 로컬 서버에서도 진행 중인 성인 인증 결과를 먼저 반영한다. 실패해도 이미지 상태는 계속 읽는다.
      await request('identity/status').catch(() => undefined);
      return (await request('images/status', { headers: jsonHeaders })).json();
    },
    async verifyAdult() {
      if (!(MARKET_ORIGIN ?? base)) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
      const response = await fetchActive(new URL('/v1/identity/session', serverBase), { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = String(result?.error?.code ?? '');
        if (code === 'already_verified') throw new Error(desktopMessages('ageVerificationIsAlreadyComplete'));
        if (code === 'stripe_test_key_required') throw new Error(desktopMessages('ageVerificationRequiresAStripeTestKeyOnThe'));
        throw new Error(desktopMessages('couldNotStartAgeVerificationHttp') + response.status + ')');
      }
      if (typeof result.url !== 'string' || new URL(result.url).origin !== 'https://verify.stripe.com') {
        throw new Error(desktopMessages('couldNotVerifyAgeVerificationUrl'));
      }
      return result.url;
    },
    async preference(adultEnabled) {
      return (await request('images/preference', {
        method: 'PUT', headers: jsonHeaders, body: JSON.stringify({ adultEnabled }),
      })).json();
    },
    async generate({ readOnly, ...input }, device) {
      if (!(MARKET_ORIGIN ?? base)) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
      const response = await fetchActive(new URL(readOnly ? '/v1/images/restore' : '/v1/images', serverBase), {
        method: 'POST', headers: {...jsonHeaders,...(device && {'X-OC-Device':device})}, body: JSON.stringify(input), signal: AbortSignal.timeout(300_000),
      });
      const result = await response.json();
      if (!response.ok) {
        const billing = response.headers.get('X-OC-Image-Billing');
        return { error: String(result.error?.code ?? 'request_failed'), status: response.status,
          ...(billing === 'not_charged' || billing === 'refunded' ? { billing } : {}) };
      }
      if (typeof result.image !== 'string' || !result.image.startsWith('data:image/png;base64,') ||
        !Number.isSafeInteger(result.balance)) throw new Error(desktopMessages('couldNotVerifyImageGenerationResult'));
      return { image: result.image, balance: result.balance };
    },
  };
  async function cover(id: string, version: string) {
    const response = await packResponse(packResource(id) + '/cover?version=' + encodeURIComponent(version));
    const mime = response.headers.get('Content-Type');
    if (!mime || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) throw new Error(desktopMessages('unsupportedCover'));
    return new Response(Buffer.from(await responseBytes(response, ARCHIVE_LIMITS.bytes)), { headers: { 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff' } });
  }
  async function mediaRequest(path: string, body: object) {
    if (!(MARKET_ORIGIN ?? base)) throw new Error(desktopMessages('setUpTheHostingServerConnection'));
    const response = await fetchActive(new URL('/v1/media' + path, serverBase), { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(135_000) });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      const messages: Record<string, string> = {
        not_configured: desktopMessages('setTheProviderKeyAndCost'), provider_unavailable: desktopMessages('selectedMusicProviderIsUnavailable'),
        music_prompt_too_long: desktopMessages('minimaxAcceptsUpTo2000CharactersIncludingLength'),
        insufficient_credit: desktopMessages('insufficientCredits'), quote_changed: desktopMessages('pricingChangedReviewTheQuote'),
        media_in_progress: desktopMessages('generationInProgressCheckAgainShortly'), media_backend_failed: desktopMessages('generationFailedYourCreditsWereRefunded'),
        media_interrupted: desktopMessages('generationWasInterruptedYourCreditsWereRefunded'), invalid_media_input: desktopMessages('checkTheMediaInputLength'),
      };
      throw new Error(messages[result?.error?.code] ?? desktopMessages('mediaRequestFailedHttp') + response.status + ')');
    }
    return response.json();
  }
  const media = {
    quote: ({ kind, text, projectId, durationSeconds, loop, musicEngine }: MediaInput) => mediaRequest('/quote', { kind, text, projectId, durationSeconds, loop, musicEngine }),
    generate: ({ kind, text, projectId, durationSeconds, loop, musicEngine, quote, idempotencyKey }: MediaOrder) =>
      mediaRequest('', { kind, text, projectId, durationSeconds, loop, musicEngine, quote, idempotencyKey }),
  };
  const imageUsage = base && bearer ? {scope:credentialScope, async read(id: string, month: string) {
    try {
      const response = await request('images/usage/'+id+'/'+month);
      const {credits} = await response.json();
      if (!Number.isSafeInteger(credits) || credits < 0) throw new Error(desktopMessages('couldNotVerifyImageUsageCost'));
      return Number(credits);
    } catch (error) { if (offlineMarket(error)) return undefined; throw error; }
  }} : undefined;
  // 작품 단위 공유(studio-share.ts). 실패 응답은 서버 문구와 상태를 담은 오류로 던진다(철회된 작품은 404).
  async function shareRequest(path: string, init?: RequestInit): Promise<Response> {
    if (!serverBase) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    const response = await fetchActive(new URL('/v1/' + path, serverBase), init);
    if (!response.ok) throw Object.assign(await marketHttpError(response), { status: response.status });
    return response;
  }
  const coverCredit = ports.coverCredit;
  return { manager, catalog, images, imageUsage, packs, cover, media, mcp, community,
    ...(coverCredit && { coverCredit: (home: string) => coverCredit(home, request) }), credits: base ? credits : undefined,
    hosted: { fetch: fetchActive, ...(serverBase && { base: serverBase }), headers: jsonHeaders },
    shareRequest: serverBase ? shareRequest : undefined };
}
