// Studio 작업 공유 링크(보기 전용, core sync/studio-link.ts)의 데스크톱 쪽. 서버가 /v1/account features 에 studio-link 를 알릴 때만 켜진다.
// 소유자: 작품의 인물·관계·세계관 요약(buildStudioLinkSnapshot)만 올린다. 서버는 토큰 해시만 알아서, 링크 주소(URL)는 만든 기기의
// 보관함(0600)에 적어 두고 '복사' 에 쓴다. 받는 사람: 붙여 넣은 주소·토큰으로 최신 요약을 읽기만 한다.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  PATH_SEGMENT_ID, STUDIO_LINK_FEATURE, STUDIO_LINK_PATHS, StudioLinkInfoResponseSchema, StudioLinkOpenResponseSchema,
  buildStudioLinkSnapshot, studioLinkTokenOf, studioLinkUrl, type Pack, type StudioLinkApi, type StudioLinkState,
} from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import type { ShareRequest } from './studio-share.ts';

/** 패키지된 Electron 앱인지(개발 실행 `electron .` 은 process.defaultApp 이 true, 시험은 Electron 이 아니다). */
const isPackagedElectron = (): boolean => typeof process.versions.electron === 'string' && Reflect.get(process, 'defaultApp') !== true;

/** 빌드 시 electron-vite define 으로 주입되는 받는 쪽 웹 앱 오리진(OC_WEB_ORIGIN). */
declare const __BUILD_WEB_ORIGIN__: string;

/**
 * 받는 쪽 웹 앱. 링크는 이 주소의 /s#<토큰> 이다. 빌드 값이 먼저이고(배포 앱은 실행 환경 변수가 없다), 없으면 env(개발·시험, 패키지된 앱은 env 를 읽지 않는다).
 * https(또는 로컬 주소)가 아니거나 둘 다 없으면 빈 문자열이고, 그러면 링크 기능을 켜지 않는다.
 */
export function studioLinkWebOrigin(env: Record<string, string | undefined> = isPackagedElectron() ? {} : process.env): string {
  let built = '';
  try {
    built = typeof __BUILD_WEB_ORIGIN__ === 'string' ? __BUILD_WEB_ORIGIN__.trim() : '';
  } catch {
    built = '';
  }
  const value = built || (env.OC_WEB_ORIGIN ?? '').trim();
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.origin;
  } catch {
    // 빈 값·잘못된 값은 링크를 끈다
  }
  return '';
}

export interface StudioLinkOptions {
  home: string;
  request?: ShareRequest;
  /** 작품 하나를 읽는다(설치된 팩 정본). 없으면 undefined. */
  readPack(packId: string): Promise<Pack | undefined>;
  webOrigin?: string;
}

interface LocalLink { linkId: string; url: string }
const api = (path: string) => path.replace(/^\/v1\//, '');

export function createStudioLink(options: StudioLinkOptions): StudioLinkApi {
  const dir = join(options.home, 'studio-links');
  const webOrigin = options.webOrigin ?? studioLinkWebOrigin();
  const file = (packId: string) => {
    if (!PATH_SEGMENT_ID.test(packId)) throw new Error(desktopMessages('invalidPackId'));
    return join(dir, packId + '.json');
  };
  async function local(packId: string): Promise<LocalLink | undefined> {
    try { return JSON.parse(await readFile(file(packId), 'utf8')) as LocalLink; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  }
  async function remember(packId: string, value: LocalLink | undefined) {
    const path = file(packId);
    if (!value) { await rm(path, { force: true }); return; }
    await mkdir(dir, { recursive: true });
    const temp = path + '.' + process.pid + '.' + Date.now();
    await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
    await rename(temp, path);
  }
  function request(path: string, init?: RequestInit) {
    if (!options.request) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
    return options.request(api(path), init);
  }
  async function enabled(): Promise<boolean> {
    if (!options.request || !webOrigin) return false;
    try {
      const account = await (await request('/v1/account')).json() as { features?: unknown };
      return Array.isArray(account.features) && account.features.includes(STUDIO_LINK_FEATURE);
    } catch { return false; }
  }
  async function state(packId: string): Promise<StudioLinkState> {
    if (!(await enabled())) return { enabled: false };
    const { link } = StudioLinkInfoResponseSchema.parse(await (await request(STUDIO_LINK_PATHS.byPack(packId))).json());
    if (!link) { await remember(packId, undefined); return { enabled: true }; }
    const saved = await local(packId);
    // 이 기기에 적어 둔 주소가 지금 서버 링크의 것일 때만 주소를 보인다(다른 기기에서 재발급했으면 옛 주소는 이미 무효다).
    return { enabled: true, link: { ...link, ...(saved?.linkId === link.linkId ? { url: saved.url } : {}) } };
  }
  async function upload(packId: string, rotate: boolean): Promise<StudioLinkState> {
    const pack = await options.readPack(packId);
    if (!pack) throw new Error(desktopMessages('reopenTheWork'));
    const snapshot = buildStudioLinkSnapshot(pack);
    const response = await request(STUDIO_LINK_PATHS.collection, {
      method: 'POST', body: JSON.stringify({ snapshot, ...(rotate ? { rotate: true } : {}) }), headers: { 'content-type': 'application/json' },
    });
    const { link } = StudioLinkInfoResponseSchema.parse(await response.json());
    if (!link) throw new Error(desktopMessages('invalidStudioLink'));
    if (link.token) await remember(packId, { linkId: link.linkId, url: studioLinkUrl(webOrigin, link.token) });
    return state(packId);
  }

  return {
    enabled,
    state,
    publish: packId => upload(packId, false),
    rotate: packId => upload(packId, true),
    async revoke(packId) {
      const { link } = StudioLinkInfoResponseSchema.parse(await (await request(STUDIO_LINK_PATHS.byPack(packId))).json());
      if (link) await request(STUDIO_LINK_PATHS.link(link.linkId), { method: 'DELETE' });
      await remember(packId, undefined);
      return state(packId);
    },
    async open(input) {
      const token = studioLinkTokenOf(input);
      if (!token) throw new Error(desktopMessages('invalidStudioLink'));
      try {
        const response = await request(STUDIO_LINK_PATHS.open, { method: 'POST', body: JSON.stringify({ token }), headers: { 'content-type': 'application/json' } });
        return StudioLinkOpenResponseSchema.parse(await response.json());
      } catch (error) {
        if ((error as { status?: number }).status === 404) throw new Error(desktopMessages('invalidStudioLink'));
        throw error;
      }
    },
  };
}
