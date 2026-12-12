// Studio 단독 메인(공개 빌드의 메인 진입, electron-vite --mode studio 나 본 앱 진입이 없는 체크아웃).
// Studio 호스트(연결·로그인·팩 보관함)와 플러그인 호스트·Studio 편집기만 조립한다. 대화 엔진·팩 상점·미리 대화·원격 기기 연결·
// 계정 보관함 동기화·번들/예시 팩·자동 업데이트는 조립하지 않는다.
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getLocale, setLocale, type Gender, type Locale } from '@opencharacter/core/locale';
import type { LoginEvent, PluginIpcEvent } from '@opencharacter/core/studio';
import {
  createClaudeBridgeExecutor, createConnectionRegistry, createNodeMcpNetwork, createStudioHost, defaultHome, localeSettings, loginChatGPT, spawnCli, useSecretCipher,
} from '@opencharacter/node/studio';
import { app, dialog, ipcMain, safeStorage, shell } from 'electron';
import { PLUGIN_EVENTS } from '../plugin-channel.ts';
import { EVENT_CHANNEL } from '../studio-wire.ts';
import { devRepoRoot } from './app-mode.ts';
import { assetUrl } from './asset-protocol.ts';
import { secretCipherFrom } from './auth-store.ts';
import { guiPath, loginShellPath, mergePath } from './gui-path.ts';
import { guardSender } from './guards.ts';
import { initializeLocale } from './locale/startup.ts';
import { forwardPackChanges, PACKS_CHANGED_CHANNEL } from './pack-changes.ts';
import { createPluginHost } from './plugin-host.ts';
import { freePublish } from './publish-free.ts';
import { registerPluginIpc } from './plugins-ipc.ts';
import { setPackagedBuild } from './prod-keys.ts';
import { assembleStudio, createAppWindow, handleAssetProtocol, openExternal, pickImport, pluginHostDialogs, registerAssetScheme, studioModelHost } from './studio-app.ts';
import { registerStudioHostIpc } from './studio-ipc.ts';
import { studioAccessCheck } from './studio-pack-access.ts';
import { studioTestConnections, testUserDataDir } from './studio-test-mode.ts';
import { resolveWorldOrigin } from './studio-world-auth.ts';
import { createStudioWorld, registerStudioWorldIpc } from './studio-world-publish.ts';
import { releaseLocksOnQuit } from './studio-team-workspace.ts';

/** 공개 Studio 빌드가 설정 없이 붙는 World 출처(운영 World). 공개 MCP OAuth 주소라 비밀이 아니다. */
const STUDIO_WORLD_DEFAULT_ORIGIN = 'https://world.altr.bio';

// 저장소 위치는 앱이 준비되기 전에 정해야 한다. 배포 빌드는 환경변수로 검사 모드(가짜 연결·격리 저장소)가 켜지지 않는다.
const e2eUserData = app.isPackaged ? undefined : testUserDataDir(process.env);
if (e2eUserData) app.setPath('userData', e2eUserData);

registerAssetScheme();

async function main(): Promise<void> {
  await app.whenReady();
  setPackagedBuild(app.isPackaged);
  if (process.platform === 'darwin') {
    process.env.PATH = guiPath(process.env.PATH, homedir());
    // nvm·volta 등 셸 설정에서 붙는 폴더의 claude 도 찾는다. 기다리지 않는다: 연결 상태는 5초 캐시라 다음 확인에 반영된다.
    void loginShellPath(process.env.SHELL).then((path) => { if (path) process.env.PATH = mergePath(process.env.PATH, path); });
  }
  // API 키·ChatGPT 토큰은 OS 키체인(safeStorage)으로 암호화한다. 키체인을 못 쓰면 평문 0600 파일로 남는다.
  useSecretCipher(secretCipherFrom(safeStorage));
  const home = process.env.OPENCHARACTER_HOME ?? defaultHome();
  const preferences = localeSettings(home);
  const initial = await initializeLocale(preferences);
  if (!initial) {
    app.quit();
    return;
  }
  const testConnections = app.isPackaged ? undefined : studioTestConnections(process.env);
  const registry = createConnectionRegistry({ home, fetch, spawn: spawnCli, now: Date.now, claudeExecutor: createClaudeBridgeExecutor() });
  const host = createStudioHost({
    home, openUrl: openExternal, spawn: spawnCli, connections: testConnections ?? registry.connections,
    // Claude 로그인은 앱 전용 계정 폴더로 claude auth login 을 띄운다. 검사 모드는 CLI 를 띄우지 않고 바로 끝낸다.
    loginWith: { ...(testConnections && { claude: async () => undefined }), chatgpt: options => loginChatGPT({
      ...options,
      showDeviceCode: (userCode, verificationUrl) => send({ type: 'login', id: 'chatgpt', state: 'device-code', userCode, verificationUrl }),
    }) },
  });

  handleAssetProtocol(home, (id, version) => plugins.cover(id, version));
  const resources = app.isPackaged ? process.resourcesPath : devRepoRoot(app.getAppPath());

  const { window, fromWindow, load } = createAppWindow(true);
  function send(event: LoginEvent): void {
    if (!window.isDestroyed()) window.webContents.send(EVENT_CHANNEL, event);
  }
  // 팩 목록이 바뀌면(가져오기·삭제·Studio 편집) 창에 알린다. 창은 Studio 작품 목록을 다시 읽는다.
  const offPackChanges = forwardPackChanges(listener => host.onPacksChanged(listener), () => {
    if (!window.isDestroyed()) window.webContents.send(PACKS_CHANGED_CHANNEL);
  });
  ipcMain.handle('app:pickImport', guardSender(fromWindow, desktopMessages('invalidSender'), () => pickImport(window, { cards: false })));
  ipcMain.handle('app:locale:read', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) throw new Error(desktopMessages('invalidSender'));
    const state = await preferences.read();
    setLocale(state.locale);
    return state;
  });
  ipcMain.handle('app:locale:save', async (event, locale: Locale, gender?: Gender) => {
    if (event.senderFrame !== window.webContents.mainFrame) throw new Error(desktopMessages('invalidSender'));
    const state = await preferences.save(locale, gender);
    setLocale(state.locale);
    return state;
  });

  const plugins = await createPluginHost({
    // 마켓 확장은 이 컴퓨터의 작품을 무료로 올리는 묶기뿐이다(유료·19세·비공개 초안은 본 앱 게시만 다룬다).
    extensions: { market: { publish: freePublish } },
    authorizeImageProject: async (id: string): Promise<void> => checkStudioAccess(id, 'edit'),
    ...pluginHostDialogs(window),
    engine: host,
    home, isolated: !!testConnections, isPackaged: app.isPackaged,
    builtinDir: app.isPackaged ? join(process.resourcesPath, 'plugins/builtin') : join(resources, 'plugins/builtin'),
    workerUrl: pathToFileURL(join(import.meta.dirname, 'extract-worker.js')),
    connections: testConnections ?? registry.connections,
    connector: (id, model, billing) => {
      // 검사 모드의 Studio 대화·그림은 각자의 가짜로 돈다. 플러그인 실행은 실제 연결부를 부르지 않는다.
      if (testConnections) throw new Error(desktopMessages('thisConnectionIsUnavailableInIsolatedMode'));
      return registry.pluginConnector(id, model, billing);
    },
  });
  // 공개 빌드는 팩 상점 목록이 없다: 이 컴퓨터의 작품은 모두 고칠 수 있다(작가 확인은 마켓 목록이 있는 작품에만 한다).
  const knownListing = async () => null;
  const checkStudioAccess = studioAccessCheck(plugins.api, knownListing);
  const modelHost = studioModelHost({ home, preferences: preferences.read, host, connectorFor: registry.connectorFor });
  const { studio, releaseWorkLocks } = assembleStudio({
    home, plugins, host, modelHost, check: checkStudioAccess, knownListing,
    // Studio 채팅·그림: e2e 는 OPENCHARACTER_E2E_STUDIO_CHAT·_DRAW 가짜 턴을 쓴다.
    fake: {
      ...(testConnections && process.env.OPENCHARACTER_E2E_STUDIO_CHAT === '1' && { chat: { ms: Number(process.env.OPENCHARACTER_E2E_STUDIO_CHAT_MS) || 0 } }),
      ...(testConnections && process.env.OPENCHARACTER_E2E_STUDIO_DRAW === '1' && { draw: { ms: Number(process.env.OPENCHARACTER_E2E_STUDIO_DRAW_MS) || 0 } }),
    },
  });
  const offHost = registerStudioHostIpc(ipcMain, host, send, { toAssetUrl: (path) => assetUrl(home, path), trusted: fromWindow });

  const sendPlugin = (event: PluginIpcEvent) => {
    if (!window.isDestroyed()) window.webContents.send(PLUGIN_EVENTS, event);
  };
  // 진행 중인 Gemini·Claude CLI 로그인(브라우저 대기)이 앱 종료 뒤에 남지 않게 한다.
  app.once('before-quit', () => plugins.services.geminiLogin.cancel({ immediate: true }));
  app.once('before-quit', () => host.stopLogins());
  const offPlugins = registerPluginIpc(ipcMain, studio, plugins.services,
    event => !!event && typeof event === 'object' && 'senderFrame' in event && event.senderFrame === window.webContents.mainFrame,
    sendPlugin, plugins.images);
  plugins.addSignedOutListener?.(() => sendPlugin({ type: 'signed-out' }));
  // ALTR World 올리기(세계 게임 로그인·시험 플레이·공개 신청). 설정(ALTR_WORLD_ORIGIN)이 없으면 운영 World 에 붙고(2026-12-11 운영자 결정),
  // 다른 World 는 그 주소로, 끄려면 off 로 둔다. World 토큰은 이 프로세스의 world-auth.bin(safeStorage)에만 있다.
  const studioWorld = createStudioWorld({ origin: resolveWorldOrigin(process.env.ALTR_WORLD_ORIGIN, STUDIO_WORLD_DEFAULT_ORIGIN), home, storage: safeStorage,
    pinned: createNodeMcpNetwork, openUrl: url => shell.openExternal(url) });
  const offWorld = registerStudioWorldIpc(ipcMain, studioWorld,
    event => !!event && typeof event === 'object' && 'senderFrame' in event && event.senderFrame === window.webContents.mainFrame);
  plugins.addMarketLockedListener?.(lock => sendPlugin({ type: 'market-locked', ...lock }));

  const releaseLocks = releaseLocksOnQuit(app, releaseWorkLocks);
  window.on('close', () => {
    // 잡은 노드 잠금은 요청 통로를 닫기 전에 풀기 시작한다(종료는 releaseLocksOnQuit 이 잠깐 기다린다).
    void releaseLocks();
    offPlugins();
    offWorld();
    studioWorld.close();
    plugins.close();
    offHost();
    offPackChanges();
  });
  window.on('closed', () => {
    host.stopLogins();
    app.quit();
  });
  window.once('ready-to-show', () => window.show());
  await load(getLocale());
}

app.on('window-all-closed', () => app.quit());
void main().catch((cause: unknown) => {
  dialog.showErrorBox('ALTR Studio', cause instanceof Error ? cause.message : String(cause));
  app.quit();
});
