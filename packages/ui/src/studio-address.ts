// 화면 주소(Studio 몫). 운영자가 피드백에서 "어느 화면" 을 가리킬 수 있게 경로를 사람이 읽는 주소로 바꾸고 되돌린다.
// 형식: altrstudio://<이름>[/<조각>...][?<키>=<값>&...]. 조각과 값은 encodeURIComponent 로 싼다.
// 이 파일은 Studio 단독 공개 앱(studio-main.tsx)도 쓰도록 studio-store.ts 의 타입만 본다. Studio 를 품는 앱은
// 이 파일의 부품(formatAddress·parseAddress·studioAddressParts·studioRouteFromParts) 위에 자기 경로를 더한다.
//
// 주소에 넣지 않는 일시 상태(왕복 시험에서도 뺀다):
// - connect.waitFor: "이 공급자가 새로 연결되면 바로 돌아간다" 는 진행 중인 재로그인에 묶인 동작이다. 나중에 주소로 열면
//   엉뚱한 때에 화면이 저절로 넘어간다. 돌아갈 곳(returnTo)은 화면 모양(돌아가기 버튼)을 정하므로 넣는다.
import type { PluginsRoute, StudioExitRoute, StudioReturn, StudioRoute, StudioTab, StudioView } from './studio-store.ts';

export const ADDRESS_SCHEME = 'altrstudio';
const PREFIX = `${ADDRESS_SCHEME}://`;
/** 붙여넣은 글이 터무니없이 길면 읽지 않는다(되돌아갈 곳을 몇 겹 싸도 이 안에 든다). */
const MAX_ADDRESS = 4096;

/** 주소를 쪼갠 모양. path[0] 이 화면 이름이고 query 는 넣은 순서를 지킨다. */
export interface AddressParts {
  path: string[];
  query: Array<[string, string]>;
}

/** 런타임에 값을 거를 목록. 타입 쪽 합집합이 늘면 아래 Exact 검사가 타입 오류를 낸다. */
const STUDIO_VIEWS = ['home', 'works', 'all-assets', 'sales', 'skills', 'team', 'assets', 'styles', 'projects'] as const;
const STUDIO_TABS = ['mine', 'shared', 'overview', 'published', 'payouts', 'register', 'installed', 'market', 'add', 'history', 'desktop', 'settings'] as const;
const PLUGIN_VIEWS = ['market', 'detail', 'manage', 'add', 'author', 'sales', 'studio', 'wallet', 'history', 'desktop'] as const;
type PluginView = NonNullable<PluginsRoute['view']>;
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const exhaustive: [Exact<typeof STUDIO_VIEWS[number], StudioView>, Exact<typeof STUDIO_TABS[number], StudioTab>, Exact<typeof PLUGIN_VIEWS[number], PluginView>] = [true, true, true];
void exhaustive;

function oneOf<T extends string>(list: readonly T[], value: string | undefined): T | undefined {
  return (list as readonly string[]).includes(value ?? '') ? value as T : undefined;
}

function decode(text: string): string | null {
  try { return decodeURIComponent(text); } catch { return null; }
}

/** 조각을 주소로 묶는다. 빈 query 는 '?' 없이 끝난다. */
export function formatAddress(parts: AddressParts): string {
  const path = parts.path.map(encodeURIComponent).join('/');
  const query = parts.query.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  return PREFIX + path + (query ? `?${query}` : '');
}

/** 주소를 조각으로 푼다. 틀(scheme·빈 조각·같은 키 두 번·깨진 % 인코딩·조각 '#')이 맞지 않으면 null. 앞뒤 공백은 무시한다. */
export function parseAddress(address: string): AddressParts | null {
  const text = address.trim();
  if (text.length > MAX_ADDRESS || !text.startsWith(PREFIX) || text.includes('#')) return null;
  const rest = text.slice(PREFIX.length);
  const mark = rest.indexOf('?');
  const pathText = mark < 0 ? rest : rest.slice(0, mark);
  const queryText = mark < 0 ? '' : rest.slice(mark + 1);
  if (pathText === '') return null;
  const path: string[] = [];
  for (const raw of pathText.split('/')) {
    const piece = decode(raw);
    if (!piece) return null;
    path.push(piece);
  }
  const query: Array<[string, string]> = [];
  if (mark >= 0) {
    if (queryText === '') return null;
    for (const pair of queryText.split('&')) {
      const eq = pair.indexOf('=');
      if (eq <= 0) return null;
      const key = decode(pair.slice(0, eq));
      const value = decode(pair.slice(eq + 1));
      if (!key || value === null || value === '' || query.some(([k]) => k === key)) return null;
      query.push([key, value]);
    }
  }
  return { path, query };
}

/** query 를 읽는다. 허용한 키 밖의 것이 있으면 null(모르는 주소). */
export function readQuery(parts: AddressParts, allowed: readonly string[]): Map<string, string> | null {
  const map = new Map(parts.query);
  for (const key of map.keys()) if (!allowed.includes(key)) return null;
  return map;
}

/** 켜짐 표시 값. 주소에는 '1' 만 쓴다(꺼짐은 키를 뺀다). */
export function readFlag(value: string | undefined): boolean | undefined | null {
  if (value === undefined) return undefined;
  return value === '1' ? true : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 지갑 같은 전체 화면에서 Studio 로 돌아오는 길(StudioReturn) 모양인지. 남는 필드가 있으면 아니다. */
export function isStudioReturn(route: unknown): route is StudioReturn {
  if (!isRecord(route) || route.name !== 'plugins') return false;
  const keys = Object.keys(route);
  if (route.view === 'sales') return keys.every(k => k === 'name' || k === 'view');
  if (route.view !== 'studio') return false;
  return keys.every(k => ['name', 'view', 'studioView', 'studioTab', 'packId'].includes(k));
}

/** Studio·플러그인 경로의 조각. returnTo 는 그 자체를 주소로 싸서 'return' 값에 넣는다. */
function pluginsParts(route: PluginsRoute): AddressParts {
  const query: Array<[string, string]> = [];
  const path: string[] = [];
  if (route.view === 'studio') {
    // altrstudio://studio/<studioView>/<studioTab>. 화면 없이 탭만 있으면 탭은 query 로 둔다.
    path.push('studio');
    if (route.studioView) path.push(route.studioView);
    if (route.studioTab) {
      if (route.studioView) path.push(route.studioTab);
      else query.push(['tab', route.studioTab]);
    }
  } else {
    path.push('plugins');
    if (route.view) path.push(route.view);
    if (route.studioView) query.push(['studioView', route.studioView]);
    if (route.studioTab) query.push(['tab', route.studioTab]);
  }
  if (route.packId) query.push(['pack', route.packId]);
  if (route.pluginId) query.push(['plugin', route.pluginId]);
  if (route.registerWork) query.push(['register', '1']);
  if (route.walletTab) query.push(['wallet', route.walletTab]);
  if (route.returnTo) query.push(['return', studioRouteToAddress(route.returnTo)]);
  return { path, query };
}

function pluginsFromParts(parts: AddressParts): PluginsRoute | null {
  const [head, a, b, ...extra] = parts.path;
  if (extra.length > 0) return null;
  const query = readQuery(parts, ['studioView', 'tab', 'pack', 'plugin', 'register', 'wallet', 'return']);
  if (!query) return null;
  const route: PluginsRoute = { name: 'plugins' };
  if (head === 'studio') {
    route.view = 'studio';
    // 화면이 길에 있으면 탭도 길에 쓴다(altrstudio://studio/sales/mine). ?tab= 은 화면 없이 탭만 있을 때뿐이라, 한 경로에 주소가 하나다.
    if (query.has('studioView') || (a !== undefined && query.has('tab'))) return null;
    if (a !== undefined) {
      const view = oneOf(STUDIO_VIEWS, a);
      if (!view) return null;
      route.studioView = view;
    }
    if (b !== undefined) {
      const tab = oneOf(STUDIO_TABS, b);
      if (!tab) return null;
      route.studioTab = tab;
    }
  } else {
    if (b !== undefined) return null;
    if (a !== undefined) {
      const view = oneOf(PLUGIN_VIEWS, a);
      // Studio 화면은 늘 altrstudio://studio 로 쓴다(같은 경로에 주소가 둘이 되지 않게).
      if (!view || view === 'studio') return null;
      route.view = view;
    }
    const studioView = query.get('studioView');
    if (studioView !== undefined) {
      const view = oneOf(STUDIO_VIEWS, studioView);
      if (!view) return null;
      route.studioView = view;
    }
  }
  const tabText = query.get('tab');
  if (tabText !== undefined) {
    const tab = oneOf(STUDIO_TABS, tabText);
    if (!tab) return null;
    route.studioTab = tab;
  }
  const packId = query.get('pack');
  if (packId !== undefined) route.packId = packId;
  const pluginId = query.get('plugin');
  if (pluginId !== undefined) route.pluginId = pluginId;
  const register = readFlag(query.get('register'));
  if (register === null) return null;
  if (register) route.registerWork = true;
  const wallet = query.get('wallet');
  if (wallet !== undefined) {
    if (wallet !== 'charge') return null;
    route.walletTab = wallet;
  }
  const back = query.get('return');
  if (back !== undefined) {
    const target = addressToStudioRoute(back);
    if (!isStudioReturn(target)) return null;
    route.returnTo = target;
  }
  return route;
}

/** Studio 가 여는 바깥 화면(연결·설정·서재·작품 상세)과 Studio 경로의 조각. 연결 화면의 returnTo 는 Studio 몫(StudioReturn)만 안다. */
export function studioAddressParts(route: StudioRoute): AddressParts {
  switch (route.name) {
    case 'plugins': return pluginsParts(route);
    case 'connect': return { path: ['connect'], query: route.returnTo ? [['return', studioRouteToAddress(route.returnTo)]] : [] };
    case 'settings': return { path: ['settings'], query: [] };
    case 'library': return { path: route.view ? ['library', route.view] : ['library'], query: [] };
    case 'detail': {
      const query: Array<[string, string]> = [];
      if (route.listingId) query.push(['listing', route.listingId]);
      if (route.characterId) query.push(['character', route.characterId]);
      return { path: ['detail', route.packId], query };
    }
  }
}

/** 조각에서 Studio 경로를 읽는다. Studio 경로가 아니거나 틀리면 null. 연결 화면은 connectReturn 이 돌아갈 곳을 푼다. */
export function studioRouteFromParts(parts: AddressParts): StudioRoute | null {
  const [head, ...rest] = parts.path;
  switch (head) {
    case 'studio':
    case 'plugins':
      return pluginsFromParts(parts);
    case 'connect': {
      if (rest.length > 0) return null;
      const query = readQuery(parts, ['return']);
      if (!query) return null;
      const back = query.get('return');
      if (back === undefined) return { name: 'connect' };
      const target = addressToStudioRoute(back);
      return isStudioReturn(target) ? { name: 'connect', returnTo: target } : null;
    }
    case 'settings':
      return rest.length === 0 && parts.query.length === 0 ? { name: 'settings' } : null;
    case 'library': {
      if (parts.query.length > 0) return null;
      if (rest.length === 0) return { name: 'library' };
      return rest.length === 1 && rest[0] === 'recent' ? { name: 'library', view: 'recent' } : null;
    }
    case 'detail': {
      if (rest.length !== 1 || !rest[0]) return null;
      const query = readQuery(parts, ['listing', 'character']);
      if (!query) return null;
      const route: Extract<StudioExitRoute, { name: 'detail' }> = { name: 'detail', packId: rest[0] };
      const listingId = query.get('listing');
      if (listingId !== undefined) route.listingId = listingId;
      const characterId = query.get('character');
      if (characterId !== undefined) route.characterId = characterId;
      return route;
    }
    default:
      return null;
  }
}

/** Studio 경로 → 주소. waitFor 는 넣지 않는다(위 머리 주석). */
export function studioRouteToAddress(route: StudioRoute): string {
  return formatAddress(studioAddressParts(route));
}

/** 주소 → Studio 경로. 모르는 화면·틀린 형식이면 null. */
export function addressToStudioRoute(address: string): StudioRoute | null {
  const parts = parseAddress(address);
  return parts ? studioRouteFromParts(parts) : null;
}
