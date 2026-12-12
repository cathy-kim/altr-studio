import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { access, readFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import {
  ConnectorError, directApiDetail, directApiPreset,
  type ConnectionId, type ConnectionStatus, type LoginEvent, type LoginId, type StoredToken, type StudioHost, type TokenStore,
} from '@opencharacter/core/studio';
import { spawnCli, type SpawnLike } from './claude-code.ts';
import { tokenDetails } from './connections/token-details.ts';
import { openPackLibrary, type PackLibrary } from './library.ts';
import { updateSettingsFile } from './locale-settings.ts';
import { loginChatGPT } from './login-chatgpt.ts';
import { claudeAppConfigDir, loginClaude, logoutClaude } from './login-claude.ts';
import { IMMEDIATE_STOP } from './login-gemini.ts';
import { loginGrok } from './login-grok.ts';
import { fileTokenStore, removeToken, UnreadableSecretsError } from './token-store.ts';

// Studio 호스트(공개): AI 연결 상태·구독 로그인·직접 API 설정과 팩 보관함. 대화·기억·턴은 없다.
// 데스크톱 Studio 단독 빌드의 메인이 이것만으로 조립하고, 본 앱 엔진은 이것 위에 대화를 더한다.

export const CONNECTION_IDS: readonly ConnectionId[] = ['chatgpt', 'grok', 'claude', 'openai-compatible'];

export interface ApiSettings {
  baseUrl: string;
  model: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 설정 파일(JSON)을 읽는다. 없거나 깨졌으면 빈 객체다. */
export async function readSettingsJson(path: string): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** 직접 API(openai-compatible) 주소와 모델. 키는 auth.json 에 따로 있다. */
export async function readApiSettings(settingsPath: string): Promise<ApiSettings | undefined> {
  const value = (await readSettingsJson(settingsPath))['openaiCompatible'];
  if (!isRecord(value) || typeof value.baseUrl !== 'string' || typeof value.model !== 'string') return undefined;
  return { baseUrl: value.baseUrl, model: value.model };
}

async function onPath(bin: string): Promise<boolean> {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir === '') continue;
    try {
      await access(join(dir, bin));
      return true;
    } catch {
      // 다음 경로를 본다
    }
  }
  return false;
}

/**
 * 로그인 실패를 화면에 보일 글로 바꾼다. 우리가 만든 ConnectorError 의 글만 쓰고,
 * 그 밖의 오류는 서버 응답·토큰이 섞여 있을 수 있어 글을 버린다.
 */
function loginFailure(error: unknown, signal: AbortSignal): string {
  if (signal.aborted) return nodeMessages('canceled');
  if (error instanceof ConnectorError) return error.message;
  return nodeMessages('signInFailedTryAgain');
}

export interface StudioHostOptions {
  home: string;
  /**
   * 연결 상태를 바꿔 끼운다(앱은 연결 registry, 테스트는 가짜). 주지 않으면 auth.json·settings.json·PATH 를 본다.
   * 마지막 값을 돌려줄 수 있는 것은 느린 확인(Claude)뿐이고 fresh 는 그 값을 새로 확인한다. 다른 연결은 매번 읽는다.
   */
  connections?: (options?: { fresh?: boolean }) => Promise<ConnectionStatus[]>;
  /** 로그인 구현을 바꿔 끼운다(테스트용). */
  loginWith?: { chatgpt?: typeof loginChatGPT; grok?: typeof loginGrok; claude?: (o: Omit<Parameters<typeof loginClaude>[0], 'spawn'>) => Promise<void> };
  /** Claude Code 로그인·로그아웃을 띄우는 spawn. 기본 spawnCli. */
  spawn?: SpawnLike;
  /** 로그인 주소를 브라우저로 연다. 주지 않으면 login 이벤트만 보낸다. */
  openUrl?: (url: string) => void;
  /** 구독 토큰 파일. 기본 <home>/auth.json. */
  authPath?: string;
  /** 직접 API 설정 파일. 기본 <home>/settings.json. */
  settingsPath?: string;
  /** 구독 토큰 저장소. 주지 않으면 authPath 파일을 연다(본 앱 엔진은 연결부와 같은 저장소를 넘긴다). */
  tokens?: TokenStore;
  /** 팩 보관함. 주지 않으면 <home>/packs 를 시장 정책·카드 변환 없이 연다. */
  library?: PackLibrary;
}

export interface StudioHostRuntime extends StudioHost {
  /** 팩 목록이 바뀌면(가져오기·삭제·packsChanged) 부른다. 끊는 함수를 돌려준다. */
  onPacksChanged(listener: () => void): () => void;
  /** 호스트 밖(Studio 편집·번들 갱신)에서 팩 폴더를 고친 뒤 부른다. 그 팩(없으면 전부)의 목록 캐시를 지우고 onPacksChanged 를 부른다. */
  packsChanged(packId?: string): void;
  /** 진행 중인 로그인을 유예 없이 끊는다. 앱 종료 뒤에 로그인 CLI 가 남지 않게 한다. */
  stopLogins(): void;
}

/** Studio 호스트의 Node 구현. 팩은 <home>/packs, 구독 토큰은 <home>/auth.json, 직접 API 설정은 <home>/settings.json 에 둔다. */
export function createStudioHost(options: StudioHostOptions): StudioHostRuntime {
  const { home } = options;
  const authPath = options.authPath ?? join(home, 'auth.json');
  const settingsPath = options.settingsPath ?? join(home, 'settings.json');
  const tokens = options.tokens ?? fileTokenStore(authPath);
  const library = options.library ?? openPackLibrary(home);
  const listeners = new Set<(e: LoginEvent) => void>();
  const logins = new Map<LoginId, AbortController>();
  const loginChatGPTWith = options.loginWith?.chatgpt ?? loginChatGPT;
  const loginGrokWith = options.loginWith?.grok ?? loginGrok;
  const spawn = options.spawn ?? spawnCli;
  const loginClaudeWith = options.loginWith?.claude ?? ((o) => loginClaude({ ...o, spawn }));
  const claudeAppDir = claudeAppConfigDir(home);
  const claudeConfigDir = async (): Promise<string | undefined> => {
    const dir = (await readSettingsJson(settingsPath))['claudeConfigDir'];
    return typeof dir === 'string' ? dir : undefined;
  };

  const emit = (event: LoginEvent): void => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // 듣는 쪽의 오류가 로그인을 깨뜨리지 않게 한다
      }
    }
  };

  const connections: (o?: { fresh?: boolean }) => Promise<ConnectionStatus[]> = options.connections ?? (async (): Promise<ConnectionStatus[]> => {
    const api = await readApiSettings(settingsPath);
    return Promise.all(CONNECTION_IDS.map(async (id): Promise<ConnectionStatus> => {
      if (id === 'claude') {
        const installed = await onPath('claude');
        const managed = await claudeConfigDir() === claudeAppDir ? 'app' : 'external';
        return { id, connected: installed, managed, ...(installed ? {} : { detail: nodeMessages('claudeCodeIsNotInstalled') }) };
      }
      let token: StoredToken | null;
      try { token = await tokens.load(id); } catch (error) {
        if (!(error instanceof UnreadableSecretsError)) throw error;
        return { id, connected: false, unreadable: true };
      }
      const details = token ? tokenDetails(id, token) : {};
      if (id === 'openai-compatible') {
        const p = directApiPreset(api?.baseUrl);
        return { id, connected: token !== null && api !== undefined, ...(api ? { detail: directApiDetail(api.baseUrl, api.model) } : {}), ...(p ? { preset: p } : {}), ...details };
      }
      return { id, connected: token !== null, ...details };
    }));
  });

  return {
    connections,
    async setApiConnection(c) {
      await tokens.save('openai-compatible', { accessToken: c.apiKey });
      await updateSettingsFile(settingsPath, { openaiCompatible: { baseUrl: c.baseUrl, model: c.model } });
    },
    async disconnect(id) {
      if (id === 'claude') {
        // 앱이 만든 계정 폴더만 로그아웃하고 설정에서 뺀다(기본 Claude Code 로그인으로 돌아간다).
        // 사용자가 터미널에서 쓰는 기본 로그인이나 직접 고른 폴더는 절대 끊지 않는다.
        if (await claudeConfigDir() !== claudeAppDir) return;
        await logoutClaude({ spawn, configDir: claudeAppDir });
        // 앱 로그인 전에 쓰던 폴더(사용자가 고른 계정)가 있으면 그리로 되돌린다. 없으면 기본 로그인(~/.claude)이다.
        const previous = (await readSettingsJson(settingsPath))['claudePreviousConfigDir'];
        await updateSettingsFile(settingsPath, {
          claudeConfigDir: typeof previous === 'string' && previous !== claudeAppDir ? previous : undefined,
          claudePreviousConfigDir: undefined,
        });
        return;
      }
      await removeToken(authPath, id);
    },
    async login(id) {
      // 같은 id 로 진행 중인 로그인은 멈추고 새로 시작한다. 멈춘 쪽은 이벤트를 보내지 않는다.
      logins.get(id)?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      logins.set(id, controller);
      const current = (): boolean => logins.get(id) === controller;
      try {
        if (id === 'claude') {
          // 앱 전용 계정 폴더로 로그인한다. 사용자의 기본 Claude Code 로그인은 그대로 둔다.
          await loginClaudeWith({
            configDir: claudeAppDir, signal,
            openUrl: (url) => {
              if (!current()) return;
              emit({ type: 'login', id, state: 'open-url', url });
              options.openUrl?.(url);
            },
          });
          const previous = await claudeConfigDir();
          await updateSettingsFile(settingsPath, {
            claudeConfigDir: claudeAppDir,
            ...(previous !== undefined && previous !== claudeAppDir ? { claudePreviousConfigDir: previous } : {}),
          });
          // 연결 화면이 마지막 값(로그인 전 상태)을 보이지 않게 Claude 상태를 새로 확인해 둔다. 실패해도 로그인은 끝났다.
          await connections({ fresh: true }).catch(() => undefined);
        } else if (id === 'chatgpt') {
          await loginChatGPTWith({
            store: tokens, signal, home,
            openUrl: (url) => {
              if (!current()) return;
              emit({ type: 'login', id, state: 'open-url', url });
              options.openUrl?.(url);
            },
          });
        } else {
          await loginGrokWith({
            store: tokens, signal,
            show: (start) => {
              if (!current()) return;
              const verificationUrl = start.verificationUriComplete ?? start.verificationUri;
              emit({ type: 'login', id, state: 'device-code', userCode: start.userCode, verificationUrl });
              options.openUrl?.(verificationUrl);
            },
          });
        }
        // 로그인 함수가 끝났으면 토큰은 이미 저장됐다. 그 사이에 취소가 와도 연결된 것이 사실이다.
        if (current()) emit({ type: 'login', id, state: 'done' });
      } catch (error) {
        if (current()) emit({ type: 'login', id, state: 'failed', message: loginFailure(error, signal) });
      } finally {
        if (current()) logins.delete(id);
      }
    },
    async cancelLogin(id) {
      logins.get(id)?.abort();
    },
    listPacks: () => library.list(),
    getPack: (packId) => library.get(packId),
    importPack(source) {
      if (source.kind === 'folder') return library.importFolder(source.path, source.market);
      if (source.kind === 'ocpack') return library.importOcpack(source.path, source.market);
      return library.importCard(source.path, source.rating ?? '19', source.market);
    },
    removePack: (packId) => library.remove(packId),
    onPacksChanged: (listener) => library.onChange(() => listener()),
    packsChanged: (packId) => library.invalidate(packId),
    onEvent(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    stopLogins() {
      for (const controller of logins.values()) controller.abort(IMMEDIATE_STOP);
    },
  };
}
