import { validationErrorText } from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { randomUUID } from 'node:crypto';
import type { HostedImages } from '@opencharacter/ui/studio-app';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { claudeModelOf, dispatchPluginAction, isStudioWorkspaceMethod, parseManifest, isClaudeModel, isCurrentSignupConsent, type ClaudeModel, type PluginApi, type PluginIpcEvent, type PluginPermissions } from '@opencharacter/core/studio';
import { createRefreshLock, geminiAppHome, IMMEDIATE_STOP, geminiCliStatus, loginGemini, logoutGemini, onPath, openReferenceStore, spawnCli, type GeminiCliStatus } from '@opencharacter/node/studio';
import { PLUGINS, type Command } from '../plugin-wire.ts';
import { managementAction } from './management-action.ts';
import { createStudioLayout } from './studio-layout.ts';
import { createStudioExport } from './studio-export.ts';
import { studioCreate } from './studio-create.ts';
import { studioArgsOk } from './studio-args.ts';

export type PickFile = (kind: 'reference' | 'archive' | 'skill' | 'folder' | 'audio') => Promise<string | null>;
function readSettingsOf(path: string) {
  return async () => {
    try { return JSON.parse(await readFile(path, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
  };
}

/** Gemini CLI 의 Google 로그인. 체크박스(동의)를 켠 뒤에만 로그인을 허용하고, 로그인은 한 번에 하나만 돈다. */
function createGeminiLogin(home: string, readSettings: () => Promise<{ geminiCli?: { enabled?: boolean; riskAccepted?: boolean } }>) {
  const appHome = geminiAppHome(home);
  let running: AbortController | undefined;
  const requireConsent = async (): Promise<void> => {
    const { geminiCli } = await readSettings();
    if (geminiCli?.enabled !== true || geminiCli.riskAccepted !== true) throw new Error(desktopMessages('invalidCliSettings'));
  };
  return {
    async status(): Promise<GeminiCliStatus & { installed: boolean }> {
      const [status, installed] = await Promise.all([geminiCliStatus({ appHome, userHome: homedir() }), onPath('gemini')]);
      return { ...status, installed };
    },
    async login(): Promise<void> {
      running?.abort();
      const own = new AbortController();
      running = own;
      try {
        // 등록한 뒤에 동의를 확인한다. 이후 동의를 끄면 cancel 이 이 컨트롤러를 멈추고, 그 전에 껐다면 여기서 거절된다.
        await requireConsent();
        await loginGemini({ spawn: spawnCli, appHome, signal: own.signal });
      } finally { if (running === own) running = undefined; }
    },
    /** immediate 면 유예 없이 CLI 를 바로 SIGKILL 한다(앱 종료 경로). */
    cancel(options: { immediate?: boolean } = {}): void { running?.abort(options.immediate ? IMMEDIATE_STOP : undefined); },
    async logout(): Promise<void> {
      // 동의를 끈 뒤에도 앱 자격은 지울 수 있어야 한다.
      running?.abort();
      await logoutGemini(appHome);
    },
  };
}

export function createDesktopServices(home: string, pick: PickFile, workerUrl?: URL) {
  const geminiLogin = createGeminiLogin(home, readSettingsOf(join(home, 'settings.json')));
  let selected: string | null = null;
  const settings = join(home, 'settings.json');
  async function readSettings() {
    try { return JSON.parse(await readFile(settings, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
  }
  function references(scope: string, net: string[] = []) {
    if (scope !== 'studio') throw new Error(desktopMessages('unknownReferenceScope'));
    const perms: PluginPermissions = { fs: { read: ['refs:**'], write: ['refs:**'] }, accounts: [], cost: 'subscription', net, adult: false };
    return { store: openReferenceStore(home, scope, perms, { workerUrl }), perms };
  }
  return {
    /** 작업 상태·내보내기. 편집기가 따로 주지 않으면 이 home 의 파일을 쓴다. */
    studio: { layout: createStudioLayout(home), exporter: (bundle: (id: string) => Promise<Uint8Array>) => createStudioExport(home, bundle) },
    async pickReference() { selected = await pick('reference'); return selected; },
    refs: {
      async import(path: string, scope: string) {
        const url = path.startsWith('https://') ? new URL(path) : undefined;
        if (!url && selected !== path) throw new Error(desktopMessages('chooseAReferenceInTheFilePicker'));
        if (!url) selected = null;
        const { store, perms } = references(scope, url ? [url.hostname] : []);
        return store.import(url ? { url: url.href } : { path }, scope, perms);
      },
      list: (scope: string) => references(scope).store.list(scope),
    },
    geminiCli: {
      async getEnabled() { const { geminiCli } = await readSettings(); return geminiCli?.enabled === true && geminiCli.riskAccepted === true; },
      async setEnabled(on: boolean) {
        if (typeof on !== 'boolean') throw new Error(desktopMessages('invalidCliSettings'));
        await createRefreshLock(home).withLock('settings', async () => {
          const contents = await readSettings();
          const temp = settings + '.' + randomUUID();
          await writeFile(temp, JSON.stringify({ ...contents, geminiCli: { enabled: on, riskAccepted: on } }), { mode: 0o600, flag: 'wx' });
          await rename(temp, settings);
          // 동의를 끄면 진행 중인 로그인도 멈춘다.
          if (!on) geminiLogin.cancel();
        });
      },
    },
    geminiLogin,
    claudeModel: {
      async get(): Promise<ClaudeModel> { return claudeModelOf(await readSettings()); },
      async set(model: ClaudeModel) {
        if (!isClaudeModel(model)) throw new Error(desktopMessages('invalidCliSettings'));
        await createRefreshLock(home).withLock('settings', async () => {
          const contents = await readSettings();
          const temp = settings + '.' + randomUUID();
          await writeFile(temp, JSON.stringify({ ...contents, claudeModel: model }), { mode: 0o600, flag: 'wx' });
          await rename(temp, settings);
        });
      },
    },
  };
}

interface Ipc {
  handle(channel: string, listener: (event: unknown, cmd: Command) => unknown): void;
  removeHandler(channel: string): void;
}
/**
 * Studio 글쓰기 도우미의 인증 오류(키 만료·로그인 풀림)는 IPC 를 지나면 종류가 사라지므로 문구 끝에 ' [auth]' 를 붙인다.
 * 창은 errorCode 로 읽어 연결 관리 단추를 보이고, errorText 가 이 꼬리를 떼어 보여 준다.
 */
export function tagAuthError(error: unknown): never {
  const auth = typeof error === 'object' && error !== null && 'kind' in error && error.kind === 'auth';
  if (auth && error instanceof Error && !error.message.endsWith(' [auth]')) throw new Error(error.message + ' [auth]');
  throw error;
}

export function registerPluginIpc(ipc: Ipc, api: PluginApi, services: ReturnType<typeof createDesktopServices>,
  trusted: (event: unknown) => boolean, send: (event: PluginIpcEvent) => void, images?: HostedImages) {
  const off = api.onEvent(event => send({ type: 'run', event }));
  const offConsent = api.management?.onConsent?.(() => send({ type: 'first-use' }));
  const offStep = api.editor?.onChatStep?.(event => send({ type: 'studio-chat-step', event }));
  async function dispatch(event: unknown, cmd: Command) {
    if (!trusted(event)) throw new Error(desktopMessages('windowIsNotAuthorized'));
    switch (cmd.type) {
      case 'project-disabled': case 'project-tool-enabled':
        if (!api.projectTools) throw new Error(desktopMessages('couldNotOpenProjectToolSettings'));
        return cmd.type === 'project-disabled' ? api.projectTools.disabled(cmd.projectId, cmd.legacyDisabled)
          : api.projectTools.setEnabled(cmd.projectId, cmd.command, cmd.enabled);
      case 'draft-preview-url':
        if (!api.draftPreviewUrl) throw new Error(desktopMessages('draftPreviewIsUnavailable'));
        return api.draftPreviewUrl();
      case 'studio-story-preview':
        if (!api.startStoryPreview) throw new Error(desktopMessages('connectChatPreview'));
        return api.startStoryPreview(...cmd.args);
      case 'save-billing-account':
        if (!api.saveBillingAccount) throw new Error(desktopMessages('couldNotSaveExternalAccountDisplayInformation'));
        return api.saveBillingAccount(cmd.id, cmd.input);
      case 'draft-access':
        return api.editor?.access ? api.editor.access(cmd.id) : { editable: true };
      case 'draft-create': case 'draft-save': case 'draft-assets': case 'draft-bundle':
        if (!api.editor) throw new Error(desktopMessages('connectTheStudioEditor'));
        if (cmd.type === 'draft-create') return api.editor.create(cmd.input);
        if (cmd.type === 'draft-save') return api.editor.save(cmd.id, cmd.edit);
        if (cmd.type === 'draft-assets') return api.editor.assets(cmd.id);
        return api.editor.bundle(cmd.id);
      case 'draft-fill':
        if (!api.editor?.fill) throw new Error(desktopMessages('connectTheStudioEditor'));
        return api.editor.fill(cmd.id, cmd.input);
      case 'draft-import-image':
        if (!api.editor?.importImage) throw new Error(desktopMessages('packImageSavingIsUnavailable'));
        return api.editor.importImage(cmd.id, cmd.dataUrl);
      case 'share-state': case 'share-invite': case 'share-role': case 'share-revoke': case 'share-incoming': case 'share-enabled': case 'share-accept': case 'share-open': case 'share-pull': {
        const share = api.share;
        if (!share) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
        if (cmd.type === 'share-state') return share.state(cmd.id);
        if (cmd.type === 'share-invite') return share.invite(cmd.id, cmd.email, cmd.role);
        if (cmd.type === 'share-role') return share.setRole(cmd.id, cmd.kind, cmd.member, cmd.role);
        if (cmd.type === 'share-revoke') return share.revoke(cmd.id, cmd.kind, cmd.member);
        if (cmd.type === 'share-incoming') return share.incoming();
        if (cmd.type === 'share-enabled') return share.enabled();
        if (cmd.type === 'share-accept') return share.accept(cmd.token);
        if (cmd.type === 'share-pull') return share.pull(cmd.id);
        return share.open(cmd.workId);
      }
      case 'link-enabled': case 'link-state': case 'link-publish': case 'link-rotate': case 'link-revoke': case 'link-open': {
        const link = api.link;
        if (!link) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
        if (cmd.type === 'link-enabled') return link.enabled();
        if (cmd.type === 'link-state') return link.state(cmd.id);
        if (cmd.type === 'link-publish') return link.publish(cmd.id);
        if (cmd.type === 'link-rotate') return link.rotate(cmd.id);
        if (cmd.type === 'link-revoke') return link.revoke(cmd.id);
        return link.open(cmd.input);
      }
      case 'workspace': {
        const workspace = api.workspace;
        if (!workspace) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
        if (!isStudioWorkspaceMethod(cmd.method) || !Array.isArray(cmd.args)) throw new Error(desktopMessages('unknownPluginRequest'));
        return Reflect.apply(workspace[cmd.method], workspace, cmd.args);
      }
      case 'studio-create':
        if (!api.editor) throw new Error(desktopMessages('connectTheStudioEditor'));
        return studioCreate(api.editor, cmd.input);
      case 'studio-layout-get':
        if (!studioArgsOk('studioLayoutGet', [cmd.id])) throw new Error(desktopMessages('unknownPluginRequest'));
        return api.editor?.layout ? api.editor.layout(cmd.id) : services.studio.layout.get(cmd.id);
      case 'studio-layout-set':
        if (!studioArgsOk('studioLayoutSet', [cmd.id, cmd.layout])) throw new Error(desktopMessages('unknownPluginRequest'));
        return api.editor?.saveLayout ? api.editor.saveLayout(cmd.id, cmd.layout) : services.studio.layout.set(cmd.id, cmd.layout);
      case 'studio-snapshots':
        if (!api.editor?.snapshots) throw new Error(desktopMessages('connectTheStudioEditor'));
        return api.editor.snapshots(cmd.id);
      case 'studio-snapshot-restore':
        if (!api.editor?.restoreSnapshot) throw new Error(desktopMessages('connectTheStudioEditor'));
        if (!studioArgsOk('studioSnapshotRestore', [cmd.id, cmd.snapshotId])) throw new Error(desktopMessages('unknownPluginRequest'));
        return api.editor.restoreSnapshot(cmd.id, cmd.snapshotId);
      case 'studio-play':
        if (!api.editor?.play) throw new Error(desktopMessages('connectChatPreview'));
        if (!studioArgsOk('studioPreviewRun', [cmd.input])) throw new Error(desktopMessages('unknownPluginRequest'));
        return api.editor.play(cmd.input);
      case 'studio-play-cancel': return api.editor?.cancelPlay?.(cmd.runId);
      case 'studio-chat':
        if (!api.editor?.chat) throw new Error(desktopMessages('connectTheStudioWritingAssistant'));
        if (!studioArgsOk('studioChat', [cmd.input])) throw new Error(desktopMessages('unknownPluginRequest'));
        return api.editor.chat(cmd.input).catch(tagAuthError);
      case 'studio-chat-cancel': return api.editor?.cancelChat?.(cmd.runId);
      case 'studio-draw':
        if (!api.editor?.draw) throw new Error(desktopMessages('couldNotPrepareImageGeneration'));
        return api.editor.draw(cmd.input);
      case 'studio-draw-cancel': return api.editor?.cancelDraw?.(cmd.runId);
      case 'studio-export': {
        if (api.editor?.exportFile) return api.editor.exportFile(cmd.id, cmd.format, cmd.world);
        if (!api.editor) throw new Error(desktopMessages('connectTheStudioEditor'));
        const editor = api.editor;
        return services.studio.exporter(id => editor.bundle(id)).exportFile(cmd.id, cmd.format, cmd.world);
      }
      case 'studio-world-draft': {
        if (api.editor?.worldDraft) return api.editor.worldDraft(cmd.id);
        if (!api.editor) throw new Error(desktopMessages('connectTheStudioEditor'));
        const editor = api.editor;
        return services.studio.exporter(id => editor.bundle(id)).worldDraft(cmd.id);
      }
      case 'studio-world-draft-save': {
        if (api.editor?.saveWorldDraft) return api.editor.saveWorldDraft(cmd.id, cmd.world);
        if (!api.editor) throw new Error(desktopMessages('connectTheStudioEditor'));
        const editor = api.editor;
        return services.studio.exporter(id => editor.bundle(id)).saveWorldDraft(cmd.id, cmd.world);
      }
      case 'studio-examples': return api.editor?.examples ? api.editor.examples() : [];
      case 'check-writing': return api.author.checkWriting?.(cmd.work) ?? null;
      case 'manifest-check':
        // 화면의 작품 파일 검사. 내장(bundled) 규칙은 화면에 열지 않는다.
        if (cmd.origin !== 'market' && cmd.origin !== 'file') throw new Error(desktopMessages('unknownPluginRequest'));
        return parseManifest(cmd.raw, { origin: cmd.origin });
      case 'draft-revise':
        if(!api.editor?.revise) throw new Error(desktopMessages('connectTheStudioWritingAssistant'));
        return api.editor.revise(cmd.id,cmd.characterId,cmd.provider,cmd.messages);
      case 'management':
        if (!api.management) throw new Error(desktopMessages('checkTheDesktopManagementConnection'));
        return managementAction(api.management, cmd.request);
      case 'mcp-connector-preview': case 'mcp-connector-connect': {
        if (!api.connections) throw new Error(desktopMessages('connectTheDeviceHelper'));
        if (typeof cmd.id !== 'string') throw new Error(desktopMessages('unknownPluginRequest'));
        if (cmd.type === 'mcp-connector-preview') return api.connections.previewConnector(cmd.id);
        // 응답은 화면에 필요한 필드만 골라 보낸다(토큰이 섞일 여지를 두지 않는다).
        const { id, connected, needsSetup, pluginId } = await api.connections.connectConnector(cmd.id);
        return { id, connected, ...(needsSetup && { needsSetup }), ...(pluginId && { pluginId }) };
      }
      case 'mcp-providers': case 'mcp-login': case 'mcp-probe': case 'mcp-connectors': case 'mcp-disconnect':
        if (!api.connections) throw new Error(desktopMessages('connectTheDeviceHelper'));
        if (cmd.type === 'mcp-providers') return api.connections.providers();
        if (cmd.type === 'mcp-connectors') return api.connections.connectors();
        if (cmd.type === 'mcp-disconnect') {
          if (typeof cmd.id !== 'string') throw new Error(desktopMessages('unknownPluginRequest'));
          return api.connections.disconnect(cmd.id);
        }
        if (cmd.type === 'mcp-login') return api.connections.login(cmd.url);
        return api.connections.probe(cmd.url, cmd.apiKey, cmd.anonymous);
      case 'run-history':
        if (!api.runHistory) throw new Error(desktopMessages('couldNotLoadRunHistory'));
        return api.runHistory();
      case 'author-summary':
        if (!api.authorSummary) throw new Error(desktopMessages('setUpTheAuthorPayoutConnection'));
        return api.authorSummary(cmd.period);
      case 'author-connect': case 'author-connect-onboard': case 'author-payouts':
        if (!api.authorConnect || !api.authorConnectOnboard || !api.authorPayouts) throw new Error(desktopMessages('setUpTheAuthorPayoutConnection'));
        if (cmd.type === 'author-connect') return api.authorConnect();
        if (cmd.type === 'author-payouts') return api.authorPayouts();
        if (typeof cmd.residenceCountry !== 'string' || !/^[A-Z]{2}$/.test(cmd.residenceCountry)) throw new Error('invalid_residence_country');
        return api.authorConnectOnboard(cmd.residenceCountry);
      case 'work-review':
        if (!api.reviewWork) throw new Error(desktopMessages('setUpTheReviewConnection'));
        return api.reviewWork(cmd.pluginId, cmd.stars);
      case 'audio-list': case 'audio-bytes': case 'audio-upload': case 'audio-update': {
        if (!api.audio) throw new Error(desktopMessages('couldNotOpenPackAudio'));
        if (cmd.type === 'audio-list') return api.audio.list(cmd.packId);
        if (cmd.type === 'audio-bytes') {
          if (!api.audio.readBytes) throw new Error(desktopMessages('couldNotReadTheAudioWaveformOnThisDevice'));
          return api.audio.readBytes(cmd.packId, cmd.trackId);
        }
        if (cmd.type === 'audio-upload') return api.audio.upload(cmd.packId, cmd.kind);
        return api.audio.update(cmd.packId, cmd.id, cmd.placement);
      }
      case 'audio-save-generated':
        if (!api.audio?.saveGenerated) throw new Error(desktopMessages('couldNotSaveGeneratedAudio'));
        return api.audio.saveGenerated(cmd.packId,cmd.title,cmd.audio,cmd.placement);
      case 'pack-preview':
        if (!api.preview) throw new Error(desktopMessages('chatPreviewChecksAreUnavailable'));
        return api.preview.run(cmd.input);
      case 'cancel-pack-preview': return api.preview?.cancel(cmd.runId);
      case 'pack-market':
        if (!api.packMarket) throw new Error(desktopMessages('connectThePackStore'));
        return api.packMarket(cmd.adult);
      case 'pack-listing':
        if (!api.packListing) throw new Error(desktopMessages('connectThePackStore'));
        return api.packListing(cmd.id, cmd.by);
      case 'start-pack-chat':
        if (!api.startPackChat) throw new Error(desktopMessages('connectThePackStore'));
        return api.startPackChat(cmd.pluginId, cmd.mode, cmd.provider, cmd.characterId, cmd.maxKrw, cmd.greeting);
      case 'media-quote':
        if (!api.mediaQuote) throw new Error(desktopMessages('setUpMediaHosting'));
        return api.mediaQuote(cmd.input);
      case 'media-generate':
        if (!api.mediaGenerate) throw new Error(desktopMessages('setUpMediaHosting'));
        return api.mediaGenerate(cmd.input);
      case 'chat-tools':
        if (!api.chatTools) throw new Error(desktopMessages('couldNotLoadChatPlugins'));
        return api.chatTools(cmd.conversationId);
      case 'wallet':
        if (!api.wallet) throw new Error(desktopMessages('setUpTheWalletConnection'));
        return api.wallet();
      case 'save-cover':
        if (!api.saveCover) throw new Error(desktopMessages('coverSavingIsUnavailable'));
        return api.saveCover(cmd.receiptId);
      case 'checkout':
        if (!api.checkout) throw new Error(desktopMessages('setUpLocalTestPayments'));
        return api.checkout(cmd.order, cmd.key);
      case 'image-status': if (images) return images.status(); break;
      case 'image-preference': if (images) return images.preference(cmd.adultEnabled); break;
      case 'image-generate': if (images) return images.generate(cmd.input); break;
      case 'identity-start': if (images?.verifyAdult) return images.verifyAdult(); break;
      case 'market': return api.market(cmd.query);
      case 'detail': return api.detail(cmd.id);
      case 'link-install':
        if (!api.linkInstall) throw new Error(desktopMessages('connectAMarketAccount'));
        return api.linkInstall(cmd.id, cmd.accountKey);
      case 'review':
        if (!api.review) throw new Error(desktopMessages('couldNotSubmitReview'));
        return api.review(cmd.id, cmd.rating, cmd.body);
      case 'inspect': return api.inspect(cmd.src);
      case 'install': return cmd.scope ? api.install(cmd.src, cmd.consent, cmd.target, cmd.scope) : api.install(cmd.src, cmd.consent, cmd.target);
      case 'list': return api.list();
      case 'set-enabled':
        if (typeof cmd.on !== 'boolean') throw new Error(desktopMessages('invalidActivationValue'));
        return api.setEnabled(cmd.id, cmd.on);
      case 'remove': return api.remove(cmd.id);
      case 'revoke': return api.revoke(cmd.id, cmd.perms);
      case 'plan': return api.plan(cmd.input);
      case 'run': return api.run(cmd.plan, cmd.approved);
      case 'cancel': return api.cancel(cmd.runId);
      case 'approval': return api.answerApproval(cmd.response);
      case 'pick-reference': return services.pickReference();
      case 'gemini-get': return services.geminiCli.getEnabled();
      case 'gemini-set': return services.geminiCli.setEnabled(cmd.on);
      case 'gemini-status': return services.geminiLogin.status();
      case 'gemini-login': return services.geminiLogin.login();
      case 'gemini-login-cancel': return services.geminiLogin.cancel();
      case 'gemini-logout': return services.geminiLogin.logout();
      case 'claude-model-get': return services.claudeModel.get();
      case 'claude-model-set': return services.claudeModel.set(cmd.model);
      case 'auth-status':
        if (!api.hostedAuth) return { signedIn: false, noMarket: true };
        return api.hostedAuth.status();
      case 'auth-start': {
        if (!api.hostedAuth) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
        if (typeof cmd.email !== 'string' || cmd.email.length > 254) throw new Error('invalid_email');
        if (typeof cmd.locale !== 'string' || !/^(ko|en|ja)$/.test(cmd.locale)) throw new Error('invalid_locale');
        return api.hostedAuth.start(cmd.email, cmd.locale);
      }
      case 'auth-verify': {
        if (!api.hostedAuth) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
        if (typeof cmd.email !== 'string' || cmd.email.length > 254) throw new Error('invalid_email');
        if (typeof cmd.code !== 'string' || !/^\d{6}$/.test(cmd.code)) throw new Error('invalid_code');
        if (cmd.consent !== undefined && !isCurrentSignupConsent(cmd.consent)) throw new Error('invalid_consent');
        return api.hostedAuth.verify(cmd.email, cmd.code, cmd.consent);
      }
      case 'auth-logout':
        if (!api.hostedAuth) throw new Error(desktopMessages('setUpTheLocalMarketServerConnection'));
        return api.hostedAuth.logout();
      case 'auth-google-available':
        return api.hostedAuth?.googleAvailable ? api.hostedAuth.googleAvailable() : false;
      case 'auth-google': {
        if (!api.hostedAuth?.google) throw new Error('google_unavailable');
        if (cmd.consent !== undefined && !isCurrentSignupConsent(cmd.consent)) throw new Error('invalid_consent');
        return api.hostedAuth.google(cmd.consent);
      }
      case 'auth-google-cancel':
        return api.hostedAuth?.googleCancel ? api.hostedAuth.googleCancel() : undefined;
      case 'refs-import': case 'refs-list': case 'author-register': case 'author-excerpt-id': case 'author-ledger':
      case 'author-selling-count': case 'author-step-up': return dispatchPluginAction(api, cmd);
      default: throw new Error(desktopMessages('unknownPluginRequest'));
    }
    throw new Error(desktopMessages('setUpTheHostedImageConnection'));
  }
  ipc.handle(PLUGINS, (event, cmd) => dispatch(event, cmd).catch((error: unknown) => {
    const message = validationErrorText(error);
    if (message !== undefined) throw new Error(message);
    throw error;
  }));
  return () => { off(); offConsent?.(); offStep?.(); ipc.removeHandler(PLUGINS); };
}
