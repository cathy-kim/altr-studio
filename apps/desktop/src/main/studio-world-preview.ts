/**
 * World 시험 플레이: 작품마다 내 계정에만 보이는 World Studio 초안 하나를 두고(studio_create), 고친 세계를 무료로 저장한 뒤
 * (studio_update, 서버 검증·버전 충돌 검사) 미리보기 주소(studio_preview_url)를 시스템 브라우저로만 연다.
 * 크레딧을 쓰는 도구는 부르지 않는다. 주소·토큰은 렌더러로 보내지 않는다.
 *
 * 공개판에 들어가는 파일이다: World 창·계정 연결(main/world-*)·Story 엔진을 가져오지 않는다(studio-world-boundary.test.ts).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateWorld, withEngineKeys } from '@brnd-corp/altr-world-format';
import { toolFailure, type WorldCall, type WorldResult } from './studio-world-auth.ts';

/** 작품 id → World Studio 초안 {id, version}. 토큰은 없다. */
export const WORLD_PREVIEWS_FILE = 'world-previews.json';
const MAX_WORK_ID = 200;

interface Draft { id: string; version: number }
type Drafts = Record<string, Draft>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDraft = (value: unknown): value is Draft => isRecord(value) && typeof value.id === 'string' && Number.isSafeInteger(value.version);

export interface WorldPreviewOptions {
  readonly call: WorldCall;
  readonly home: string;
  /** World 출처. 미리보기 주소가 이 출처가 아니면 열지 않는다. */
  readonly origin: string;
  /** 시스템 브라우저로 연다(shell.openExternal). */
  readonly open: (url: string) => Promise<void> | void;
}

export function createWorldPreview(o: WorldPreviewOptions) {
  const path = join(o.home, WORLD_PREVIEWS_FILE);
  async function load(): Promise<Drafts> {
    try {
      const data: unknown = JSON.parse(await readFile(path, 'utf8'));
      return isRecord(data) ? Object.fromEntries(Object.entries(data).filter(([, draft]) => isDraft(draft))) as Drafts : {};
    } catch {
      return {};
    }
  }
  /** World 출처와 작품 id 를 합쳐 초안 맵 키를 만든다(계정·주소가 바뀌어도 꼬이지 않는다). */
  const draftKey = (workId: string): string => `${o.origin}:${workId}`;
  async function remember(workId: string, draft: Draft | undefined): Promise<void> {
    const drafts = await load();
    const key = draftKey(workId);
    if (draft) drafts[key] = draft; else delete drafts[key];
    await writeFile(path, JSON.stringify(drafts, null, 2) + '\n', { mode: 0o600 });
  }
  const failed = toolFailure;

  return {
    /**
     * 세계를 초안에 저장하고 미리보기를 연다. 다른 창·에이전트가 먼저 저장해 409 가 나면 studio_get 으로 지금 판을 읽고
     * conflict 를 돌려준다(화면이 덮어쓸지 묻는다). overwrite 면 그 판 위에 저장한다.
     */
    async preview(workId: string, doc: unknown, options: { overwrite?: boolean } = {}): Promise<WorldResult> {
      if (!workId || workId.length > MAX_WORK_ID) return { ok: false, code: 'not_found' };
      let draft = (await load())[draftKey(workId)];
      // 이미 초안이 있으면 서버의 현재 world 를 가져와 엔진 키를 재사용한다(결함 4).
      let prevWorld: unknown;
      if (draft) {
        const got = await o.call('studio_get', { id: draft.id });
        if (!got.isError && typeof got.data.version === 'number') {
          prevWorld = got.data.world;
          if (options.overwrite) draft = { id: draft.id, version: got.data.version };
        } else if (options.overwrite) {
          return failed(got.data);
        }
      }
      const checked = validateWorld(withEngineKeys(doc, prevWorld));
      if (!checked.ok) return { ok: false, code: 'invalid_world', errors: checked.errors };
      const world = checked.world;
      if (!draft) {
        const made = await o.call('studio_create', { title: [...world.name].slice(0, 40).join('') });
        if (made.isError || typeof made.data.id !== 'string') return failed(made.data);
        draft = { id: made.data.id, version: typeof made.data.version === 'number' ? made.data.version : 0 };
        await remember(workId, draft);
      }
      const saved = await o.call('studio_update', { id: draft.id, version: draft.version, world });
      if (saved.isError) {
        if (saved.data.error === 'not_found') await remember(workId, undefined);
        if (saved.data.error === 'conflict') {
          // 덮어쓸지는 사용자가 고른다(조용히 덮지 않는다). 새 판은 여기서 기억하지 않는다: 취소한 뒤 다시 누르면
          // 같은 판으로 다시 충돌해 다시 묻고, 덮어쓰기(overwrite)를 고른 경우에만 그때 서버의 최신 판을 읽어 쓴다.
          return { ok: false, code: 'conflict' };
        }
        return failed(saved.data);
      }
      await remember(workId, { id: draft.id, version: typeof saved.data.version === 'number' ? saved.data.version : draft.version + 1 });
      const link = await o.call('studio_preview_url', { id: draft.id });
      if (link.isError || typeof link.data.url !== 'string') return failed(link.data);
      let url: URL;
      try { url = new URL(link.data.url); } catch { return { ok: false, code: 'unavailable' }; }
      if (url.origin !== o.origin) return { ok: false, code: 'unavailable' };
      await o.open(url.href);
      return { ok: true };
    },
  };
}

export type WorldPreview = ReturnType<typeof createWorldPreview>;
