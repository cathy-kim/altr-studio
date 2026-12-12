import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { claudeModelOf, type ConnectionId, type ConnectionStatus, type Connector, type LocaleState, type Pack, type PluginApi } from '@opencharacter/core/studio';
import { DEFAULT_MODELS } from '@opencharacter/node/studio';
import { app, BrowserWindow, dialog, nativeImage, net, protocol, session, shell } from 'electron';
import { preloadFile, rendererPage } from './app-mode.ts';
import { ASSET_SCHEME, assetType, audioResponse, resolveAsset } from './asset-protocol.ts';
import { appPermissions, appScreenUrl, isHttpsUrl, navigationGuards, trustedSender } from './guards.ts';
import { announcePackWrites } from './pack-changes.ts';
import { importExtensions, importKindOf } from './pick-kind.ts';
import type { createPluginHost } from './plugin-host.ts';
import { confirmStdioInstall } from './stdio-confirm.ts';
import { createStudioChat } from './studio-chat.ts';
import { createStudioDraw } from './studio-draw.ts';
import { studioEditor } from './studio-editor.ts';
import { createStudioLink } from './studio-link.ts';
import { protectStudioPacks } from './studio-pack-access.ts';
import { createStudioShare, withWorkShare } from './studio-share.ts';
import { createStudioSnapshots } from './studio-snapshots.ts';
import { createStudioWorkspace, withWorkLocks } from './studio-team-workspace.ts';
import { withStudioWorkspace } from './studio-workspace.ts';

// 데스크톱 메인의 Studio 조립(공개). Studio 단독 메인(studio.ts)과 본 앱 메인(index.ts)이 같이 쓴다.
// 확장하는 앱은 여기에 미리 대화·예시 팩 같은 기능을 인자로 더할 수 있다.

type HostOptions = Parameters<typeof createPluginHost>[0];
type PluginHost = Awaited<ReturnType<typeof createPluginHost>>;

/** https 주소만 기본 브라우저로 연다. */
export function openExternal(url: string): void {
  try {
    if (isHttpsUrl(url)) void shell.openExternal(url);
  } catch {
    // 주소가 아니면 무시한다
  }
}

/**
 * 팩 그림·소리를 여는 oc-asset 주소. 팩 밖을 가리키면 404 다. 마켓 표지(oc-asset://market-cover/<id>/<version>)는 marketCover 로 읽는다.
 * app.whenReady 뒤에 부른다(스킴 특권 등록은 준비 전에 registerAssetScheme 으로 한다).
 */
export function handleAssetProtocol(home: string, marketCover: (id: string, version: string) => Promise<Response>): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const cover = /^oc-asset:\/\/market-cover\/([\w.-]+)\/([\w.-]+)$/.exec(request.url);
    if (cover) return marketCover(cover[1]!, cover[2]!).catch(() => new Response(null, { status: 404 }));
    const path = resolveAsset(home, request.url);
    if (path === null) return new Response('not found', { status: 404 });
    const type = assetType(path) ?? 'application/octet-stream';
    if (type.startsWith('audio/') || type.startsWith('video/')) return audioResponse(path, type, request.headers.get('range'));
    const response = await net.fetch(pathToFileURL(path).toString());
    return new Response(response.body, { status: response.status, headers: { 'Content-Type': type } });
  });
}

/** oc-asset 스킴의 특권. 앱이 준비되기 전에 부른다. */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
}

/**
 * 앱 창을 만든다. 본 앱(index.html)이나 Studio 단독 앱(studio.html)을 열 프리로드를 붙이고, 복사 버튼 권한은 이 창의 앱 화면에만 준다.
 * 창 밖으로 나가는 이동·새 창은 https 만 기본 브라우저로 연다. load 는 화면을 불러온다(언어를 query 로 넘긴다).
 */
export function createAppWindow(studioOnly: boolean): { window: BrowserWindow; fromWindow: (event: unknown) => boolean; load(locale: string): Promise<void> } {
  const window = new BrowserWindow({
    width: 1200, height: 800, minWidth: 380, minHeight: 600, show: false, title: 'ALTR Studio',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: join(import.meta.dirname, '../preload', preloadFile(studioOnly)) },
  });
  const page = rendererPage(studioOnly);
  const devPage = (devUrl: string): string => page === 'index.html' ? devUrl : new URL(page, devUrl.replace(/\/?$/, '/')).href;
  // 복사 버튼의 clipboard-sanitized-write 만 이 창의 앱 화면에서 허용한다. 다른 권한·다른 창(World 등)은 거절한다
  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  const appScreen = devUrl !== undefined ? devPage(devUrl) : pathToFileURL(join(import.meta.dirname, '../renderer', page)).href;
  session.defaultSession.setPermissionRequestHandler(appPermissions(contents => contents === window.webContents, appScreenUrl([appScreen])));
  const guards = navigationGuards(openExternal);
  window.webContents.on('will-navigate', (event, url) => guards.willNavigate(event, url));
  window.webContents.on('will-redirect', (event) => guards.willRedirect(event));
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  return {
    window,
    fromWindow: trustedSender(() => window.webContents.mainFrame),
    async load(locale) {
      if (devUrl !== undefined) {
        const url = new URL(devPage(devUrl));
        url.searchParams.set('locale', locale);
        await window.loadURL(url.href);
      } else {
        await window.loadFile(join(import.meta.dirname, '../renderer', page), { query: { locale } });
      }
    },
  };
}

/** 팩 가져오기 대상을 고른다(폴더·.ocpack, cards 면 캐릭터 카드도). 카드를 바꿀 수 없는 빌드는 카드 확장자를 보이지 않는다. */
export async function pickImport(window: BrowserWindow, { cards = true }: { cards?: boolean } = {}): Promise<{ kind: 'folder' | 'card' | 'ocpack'; path: string } | null> {
  const result = await dialog.showOpenDialog(window, {
    title: desktopMessages('importPack'),
    properties: ['openFile', 'openDirectory'],
    filters: [{ name: desktopMessages(cards ? 'packFolderOcpackOrCharacterCard' : 'packFolderOrOcpack'), extensions: importExtensions(cards) }],
  });
  const path = result.filePaths[0];
  if (result.canceled || path === undefined) return null;
  return { kind: importKindOf(path, (await stat(path)).isDirectory()), path };
}

/** 플러그인 호스트가 창에 띄우는 확인·고르기·저장 대화상자. */
export function pluginHostDialogs(window: BrowserWindow): Pick<HostOptions,
  'confirmImageWrite' | 'openUrl' | 'confirmStdio' | 'revealSavedCover' | 'pickCoverDestination' | 'previewImage' | 'pick'> {
  return {
    async confirmImageWrite(pluginName, projectId, relative) {
      const result = await dialog.showMessageBox(window, {
        type: 'question', message: desktopMessages('saveTheGeneratedImageToThisPack'),
        detail: pluginName + ' → ' + projectId + '/' + relative,
        buttons: [desktopMessages('cancel'), desktopMessages('saveToPack')], cancelId: 0, defaultId: 0,
      });
      return result.response === 1;
    },
    async openUrl(url) {
      // MCP OAuth 주소는 서버가 정한다. https 가 아니면 열지 않는다.
      if (!isHttpsUrl(url)) throw new Error(desktopMessages('onlyHttpsLinksCanBeOpened'));
      await shell.openExternal(url);
    },
    confirmStdio: confirmStdioInstall({ showMessageBox: (parent, options) => dialog.showMessageBox(parent, options) }, window),
    revealSavedCover: path => shell.showItemInFolder(path),
    async pickCoverDestination() {
      const saved = await dialog.showSaveDialog(window, { title: desktopMessages('saveCoverAgain'), defaultPath: desktopMessages('coverPng'),
        filters: [{ name: desktopMessages('pngImage'), extensions: ['png'] }] });
      return saved.canceled ? null : saved.filePath;
    },
    async previewImage(path) {
      const image = nativeImage.createFromPath(path);
      if (image.isEmpty()) return;
      const { width, height } = image.getSize();
      const scale = Math.min(1, 480 / width, 480 / height);
      return image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }).toDataURL();
    },
    async pick(kind) {
      if (kind === 'folder' || kind === 'skill') {
        const result = await dialog.showOpenDialog(window, { title: kind === 'folder' ? desktopMessages('chooseASkillFolder') : desktopMessages('chooseSkillMd'),
          properties: [kind === 'folder' ? 'openDirectory' : 'openFile'],
          ...(kind === 'skill' && { filters: [{ name: 'SKILL.md', extensions: ['md'] }] }) });
        return result.canceled ? null : result.filePaths[0] ?? null;
      }
      if (kind === 'audio') {
        const result = await dialog.showOpenDialog(window, { properties: ['openFile'], title: desktopMessages('chooseYourAudioFile'),
          filters: [{ name: desktopMessages('audioFile'), extensions: ['mp3', 'wav', 'ogg', 'm4a'] }] });
        return result.canceled ? null : result.filePaths[0] ?? null;
      }
      const reference = kind === 'reference';
      const result = await dialog.showOpenDialog(window, { properties: ['openFile'],
        title: reference ? desktopMessages('chooseReferences') : desktopMessages('chooseAWorkPackage'),
        filters: [{ name: reference ? desktopMessages('references') : desktopMessages('plugin'), extensions: reference
          ? ['pdf','docx','txt','md','png','jpg','jpeg','webp','avif','gif','bmp'] : ['ocplugin'] }] });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
  };
}

/** Studio 의 모델 호스트: 연결 상태·연결부와, 연결마다 쓸 모델(Claude 는 settings.json 에서 고른 것, 직접 API 는 설정한 모델). */
export interface StudioModelHost {
  preferences(): Promise<LocaleState>;
  getPack(packId: string): Promise<Pack | undefined>;
  connections(options?: { fresh?: boolean }): Promise<ConnectionStatus[]>;
  connectorFor(id: ConnectionId, model: string): Connector;
  modelFor(provider: ConnectionId): Promise<string>;
}

export function studioModelHost(options: {
  home: string;
  preferences: () => Promise<LocaleState>;
  host: { getPack(packId: string): Promise<Pack | undefined>; connections(options?: { fresh?: boolean }): Promise<ConnectionStatus[]> };
  connectorFor(id: ConnectionId, model: string): Connector;
}): StudioModelHost {
  const { home, host } = options;
  return {
    preferences: options.preferences,
    getPack: host.getPack, connections: host.connections, connectorFor: options.connectorFor,
    async modelFor(provider: ConnectionId) {
      if (provider === 'claude') return claudeModelOf(JSON.parse(await readFile(join(home, 'settings.json'), 'utf8').catch(() => '{}')));
      if (provider !== 'openai-compatible') return DEFAULT_MODELS[provider];
      const settings = JSON.parse(await readFile(join(home, 'settings.json'), 'utf8'));
      if (typeof settings.openaiCompatible?.model !== 'string') throw new Error(desktopMessages('configureADirectApiModel'));
      return settings.openaiCompatible.model;
    },
  };
}

/** 확장하는 앱이 Studio 에 더하는 것(미리 대화·예시 팩·로그인 변화 알림). Studio 단독 빌드는 주지 않는다. */
export interface StudioAppExtras {
  /** AI 플레이 실행기: 창의 미리 플레이. */
  play?: { run: NonNullable<NonNullable<PluginApi['editor']>['play']>; cancel(runId: string): Promise<void> };
  /** Studio 홈 예시 그리드. */
  examples?(): Promise<string[]>;
  /** 플러그인 API 에 덧붙이는 기능(미리 대화·팩 상점 등). */
  api?: Partial<PluginApi>;
  /** 계정 로그인 API 를 감싼다(로그인·로그아웃 뒤에 할 일을 붙인다). */
  hostedAuth?(auth: NonNullable<PluginApi['hostedAuth']>): NonNullable<PluginApi['hostedAuth']>;
}

export interface StudioAssembly {
  /** 창에 여는 Studio 플러그인 API(작가 권한 검사를 거친다). */
  studio: PluginApi;
  /** 창과 같은 권한 검사를 거친 편집기(작업 상태·내보내기·되돌리기·공유 포함). */
  editor: NonNullable<PluginApi['editor']>;
  /** 버전 되돌리기(원격 편집기가 쓴다). */
  restoreSnapshot: ReturnType<typeof withStudioWorkspace>['restoreSnapshot'];
  /** 저장 직전 값 기록(창·원격 공용). */
  snapshots: ReturnType<typeof createStudioSnapshots>;
  /** 이 기기가 잡은 노드 잠금을 모두 푼다(창 닫기·앱 종료, releaseLocksOnQuit). */
  releaseWorkLocks: () => Promise<void>;
  /** 계정이 바뀌면 팀 작품 잠금 확인이 앞 계정으로 알아 둔 값을 잊는다. */
  workAccountChanged: () => void;
}

/**
 * Studio 편집기·대화·그림·작업 상태·공유를 조립한다. 팩 폴더에 직접 쓰고, 쓴 뒤 host.packsChanged 로 팩 목록 캐시를 지우고 창에 알린다.
 * check 는 작가 권한 검사(studio-pack-access), knownListing 은 그 검사가 볼 마켓 목록(없으면 모든 로컬 작품을 고칠 수 있다).
 */
export function assembleStudio(options: {
  home: string;
  plugins: Pick<PluginHost, 'api' | 'shareRequest'>;
  host: {
    getPack(packId: string): Promise<Pack | undefined>;
    listPacks(): Promise<Array<{ id: string }>>;
    packsChanged(packId?: string): void;
    importPack(source: { kind: 'ocpack'; path: string }): ReturnType<StudioShareImport>;
    removePack(packId: string): Promise<void>;
  };
  modelHost: StudioModelHost;
  check(packId: string, operation: 'preview' | 'edit'): Promise<void>;
  knownListing: Parameters<typeof protectStudioPacks>[1];
  /** 저장 직전 값 기록. 다른 저장 통로와 같은 기록을 쓰려면 넘긴다. 없으면 새로 연다. */
  snapshots?: ReturnType<typeof createStudioSnapshots>;
  extras?: StudioAppExtras;
  /** 검사(e2e) 모드의 가짜 대화·그림(OPENCHARACTER_E2E_STUDIO_CHAT·_DRAW). */
  fake?: { chat?: { ms: number }; draw?: { ms: number } };
}): StudioAssembly {
  const { home, plugins, host, check, extras = {}, fake = {} } = options;
  const snapshots = options.snapshots ?? createStudioSnapshots(home);
  // Studio 편집기는 팩 폴더에 직접 쓴다. 쓴 뒤 팩 목록 캐시를 지우고 창에 알린다.
  const editor = announcePackWrites(studioEditor(home, options.modelHost), id => host.packsChanged(id));
  // Studio 채팅: 고치기와 같은 모델 길. 모델이 그려 달라고 한 그림은 노드 다시 그리기와 같은 그림 도구 길로 그린다.
  const chatRun = createStudioChat({ getPack: id => host.getPack(id), revise: editor.revise?.bind(editor), revisePack: editor.revisePack?.bind(editor),
    draw: input => drawRun.run(input), cancelDraw: runId => drawRun.cancel(runId) }, fake.chat ? { fake: fake.chat } : {});
  // 작업 상태·내보내기·버전 되돌리기: 창과 원격이 같은 구현을 쓴다(작가 권한 검사 포함).
  const workspace = withStudioWorkspace(editor, { home, check, readPack: id => host.getPack(id), snapshots });
  // Studio 그림(노드 다시 그리기·캔버스 프롬프트): 설치된 그림 플러그인 길.
  const drawRun = createStudioDraw({ plugins: plugins.api, async importImage(id, dataUrl) {
    if (!editor.importImage) throw new Error(desktopMessages('couldNotPrepareImageGeneration'));
    return editor.importImage(id, dataUrl);
  }, recordImage: workspace.recordImage }, fake.draw ? { fake: fake.draw } : {});
  const { play, examples, hostedAuth } = extras;
  const studio = protectStudioPacks({ ...plugins.api, editor: { ...workspace,
    ...(play && { cancelPlay: play.cancel, async play(input) { await check(input.packId, 'preview'); return play.run(input); } }),
    ...(examples && { examples }),
    cancelChat: chatRun.cancel,
    onChatStep: chatRun.onStep,
    cancelDraw: drawRun.cancel,
    async draw(input) { await check(input.packId, 'edit'); return drawRun.run(input); },
    // 채팅은 팩 전체를 모델에 넣고 고칠 값을 돌려준다: 고칠 수 있는(작가) 작품만.
    async chat(input) { await check(input.packId, 'edit'); return chatRun.run(input); } },
    ...extras.api,
    ...(plugins.api.hostedAuth && { hostedAuth: hostedAuth ? hostedAuth(plugins.api.hostedAuth) : plugins.api.hostedAuth }),
  }, options.knownListing);
  // 작품 단위 공유: 보기 역할은 읽기 전용, 저장 뒤 공유 중인 작품의 새 리비전을 서버에 올린다.
  const share = createStudioShare({ home, request: plugins.shareRequest, bundle: id => editor.bundle(id),
    importOcpack: path => host.importPack({ kind: 'ocpack', path }), removePack: id => host.removePack(id),
    hasPack: async id => (await host.listPacks()).some(pack => pack.id === id) });
  // 워크스페이스(팀): 팀 작품은 공유 묶음 경로로 받고, 공유·팀 작품의 저장은 먼저 노드 잠금을 확인한다.
  const team = createStudioWorkspace({ home, request: plugins.shareRequest, share });
  studio.editor = withWorkLocks(withWorkShare(studio.editor!, share), team);
  studio.share = share;
  studio.workspace = team;
  studio.link = createStudioLink({ home, request: plugins.shareRequest, readPack: id => host.getPack(id) });
  return { studio, editor: studio.editor, restoreSnapshot: workspace.restoreSnapshot, snapshots, releaseWorkLocks: team.releaseAll, workAccountChanged: team.accountChanged };
}

type StudioShareImport = Parameters<typeof createStudioShare>[0]['importOcpack'];
