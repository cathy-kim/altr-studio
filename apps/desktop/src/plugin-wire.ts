import type { HostedImages, ImageRequest } from '@opencharacter/ui/studio-app';
import { createPluginActions, pollStudioPresence, STUDIO_WORKSPACE_METHODS, type StudioWorkspaceApi, type ManifestParseContext, type parseManifest, type AudioKind, type AudioPlacement, type PluginApi, type PluginIpcCommand, type PluginIpcEvent, type SignupConsent, type ClaudeModel } from '@opencharacter/core/studio';

import { managementClient, type ManagementCommand } from './management-wire.ts';
import type { StudioWorldCommand, StudioWorldStatus, WorldListResult, WorldResult, WorldSubmitResult } from './main/studio-world-publish.ts';
export { PLUGINS, PLUGIN_EVENTS } from './plugin-channel.ts';
export type Command = PluginIpcCommand
  | { type: 'project-disabled'; projectId: string; legacyDisabled?: string[] }
  | { type: 'project-tool-enabled'; projectId: string; command: string; enabled: boolean }
  | { type: 'draft-preview-url' }
  | { type: 'studio-story-preview'; args: Parameters<NonNullable<PluginApi['startStoryPreview']>> }
  | { type: 'save-billing-account'; id: string; input: Omit<import('@opencharacter/core/studio').BillingAccount, 'asOf'> }
  | { type: 'draft-create'; input: import('@opencharacter/core/studio').DraftInput }
  | { type: 'draft-fill'; id: string; input: import('@opencharacter/core/studio').DraftInput }
  | { type:'draft-revise'; id:string; characterId:string; provider:import('@opencharacter/core/studio').ChatProviderId; messages:import('@opencharacter/core/studio').DraftMessage[] }
  | { type: 'draft-save'; id: string; edit: import('@opencharacter/core/studio').StudioEdit }
  | { type: 'draft-assets' | 'draft-bundle' | 'draft-access'; id: string }
  | { type: 'draft-import-image'; id: string; dataUrl: string }
  | { type: 'studio-create'; input: import('./main/studio-create.ts').StudioCreateInput }
  | { type: 'studio-layout-get'; id: string }
  | { type: 'studio-layout-set'; id: string; layout: import('@opencharacter/core/studio').StudioLayout }
  | { type: 'studio-play'; input: import('@opencharacter/core/studio').StudioPlayInput }
  | { type: 'studio-play-cancel'; runId: string }
  | { type: 'studio-chat'; input: import('@opencharacter/core/studio').StudioChatInput }
  | { type: 'studio-chat-cancel'; runId: string }
  | { type: 'studio-draw'; input: import('@opencharacter/core/studio').StudioDrawInput }
  | { type: 'studio-draw-cancel'; runId: string }
  /** world 는 format 이 'world' 일 때 화면이 고친 세계 문서(main 이 다시 검사한다). */
  | { type: 'studio-export'; id: string; format: import('@opencharacter/core/studio').StudioExportFormat; world?: unknown }
  | { type: 'studio-world-draft'; id: string }
  | { type: 'studio-world-draft-save'; id: string; world: unknown }
  | { type: 'studio-examples' }
  | { type: 'studio-snapshots'; id: string }
  | { type: 'studio-snapshot-restore'; id: string; snapshotId: string }
  | { type: 'share-state'; id: string }
  | { type: 'share-invite'; id: string; email: string; role: import('@opencharacter/core/studio').WorkShareRole }
  | { type: 'share-role'; id: string; kind: 'member' | 'invite'; member: string; role: import('@opencharacter/core/studio').WorkShareRole }
  | { type: 'share-revoke'; id: string; kind: 'member' | 'invite'; member: string }
  | { type: 'share-incoming' }
  | { type: 'share-enabled' }
  | { type: 'share-accept'; token: string }
  | { type: 'share-open'; workId: string }
  | { type: 'share-pull'; id: string }
  | { type: 'link-enabled' }
  | { type: 'link-state'; id: string }
  | { type: 'link-publish'; id: string }
  | { type: 'link-rotate'; id: string }
  | { type: 'link-revoke'; id: string }
  | { type: 'link-open'; input: string }
  /** 워크스페이스(팀). method 는 STUDIO_WORKSPACE_METHODS 중 하나이고, main 이 목록 밖 이름을 거절한다. */
  | { type: 'workspace'; method: import('@opencharacter/core/studio').StudioWorkspaceMethod; args: unknown[] }
  | { type: 'check-writing'; work: { id: string; text: string } }
  | { type: 'manifest-check'; raw: unknown; origin: 'market' | 'file' }
  | { type: 'management'; request: ManagementCommand }
  | { type: 'run-history' }
  | { type: 'image-status' }
  | { type: 'image-preference'; adultEnabled: boolean }
  | { type: 'image-generate'; input: ImageRequest }
  | { type: 'identity-start' }
  | { type: 'audio-list'; packId: string }
  | { type: 'audio-bytes'; packId: string; trackId: string }
  | { type: 'audio-upload'; packId: string; kind: AudioKind }
  | { type: 'audio-save-generated'; packId:string; title:string; audio:string; placement:AudioPlacement }
  | { type: 'audio-update'; packId: string; id: string; placement: AudioPlacement }
  | { type: 'pick-reference' | 'gemini-get' | 'claude-model-get' | 'gemini-status' | 'gemini-login' | 'gemini-login-cancel' | 'gemini-logout' }
  | { type: 'gemini-set'; on: boolean }
  | { type: 'claude-model-set'; model: ClaudeModel }
  | { type: 'auth-status' }
  | { type: 'auth-start'; email: string; locale: string }
  | { type: 'auth-verify'; email: string; code: string; consent?: SignupConsent }
  | { type: 'auth-logout' }
  | { type: 'auth-google-available' }
  | { type: 'auth-google'; consent?: SignupConsent }
  | { type: 'auth-google-cancel' };

/** 프리로드가 window.studioWorld 로 여는 ALTR World 연결 중계(app:studio-world). 토큰은 메인에만 있고 결과 코드만 돌아온다. */
export interface StudioWorldWire { invoke(cmd: StudioWorldCommand): Promise<unknown> }
/** 프리로드가 window.studioWorld 를 열었는지. 없으면(옛 프리로드·웹) 렌더러는 올리기 줄을 넘기지 않는다. */
export function isStudioWorldWire(value: unknown): value is StudioWorldWire {
  return !!value && typeof value === 'object' && 'invoke' in value && typeof value.invoke === 'function';
}
/** World 게임 올리기 줄(WorldPublishBar)이 쓰는 클라이언트. 메인이 돌려준 결과를 그대로 넘긴다. */
export function createStudioWorldClient(wire: StudioWorldWire) {
  const call = <T,>(cmd: StudioWorldCommand) => wire.invoke(cmd) as Promise<T>;
  return {
    status: () => call<StudioWorldStatus>({ type: 'status' }),
    signIn: () => call<WorldResult>({ type: 'sign-in' }),
    cancelSignIn: () => call<WorldResult>({ type: 'sign-in-cancel' }),
    signOut: () => call<WorldResult>({ type: 'sign-out' }),
    preview: (workId: string, world: unknown, overwrite: boolean) => call<WorldResult>({ type: 'preview', workId, world, overwrite }),
    submit: (world: unknown, resend: boolean) => call<WorldSubmitResult>({ type: 'submit', world, resend }),
    submissions: () => call<WorldListResult>({ type: 'submissions' }),
    unpublish: (id: number) => call<WorldSubmitResult>({ type: 'unpublish', id }),
  };
}

type Subscribe = (listener: (event: PluginIpcEvent) => void) => () => void;

/** 창이 보이는지와 다시 보일 때(렌더러 document). document 가 없으면(시험) 늘 보이는 것으로 본다. */
interface VisibilityDocument { visibilityState?: string; addEventListener(type: 'visibilitychange', fn: () => void): void; removeEventListener(type: 'visibilitychange', fn: () => void): void }
const visibleDocument = () => (globalThis as { document?: VisibilityDocument }).document;

/** 워크스페이스 IPC 클라이언트. onPresence 는 창이 보일 때만 하트비트를 보낸다(core pollStudioPresence). */
export function workspaceClient(call: <T>(cmd: Command) => Promise<T>): StudioWorkspaceApi {
  const methods = Object.fromEntries(STUDIO_WORKSPACE_METHODS.map(method =>
    [method, (...args: unknown[]) => call({ type: 'workspace', method, args })])) as unknown as Omit<StudioWorkspaceApi, 'onPresence'>;
  return {
    ...methods,
    onPresence: (packId, focus, listener) => pollStudioPresence({
      presence: methods.presence, packId, focus, listener,
      visible: () => visibleDocument()?.visibilityState !== 'hidden',
      onVisible(callback) {
        const doc = visibleDocument();
        if (!doc) return () => undefined;
        const onChange = () => { if (doc.visibilityState !== 'hidden') callback(); };
        doc.addEventListener('visibilitychange', onChange);
        return () => doc.removeEventListener('visibilitychange', onChange);
      },
    }),
  };
}
/** 프리로드가 window.pluginWire 로 여는 중계. 렌더러가 이 위에 createPluginClient 를 만든다. */
export interface PluginWire { invoke(cmd: Command): Promise<unknown>; subscribe: Subscribe }
export function createPluginClient(invoke: (cmd: Command) => Promise<unknown>, subscribe: Subscribe) {
  function call<T>(cmd: Command): Promise<T> { return invoke(cmd) as Promise<T>; }
  const actions = createPluginActions(invoke);
  // 시장 잠금 안내는 서버 응답마다 한 번만 온다. 화면이 구독하기 전에 온 안내는 보관했다가 첫 구독자에게 한 번 넘긴다.
  type MarketLock = Omit<Extract<PluginIpcEvent, { type: 'market-locked' }>, 'type'>;
  const lockListeners = new Set<(lock: MarketLock) => void>();
  let pendingLock: MarketLock | undefined;
  subscribe(e => {
    if (e.type !== 'market-locked') return;
    const lock = { requested: e.requested, applied: e.applied, until: e.until };
    if (lockListeners.size === 0) pendingLock = lock;
    else for (const listener of lockListeners) listener(lock);
  });
  const onMarketLocked = (listener: (lock: MarketLock) => void) => {
    lockListeners.add(listener);
    const pending = pendingLock;
    pendingLock = undefined;
    if (pending) listener(pending);
    return () => { lockListeners.delete(listener); };
  };
  const pluginApi: PluginApi = {
    projectTools: {
      disabled: (projectId, legacyDisabled) => call({type:'project-disabled', projectId, ...(legacyDisabled && {legacyDisabled})}),
      setEnabled: (projectId, command, enabled) => call({type:'project-tool-enabled', projectId, command, enabled}),
    },
    draftPreviewUrl: () => call({ type: 'draft-preview-url' }),
    startStoryPreview: (...args) => call({ type:'studio-story-preview', args }),
    saveBillingAccount: (id, input) => call({ type: 'save-billing-account', id, input }),
    editor: {
      create: input => call({ type: 'draft-create', input }),
      fill: (id, input) => call({ type: 'draft-fill', id, input }),
      revise:(id,characterId,provider,messages)=>call({type:'draft-revise',id,characterId,provider,messages}),
      save: (id, edit) => call({ type: 'draft-save', id, edit }),
      assets: id => call({ type: 'draft-assets', id }),
      access: id => call({ type: 'draft-access', id }),
      importImage: (id, dataUrl) => call({ type: 'draft-import-image', id, dataUrl }),
      bundle: id => call({ type: 'draft-bundle', id }),
      layout: id => call({ type: 'studio-layout-get', id }),
      saveLayout: (id, layout) => call({ type: 'studio-layout-set', id, layout }),
      play: input => call({ type: 'studio-play', input }),
      cancelPlay: runId => call({ type: 'studio-play-cancel', runId }),
      chat: input => call({ type: 'studio-chat', input }),
      cancelChat: runId => call({ type: 'studio-chat-cancel', runId }),
      onChatStep: listener => subscribe(e => { if (e.type === 'studio-chat-step') listener(e.event); }),
      draw: input => call({ type: 'studio-draw', input }),
      cancelDraw: runId => call({ type: 'studio-draw-cancel', runId }),
      exportFile: (id, format, world) => call({ type: 'studio-export', id, format, ...(world === undefined ? {} : { world }) }),
      worldDraft: id => call({ type: 'studio-world-draft', id }),
      saveWorldDraft: (id, world) => call({ type: 'studio-world-draft-save', id, world }),
      examples: () => call({ type: 'studio-examples' }),
      snapshots: id => call({ type: 'studio-snapshots', id }),
      restoreSnapshot: (id, snapshotId) => call({ type: 'studio-snapshot-restore', id, snapshotId }),
    },
    share: {
      state: id => call({ type: 'share-state', id }),
      invite: (id, email, role) => call({ type: 'share-invite', id, email, role }),
      setRole: (id, kind, member, role) => call({ type: 'share-role', id, kind, member, role }),
      revoke: (id, kind, member) => call({ type: 'share-revoke', id, kind, member }),
      incoming: () => call({ type: 'share-incoming' }),
      enabled: () => call({ type: 'share-enabled' }),
      accept: token => call({ type: 'share-accept', token }),
      open: workId => call({ type: 'share-open', workId }),
      pull: id => call({ type: 'share-pull', id }),
    },
    link: {
      enabled: () => call({ type: 'link-enabled' }),
      state: id => call({ type: 'link-state', id }),
      publish: id => call({ type: 'link-publish', id }),
      rotate: id => call({ type: 'link-rotate', id }),
      revoke: id => call({ type: 'link-revoke', id }),
      open: input => call({ type: 'link-open', input }),
    },
    workspace: workspaceClient(call),
    management: managementClient(request => call({ type: 'management', request }), fn => subscribe(e => { if (e.type === 'first-use') fn(); })),
    connections: { providers: () => call({ type: 'mcp-providers' }), login: url => call({ type: 'mcp-login', url }),
      probe: (url, apiKey, anonymous) => call({ type: 'mcp-probe', url, apiKey, anonymous }),
      connectors: () => call({ type: 'mcp-connectors' }), disconnect: id => call({ type: 'mcp-disconnect', id }),
      previewConnector: id => call({ type: 'mcp-connector-preview', id }), connectConnector: id => call({ type: 'mcp-connector-connect', id }) },
    host: 'desktop',
    runHistory: () => call({ type: 'run-history' }),
    authorSummary: period => call({ type: 'author-summary', period }),
    authorConnect: () => call({ type: 'author-connect' }),
    authorConnectOnboard: residenceCountry => call({ type: 'author-connect-onboard', residenceCountry }),
    authorPayouts: () => call({ type: 'author-payouts' }),
    reviewWork: (pluginId, stars) => call({ type: 'work-review', pluginId, stars }),
    audio: {
      list: packId => call({ type: 'audio-list', packId }),
      readBytes: (packId, trackId) => call({ type: 'audio-bytes', packId, trackId }),
      upload: (packId, kind) => call({ type: 'audio-upload', packId, kind }),
      saveGenerated: (packId,title,audio,placement) => call({type:'audio-save-generated',packId,title,audio,placement}),
      update: (packId, id, placement) => call({ type: 'audio-update', packId, id, placement }),
    },
    preview: { run: input => call({ type: 'pack-preview', input }), cancel: runId => call({ type: 'cancel-pack-preview', runId }) },
    packMarket: adult => call({ type: 'pack-market', adult }),
    packListing: (id, by) => call({ type: 'pack-listing', id, by }),
    startPackChat: (pluginId, mode, provider, characterId, maxKrw, greeting) => call({ type: 'start-pack-chat', pluginId, mode, provider, characterId, maxKrw, greeting }),
    mediaQuote: input => call({ type: 'media-quote', input }),
    mediaGenerate: input => call({ type: 'media-generate', input }),
    chatTools: conversationId => call({ type: 'chat-tools', conversationId }),
    wallet: () => call({ type: 'wallet' }),
    saveCover: receiptId => call({ type: 'save-cover', receiptId }),
    checkout: (order, key) => call({ type: 'checkout', order, key }),
    market: query => call({ type: 'market', query }),
    detail: id => call({ type: 'detail', id }),
    linkInstall: (id, accountKey) => call({ type: 'link-install', id, accountKey }),
    review: (id, rating, body) => call({ type: 'review', id, rating, body }),
    inspect: src => call({ type: 'inspect', src }),
    install: (src, consent, target, scope) => call({ type: 'install', src, consent, target, ...(scope && { scope }) }),
    list: () => call({ type: 'list' }),
    setEnabled: (id, on) => call({ type: 'set-enabled', id, on }),
    revoke: (id, perms) => call({ type: 'revoke', id, perms }),
    remove: id => call({ type: 'remove', id }),
    plan: input => call({ type: 'plan', input }),
    run: (plan, approved) => call({ type: 'run', plan, approved }),
    cancel: runId => call({ type: 'cancel', runId }),
    answerApproval: response => call({ type: 'approval', response }),
    ...actions,
    author: { ...actions.author, checkWriting: work => call({ type: 'check-writing', work }) },
    onEvent: listener => subscribe(e => { if (e.type === 'run') listener(e.event); }),
    onMarketLocked,
    hostedAuth: {
      status: () => call({ type: 'auth-status' }),
      start: (email, locale) => call({ type: 'auth-start', email, locale }),
      verify: (email, code, consent) => call({ type: 'auth-verify', email, code, consent }),
      logout: () => call({ type: 'auth-logout' }),
      googleAvailable: () => call({ type: 'auth-google-available' }),
      google: consent => call({ type: 'auth-google', ...(consent && { consent }) }),
      googleCancel: () => call({ type: 'auth-google-cancel' }),
      onSignedOut: listener => subscribe(e => { if (e.type === 'signed-out') listener(); }),
    },
  };
  const hostedImages: HostedImages = {
    status: () => call({ type: 'image-status' }),
    preference: adultEnabled => call({ type: 'image-preference', adultEnabled }),
    generate: input => call({ type: 'image-generate', input }),
    verifyAdult: () => call<string>({ type: 'identity-start' }),
  };
  return { pluginApi, hostedImages, pickReference: () => call<string | null>({ type: 'pick-reference' }),
    /** 매니페스트 검사는 메인 프로세스가 한다(렌더러 번들에 zod 를 묶지 않는다). 내장(bundled) 검사는 열지 않는다. */
    checkManifest: (raw: unknown, ctx: ManifestParseContext) => ctx.origin === 'bundled'
      ? Promise.reject(new Error('bundled_manifest_check'))
      : call<ReturnType<typeof parseManifest>>({ type: 'manifest-check', raw, origin: ctx.origin }),
    /** Studio 홈 입력 한 줄과 종류로 새 작품을 만든다(studioCreate). 작품 id 를 돌려준다. */
    studioCreate: (input: import('./main/studio-create.ts').StudioCreateInput) => call<string>({ type: 'studio-create', input }),
    geminiCli: { getEnabled: () => call<boolean>({ type: 'gemini-get' }), setEnabled: (on: boolean) => call<void>({ type: 'gemini-set', on }),
      status: () => call<import('@opencharacter/node/studio').GeminiCliStatus & { installed: boolean }>({ type: 'gemini-status' }), login: () => call<void>({ type: 'gemini-login' }),
      cancelLogin: () => call<void>({ type: 'gemini-login-cancel' }), logout: () => call<void>({ type: 'gemini-logout' }) },
    claudeModel: { get: () => call<ClaudeModel>({ type: 'claude-model-get' }), set: (model: ClaudeModel) => call<void>({ type: 'claude-model-set', model }) } };
}
