import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { constants } from 'node:fs';
import type { HostedImages } from '@opencharacter/ui/studio-app';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import {
  buildOcplugin, canonicalJson, claudeModelOf, comparePluginVersions, coverTool, createMcpClient, getLocale, parseManifest, parseSkillMd, PATH_SEGMENT_ID, pluginEdition, t,
  type BillingAccount, type ChatPluginMenu, type ConnectionId, type InstalledPlugin, type Listing, type Locale, type Market, type MediaInput, type PackListing, type Plan,
  type PluginApi, type PluginManifest, type SignupConsent, type StudioHostApi, type ToolHandler,
} from '@opencharacter/core/studio';
import {
  createBuiltin, DEFAULT_MODELS, loadBuiltins, localizeBuiltin, openReferenceStore, PluginStore, referenceTools, saveWebnovelDraft,
  type Builtin, type BuiltinBundle, type BuiltinPorts, type ConnectionRegistry,
} from '@opencharacter/node/studio';
import { desktopMarket, MARKET_ORIGIN, offlineMarket, type MarketPorts } from './plugin-market.ts';
import { createTokenStore } from './auth-store.ts';
import { googleClientId, googleSignIn } from './google-signin.ts';
import { createManagement } from './plugin-management.ts';
import { hostedMediaRuns } from './hosted-media.ts';
import { projectTools } from './project-tools.ts';
import { packPassages, publicationNotes, saveWritingProposal } from './humanize.ts';
import { packAudio } from './pack-audio.ts';
import { withGallerySave } from './studio-images.ts';
import { draftPreviewUrl } from './draft-preview-url.ts';
import { desktopRuns, type Prepared } from './plugin-runs.ts';
import { readRunHistory } from './run-history.ts';
import { createDesktopServices, type PickFile } from './plugins-ipc.ts';
import { fixtureImageExec } from './studio-test-mode.ts';

/**
 * 본 앱이 끼우는 확장(비공개 구현은 본 앱 메인이 준다). Studio 단독 빌드는 끼우지 않는다: 대화가 없으므로 대화 안 플러그인 메뉴·
 * 대화 이미지·대화 미디어를 막고, 결제 계정·크레딧 몫 계산·유료 마켓 기능이 없다(무료만).
 */
export interface PluginHostExtensions {
  /** 마켓 확장(지갑 기록·구매 권한·크레딧 표지·로컬 작품 게시 묶기). */
  market?: MarketPorts;
  /** 서재의 대화 목록. 대화 이미지·대화 미디어가 대화의 작품을 찾는 데 쓴다. */
  conversations?(): Promise<ReadonlyArray<{ id: string; packId: string; provider: ConnectionId }>>;
  /** 대화 안 플러그인 메뉴(대화의 작품·연결로 쓸 수 있는 플러그인과 예상 비용). */
  chatTools?(deps: {
    installed(): Promise<InstalledPlugin[]>;
    readManifest(entry: InstalledPlugin): Promise<PluginManifest>;
    estimateKrw(): number | undefined;
    quotes(id: string): Promise<ChatPluginMenu['mobileQuotes']>;
  }): (conversationId: string) => Promise<ChatPluginMenu>;
  /** 외부 도구 결제 계정(플러그인마다 결제 수단·잔액 메모). */
  billing?: {
    account(home: string, pluginId: string): Promise<BillingAccount | null>;
    save(home: string, pluginId: string, input: Omit<BillingAccount, 'asOf'>): Promise<BillingAccount>;
  };
  /** 계획 비용을 현금 몫과 크레딧 몫으로 나눈다. 없으면 전체를 현금 상한으로 본다. */
  planCosts?(plans: readonly Plan[]): { krw: number; credits?: number };
}

interface Options {
  authorizeImageProject?(id: string): Promise<void>;
  resolveChatListing?(localPackId: string): Promise<Pick<PackListing, 'pluginId' | 'rating' | 'owned'> | null>;
  confirmImageWrite?(pluginName: string, projectId: string, relative: string): Promise<boolean>;
  openUrl?: (url: string) => Promise<void>;
  /** stdio 플러그인 설치 직전, 실행될 명령 전체를 메인 프로세스 네이티브 창으로 확인받는다. */
  confirmStdio?: Parameters<typeof desktopMarket>[10];
  pickCoverDestination?(): Promise<string | null>;
  revealSavedCover?(path: string): void;
  previewImage?(path: string): Promise<string | undefined>;
  engine: Pick<StudioHostApi, 'getPack' | 'connections'>;
  extensions?: PluginHostExtensions;
  home: string;
  builtinDir: string;
  workerUrl: URL;
  pick: PickFile;
  connections: ConnectionRegistry['connections'];
  connector: ConnectionRegistry['pluginConnector'];
  isolated: boolean;
  isPackaged?: boolean;
}
async function installedFile(dir: string, name: string) {
  const root = await realpath(dir);
  const path = join(root, name);
  // 꾸러미 안 이름은 늘 '/' 로 적는다. Windows 의 relative 는 역슬래시로 돌려주므로 비교 전에 맞춘다(이름에 역슬래시가 있으면 어긋나 그대로 막힌다).
  if (await realpath(path) !== path || relative(root, path).split(sep).join('/') !== name) throw new Error(desktopMessages('invalidPackageFilePath'));
  return readFile(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
}
async function installedManifest(entry: InstalledPlugin) {
  const doc = JSON.parse((await installedFile(entry.dir, 'plugin.json')).toString());
  const parsed = parseManifest(doc, { origin: entry.trust === 'builtin' ? 'bundled' : 'file' });
  if (!parsed.ok || parsed.manifest.id !== entry.id || parsed.manifest.version !== entry.version) throw new Error(desktopMessages('invalidInstalledWorkDetails'));
  return parsed.manifest;
}
function listing({ manifest: m, kind, skill }: Builtin): Listing {
  return { pluginId: m.id, version: m.version, title: m.name, command: m.command, description: skill.description,
    runsOn: m.runs_on, cost: m.permissions.cost, author: m.author, license: m.license, price: m.price,
    adult: m.permissions.adult, trust: 'builtin', kind, badges: m.availability === 'placeholder' ? ['placeholder'] : [] };
}
export async function createPluginHost(options: Options) {
  const { home, builtinDir, pick, isolated } = options;
  const services = createDesktopServices(home, pick, options.workerUrl);
  const store = new PluginStore(home);
  const projectSettings = projectTools(home);
  const marketEnv = isolated ? { OC_SERVER_URL: process.env.OPENCHARACTER_E2E_MARKET_URL,
    OC_SERVER_BEARER: process.env.OPENCHARACTER_E2E_MARKET_BEARER } : process.env;
  const developerMode = await readFile(join(home, 'settings.json'), { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW })
    .then(text => JSON.parse(text)?.developerMode === true).catch(() => false);
  // 운영 마켓 서버가 설정된 경우 토큰 저장소와 로그아웃 콜백을 생성한다.
  const tokenStore = MARKET_ORIGIN
    ? createTokenStore(home, (await import('electron')).safeStorage)
    : undefined;
  const signedOutListeners: Array<() => void> = [];
  /** 진행 중인 Google 로그인(한 번에 하나). 취소하면 루프백 대기를 멈춘다. */
  let googleAbort: AbortController | undefined;
  const marketLockedListeners: Array<(lock: { requested: Market; applied: Market; until: string }) => void> = [];
  const onSignedOut = MARKET_ORIGIN ? () => { for (const fn of signedOutListeners) fn(); } : undefined;
  const extensions = options.extensions ?? {};
  const { catalog, manager, images, imageUsage, media, credits, packs, cover, mcp, community, coverCredit, shareRequest, hosted } =
    desktopMarket(store, pick, marketEnv, isolated, options.openUrl, options.pickCoverDestination, developerMode, options.isPackaged ?? true, tokenStore, onSignedOut, options.confirmStdio,
    lock => { for (const fn of marketLockedListeners) fn(lock); }, extensions.market);
  const management = createManagement(store, () => pick('folder'), imageUsage);
  const chatTools = extensions.chatTools?.({ installed: () => list(), readManifest: installedManifest, estimateKrw: () => {
    const cap = isolated ? 1000 : Number(process.env.OC_EXTERNAL_ESTIMATE_MILLIWON);
    return Number.isSafeInteger(cap) && cap > 0 ? cap / 1000 : undefined;
  }, quotes: async id => { try { return (await packs.packListing(id,'pack'))?.quotes; } catch { return undefined; } } });
  const bundles = await loadBuiltins(builtinDir);
  const builtin = (id: string) => bundles.find(b => b.manifest.id === id);
  const aliases = new Map(bundles.map(b => ['/' + b.skill.name, b.manifest]));
  const canonical = (command: string) => aliases.get(command)?.command ?? command;
  function localizedDisabled(stored: string[]) {
    if (getLocale() === 'ko') return stored;
    return [...new Set([...stored, ...[...aliases].filter(([, m]) => stored.includes(m.command)).map(([alias]) => alias)])];
  }
  const sunoTool = process.env.OC_SUNO_TOOL ?? 'generate';
  const elevenTool = process.env.OC_ELEVEN_TOOL ?? 'text_to_speech';
  function builtinGrant(b: Builtin) {
    const server = b.manifest.contains.mcp[0];
    if (server?.transport === 'http' && (b.manifest.id === 'bgm' || b.manifest.id === 'voice')) {
      return mcp.builtinGrant(server, b.manifest.id === 'bgm' ? sunoTool : elevenTool);
    }
  }
  const current = (id: string) => store.state().plugins.find(p => p.id === id);
  async function list(locale: Locale = getLocale()) {
    const entries = await Promise.all((await manager.list()).map(async p => {
      try { const manifest = await installedManifest(p);
        const bundle = p.trust === 'builtin' ? builtin(p.id) : undefined;
        const view = bundle ? localizeBuiltin(bundle, locale) : undefined;
        const edition = !bundle ? pluginEdition(manifest, locale) : undefined;
        return { ...p, name: view?.manifest.name ?? edition?.name ?? manifest.name, command: view?.manifest.command ?? manifest.command,
        description: view?.skill.description ?? edition?.description,
        runsOn: manifest.availability === 'placeholder' ? [] : manifest.runs_on,
        imageTools:manifest.tools.filter(t => /image|flux|imagen/i.test(t.name) && manifest.contains.mcp.some(m=>m.transport==='http')).map(t=>t.name) }; }
      catch { return { ...p, enabled: false }; }
    }));
    const active = new Set(entries.filter(p => p.enabled && p.trust === 'builtin').map(p => p.id));
    const builtinCommands = new Set([...aliases].filter(([, m]) => active.has(m.id)).map(([alias]) => alias));
    return entries.map(p => p.command && p.trust !== 'builtin' && builtinCommands.has(p.command)
      ? { ...p, command: p.command + '/' + p.id } : p);
  }
  const estimate = () => {
    const cap = isolated ? 1000 : Number(process.env.OC_EXTERNAL_ESTIMATE_MILLIWON);
    if (!Number.isSafeInteger(cap) || cap <= 0) throw new Error(desktopMessages('setTheEstimatedCostOfExternalTools'));
    return cap;
  };
  function marketHandlers(m: PluginManifest, plugin: InstalledPlugin) {
    const handlers = new Map<string, ToolHandler>();
    const server = m.contains.mcp[0];
    if (!server || m.contains.mcp.length !== 1) return handlers;
    for (const spec of m.tools) {
      const remote = server.transport === 'http' ? mcp.runtimeTool(plugin, server, spec.name) : undefined;
      handlers.set(spec.name, { spec: { description: spec.name, inputSchema: { type: 'object' }, ...remote?.definition, ...spec, pluginId: m.id },
        resources: () => server.transport === 'http' ? [{ kind: 'net', url: server.url }] : [],
        estimateMilliwon: spec.cost === 'subscription' ? () => 0 : estimate,
        async run(input, signal, targets) {
          const target = targets?.[0];
          if (server.transport === 'http' && (target?.kind !== 'net' || target.url !== server.url)) throw new Error(desktopMessages('noApprovedTarget'));
          const client = server.transport === 'stdio' ? createMcpClient(await manager.openStdio(m.id, server.id,
            pid => management.running(m.id, 'pid-' + pid, pid).close))
            : remote!.open();
          try {
            await client.initialize(signal);
            if (!(await client.listTools(signal)).some(t => t.name === spec.name)) throw new Error(desktopMessages('toolNotFound'));
            return await client.callTool(spec.name, input, signal);
          } finally { await client.close(); }
        } });
    }
    return handlers;
  }
  const runs = desktopRuns(home, async input => {
    const locale = getLocale();
    const command = input.text.trim().split(/\s+/u)[0] ?? '';
    const matches = (await list(locale)).filter(p => p.enabled && p.command && (p.command === command ||
      (p.trust === 'builtin' && canonical(command) === canonical(p.command))));
    if (matches.length !== 1) throw new Error(desktopMessages('selectOneInstalledPluginCommand'));
    const policyCommand = matches[0]!.trust === 'builtin' ? canonical(command) : command;
    if (input.packId !== undefined) {
      if (input.projectId !== undefined && input.packId !== input.projectId) throw new Error(desktopMessages('checkThePackAndProjectToRun'));
      input = { ...input, projectId: input.packId };
    }
    if (input.chat && (input.projectId || input.sceneId || input.imageTool || input.testManifest)) throw new Error(desktopMessages('requestNotAllowedInThisConversation'));
    if (input.projectId) {
      const disabled = await projectSettings.disabled(input.projectId);
      if (disabled.includes(policyCommand) || disabled.includes(command)) throw new Error(desktopMessages('toolIsDisabledForThisProject'));
      const pack = await options.engine.getPack(input.projectId);
      if (!pack || (pack.manifest.rating === '19' && input.connection !== 'grok')) throw new Error(desktopMessages('checkTheProjectAndExecutionConnection'));
      if (pack.manifest.rating === '19' && (input.imageTool || ['/장면이미지','/표지','/webtoon-cover','/bgm','/목소리'].includes(policyCommand))) throw new Error(desktopMessages('adultProjectsRequireGrok'));
      if (input.sceneId && !pack.story?.scenes?.some(s => s.id === input.sceneId)) throw new Error(desktopMessages('checkTheLinkedScene'));
    }
    const plugin = await manager.forRun(matches[0]!.id);
    function gallery(prepared: Prepared, projectId: string, codex: boolean) {
      return withGallerySave(prepared, home, projectId, input.connection, codex, async () => {
        if (!options.authorizeImageProject) throw new Error(desktopMessages('couldNotVerifyPermissionToEditThisWork'));
        await options.authorizeImageProject(projectId);
        const latest = await manager.forRun(plugin.id);
        if (latest.installedAt !== plugin.installedAt || canonicalJson(latest.granted) !== canonicalJson(plugin.granted) ||
            canonicalJson(latest.scope ?? null) !== canonicalJson(plugin.scope ?? null) ||
            canonicalJson(latest.remoteMcp ?? null) !== canonicalJson(plugin.remoteMcp ?? null)) {
          throw new Error(desktopMessages('imagePluginPermissionsChanged'));
        }
        return latest.granted;
      }, relative => options.confirmImageWrite?.(plugin.id, projectId, relative) ?? Promise.resolve(false));
    }
    const chat = input.chat;
    const requestedConnection = input.connection;
    const checkChat = chat && (async () => {
      if (!chatTools || !chat.conversationId || chat.pluginId !== plugin.id || input.refs.length || input.mentions.length) {
        throw new Error(desktopMessages('pluginRequestNotAllowedInThisConversation'));
      }
      const menu = await chatTools(chat.conversationId);
      if (!menu.connected || menu.connection !== requestedConnection ||
        !menu.tools.some(tool => tool.id === plugin.id &&
          (tool.command === command || plugin.trust === 'builtin' && canonical(tool.command) === policyCommand))) {
        throw new Error(desktopMessages('pluginOrConnectionUnavailableForThisWork'));
      }
    });
    await checkChat?.();
    const manifest = await installedManifest(plugin);
    if (input.testManifest) {
      const {files,signature,originConfirmed,...installed} = manifest;
      const {files: _files,signature: _signature,originConfirmed: _confirmed,...draft} = input.testManifest;
      if (canonicalJson(installed) !== canonicalJson(draft)) throw new Error(desktopMessages('installTheEditedVersionBeforeTestingLocally'));
    }
    const bundle = plugin.trust === 'builtin' ? builtin(plugin.id) : undefined;
    const b = bundle && localizeBuiltin(bundle, locale);
    const cover = b?.manifest.id === 'builtin_webtoon-cover';
    const creditCover = cover && coverTool(input.cover) === 'webtoon_cover_credit';
    const status = creditCover ? undefined : (await options.connections()).find(c => c.id === input.connection && c.connected);
    if ((!creditCover && !status) || manifest.availability === 'placeholder' || !manifest.runs_on.includes('desktop') ||
      (manifest.permissions.adult && input.connection !== 'grok')) throw new Error(desktopMessages('pluginOrConnectionUnavailable'));
    if (cover && !creditCover && input.connection !== 'chatgpt') throw new Error(desktopMessages('codexImagesRequireAChatgptConnection'));
    let model = status ? DEFAULT_MODELS[status.id] : '';
    if (status?.id === 'claude') model = claudeModelOf(JSON.parse(await readFile(join(home, 'settings.json'), 'utf8').catch(() => '{}')));
    let billing: 'subscription' | 'personal-api' = 'subscription';
    if (status?.id === 'openai-compatible') {
      const settings = JSON.parse(await readFile(join(home, 'settings.json'), 'utf8'));
      model = settings.openaiCompatible.model;
      billing = 'personal-api';
      if (status.detail?.startsWith('Gemini · ')) {
        input.connection = 'gemini';
        if (settings.geminiCli?.enabled === true) billing = 'subscription';
      }
    }
    const connector: ConnectionRegistry['pluginConnector'] = (id, selectedModel) => options.connector(id, selectedModel, billing);
    if (plugin.scope?.provider && plugin.scope.provider !== input.connection) throw new Error(desktopMessages('useTheExecutionModelSelectedDuringInstallation'));
    const humanize = plugin.trust === 'builtin' && manifest.id === 'humanize' && manifest.permissions.fs.read.includes('pack:**');
    if (humanize && !plugin.granted.fs.read.includes('pack:**')) throw new Error(desktopMessages('packReadPermissionRequired'));
    let passages = '';
    const packId = input.projectId;
    if (!chat && (packId || plugin.scope?.packId)) {
      const pack = packId && await options.engine.getPack(packId);
      if (!pack || (plugin.scope?.packId && plugin.scope.packId !== pack.manifest.id) ||
        (pack.manifest.rating === '19' && input.connection !== 'grok') ||
        input.mentions.some(id => /^(?:character|place):/.test(id) && id.split(':')[1]?.split('/')[0] !== pack.manifest.id)) {
        throw new Error(desktopMessages('pluginOrModelUnavailableForThisPack'));
      }
      if (humanize) passages = packPassages(pack);
    }
    if (!creditCover && manifest.permissions.accounts.length && !plugin.granted.accounts.includes(input.connection)) throw new Error(desktopMessages('noAccountPermission'));
    if (b) {
      const refs = openReferenceStore(home, 'studio', plugin.granted, { workerUrl: options.workerUrl });
      const read = referenceTools(refs, 'studio').read_reference;
      const remoteServer = b.manifest.contains.mcp[0];
      const rest = mcp.builtinVoiceRest(plugin);
      function openBuiltin(url: string, tool: string) {
        if (remoteServer?.transport !== 'http' || remoteServer.url !== url) throw new Error(desktopMessages('mcpUrlWasNotApprovedDuringInstallation'));
        return mcp.runtimeTool(plugin, remoteServer, tool).open();
      }
      let generatedCover: string | undefined;
      const ports: BuiltinPorts = {
        onCoverGenerated(path) { generatedCover = path; },
        model, pluginConnector: connector,
        refs: { scope: 'studio', read_reference(args) {
          if (!input.refs.includes(args.id)) throw new Error(desktopMessages('referenceWasNotSelected'));
          return read(args);
        } },
        image: isolated ? { exec: fixtureImageExec(home) } : {},
        coverRefs: { scope: 'studio', readImage(id) {
          if (!input.refs.includes(id)) throw new Error(desktopMessages('styleReferenceWasNotSelected'));
          return refs.readImage(id);
        } },
        coverCredit: creditCover && credits && coverCredit ? await coverCredit(home) : undefined,
        async saveWebnovel(content, signal, library) {
          if (library !== join(await realpath(home), 'packs')) throw new Error(desktopMessages('packLibraryPathChanged'));
          return saveWebnovelDraft(home, content, signal, async () => {
            const latest = await manager.forRun(plugin.id);
            if (latest.installedAt !== plugin.installedAt || !latest.granted.accounts.includes(input.connection)) {
              throw new Error(desktopMessages('webNovelWritePermissionChanged'));
            }
            return latest.granted;
          }, locale);
        },
        suno: { tool: sunoTool, open: url => openBuiltin(url, sunoTool), args: text => ({ prompt: text }) },
        ...(rest ? { rest } : { eleven: { tool: elevenTool, open: url => openBuiltin(url, elevenTool), args: text => ({ text }) } }),
        estimateMilliwon: estimate,
      };
      const runtime = createBuiltin({ ...b, manifest }, ports);
      const { handlers } = runtime;
      const tool = cover ? coverTool(input.cover) : [...handlers.keys()].find(name => name !== 'read_reference');
      if (tool && !handlers.has(tool)) throw new Error(desktopMessages('setTheConnectionAndPricingForTheSelectedImage'));
      if (b.manifest.id === 'builtin_webnovel') await mkdir(join(home, 'packs'), { recursive: true, mode: 0o700 });
      const mediaText = (plugin.id === 'bgm' || plugin.id === 'voice') && input.text.trimStart().slice(command.length).trim();
      const args = { text: mediaText || input.text, refs: input.refs, ...(cover && { cover: input.cover }) };
      const prepared: Prepared = { plugin, model: ports.coverCredit?.model ?? model, billing, handlers, checkChat, system: b.skill.body,
        proposals: tool ? [{ tool, input: args }] : [] };
      prepared.execute = async (gateway, plan, signal) => {
        const result = await runtime.run(gateway, { runId: plan.runId, plan, plugin, connection: input.connection },
          args, signal, passages);
        signal.throwIfAborted();
        if (humanize && !chat && !result.isError && plugin.granted.fs.write.includes('plugin:proposals/**')) {
          await manager.forRun(plugin.id);
          signal.throwIfAborted();
          if (!gateway.plugins?.().some(p => p.id === plugin.id && p.granted.fs.write.includes('plugin:proposals/**')))
            throw new Error(desktopMessages('suggestionSavePermissionChanged'));
          const path = saveWritingProposal(store.root, plan.runId, input.packId, result.content);
          return { ...result, content: result.content + '\n\n' + t('builtin.saved', { path }, locale) };
        }
        if (result.status !== 'ok' || !generatedCover || !options.previewImage) return result;
        const previewDataUrl = await options.previewImage(generatedCover).catch(() => undefined);
        return { ...result, previewDataUrl };
      };
      return input.projectId && ['scene-image', 'cover'].includes(plugin.id) ? gallery(prepared, input.projectId, true) : prepared;
    }
    const paths = pluginEdition(manifest, locale)?.skills ?? manifest.contains.skills;
    const skills = await Promise.all(paths.map(async path => {
      const doc = parseSkillMd((await installedFile(plugin.dir, path)).toString());
      if (!doc.ok) throw new Error(desktopMessages('couldNotReadSkill'));
      return doc.skill.body;
    }));
    const handlers = marketHandlers(manifest, plugin);
    if (input.imageTool) {
      const tool = input.imageTool, id = input.projectId;
      if (!id || !handlers.has(tool) || !/image|flux|imagen/i.test(tool)) throw new Error(desktopMessages('selectAPackAndInstalledImageModel'));
      const args = {prompt:input.text};
      return gallery({plugin,model,handlers,system:'', proposals:[{tool,input:args}], async execute(gateway,plan,signal) {
        const ctx = gateway.assignStep({runId:plan.runId,plan,plugin,connection:input.connection},tool);
        return gateway.call(ctx,{id:ctx.idempotencyKey,name:tool,input:args},signal);
      }}, id, false);
    }
    return { plugin, model, billing, connector: connector(input.connection, model), handlers, ...(checkChat && { checkChat }), system: skills.join('\n\n'),
      proposals: [...handlers.keys()].map(tool => ({ tool, input: { text: input.text } })) };
  }, current, credits, manager.forRun, management, extensions.planCosts);
  async function bundledZip(b: BuiltinBundle) {
    const paths = [...b.skillFiles];
    if (b.manifest.id === 'builtin_webnovel') paths.push('NOTICE', 'LICENSE');
    const files = await Promise.all(paths.map(async path =>
      ({ path, bytes: await installedFile(join(builtinDir, b.skill.name), path) })));
    return (await buildOcplugin({ manifest: b.manifest, files, origin: 'bundled' })).zip;
  }
  async function authorizeHostedProject(projectId: string, command: string) {
    const disabled = await projectSettings.disabled(projectId);
    const pack = await options.engine.getPack(projectId);
    if (!pack || pack.manifest.id !== projectId) throw new Error(desktopMessages('checkTheProject'));
    if (pack.manifest.rating === '19') throw new Error(desktopMessages('adultProjectsRequireGrok'));
    if (disabled.includes(command)) throw new Error(desktopMessages('toolIsDisabledForThisProject'));
  }
  async function authorizeMedia(input: MediaInput) {
    if (!['music', 'tts', 'sfx'].includes(input.kind)) throw new Error(desktopMessages('unsupportedMedia'));
    const id = input.kind === 'music' ? 'bgm' : 'voice';
    const plugin = await manager.forRun(id);
    const manifest = builtin(id)!.manifest;
    if (id === 'bgm' && plugin.trust === 'builtin' && plugin.version === '1.0.0') {
      throw new Error(desktopMessages('reinstallBackgroundMusic110AndCheckCredit'));
    }
    if (plugin.trust !== 'builtin' || plugin.granted.cost !== 'credit' ||
        !manifest.permissions.net.every(host => plugin.granted.net.includes(host))) throw new Error(desktopMessages('checkTheMediaPluginPermissions'));
    let projectId = input.projectId;
    if (input.conversationId !== undefined) {
      if (projectId !== undefined) throw new Error(desktopMessages('chooseEitherAConversationOrAProject'));
      const menu = chatTools && extensions.conversations ? await chatTools(input.conversationId) : undefined;
      if (!menu?.connected || !menu.tools.some(tool => tool.id === id)) throw new Error(desktopMessages('pluginNotAllowedInThisConversation'));
      projectId = (await extensions.conversations!()).find(c => c.id === input.conversationId)?.packId;
      if (!projectId) throw new Error(desktopMessages('checkTheConversationSProject'));
    }
    if (projectId !== undefined) await authorizeHostedProject(projectId, manifest.command);
    return plugin;
  }
  const api: PluginApi = {
    projectTools: {
      async disabled(id, legacy) {
        const stored = await projectSettings.disabled(id, legacy);
        return localizedDisabled(stored);
      },
      async setEnabled(id, command, enabled) {
        const manifest = aliases.get(command);
        const entry = manifest && current(manifest.id);
        const key = entry?.enabled && entry.trust === 'builtin' ? canonical(command) : command;
        return localizedDisabled(await projectSettings.setEnabled(id, key, enabled));
      },
    },
    draftPreviewUrl: async () => draftPreviewUrl(process.env.OC_PUBLIC_MARKET_URL),
    ...(extensions.billing && { saveBillingAccount: (id: string, input: Omit<BillingAccount, 'asOf'>) => extensions.billing!.save(home, id, input) }),
    management: management.api,
    connections: mcp.api,
    runHistory: () => readRunHistory(home),
    audio: packAudio(home, () => pick('audio'), async id => (await options.engine.getPack(id))?.story?.scenes?.map(scene => scene.id) ?? []),
    ...catalog, ...runs, list, ...(chatTools && { chatTools }), refs: services.refs,
    async plan(input) {
      const plan = await runs.plan(input);
      try {
        for (const id of new Set(plan.steps.filter(s => s.cost === 'external').map(s => s.pluginId))) {
          const account = await extensions.billing?.account(home, id);
          if (account) (plan.billing ??= {})[id] = account;
        }
        return plan;
      } catch(e) { await runs.cancel(plan.runId); throw e; }
    },
    author: { ...catalog.author, async checkWriting(work) {
      const eligible = () => {
        const p = current('humanize');
        return p?.enabled && p.trust === 'builtin' && p.scope?.publicationCheck &&
          p.granted.fs.read.includes('pack:**') && (!p.scope.packId || p.scope.packId === work.id) ? p : undefined;
      };
      const plugin = eligible();
      if (!plugin) return null;
      if (!PATH_SEGMENT_ID.test(work.id) || typeof work.text !== 'string' || work.text.length > 32_000)
        throw new Error(desktopMessages('checkTheWorkToInspect'));
      const authorized = await manager.forRun(plugin.id);
      await management.beforeRun(authorized, new AbortController().signal, { model: desktopMessages('localWritingCheck'), quantity: desktopMessages('oneTextCheck'), capKrw: 0 }, true);
      const pack = await options.engine.getPack(work.id);
      if (eligible()?.installedAt !== plugin.installedAt) return null;
      return publicationNotes(work.text + '\n' + (pack ? packPassages(pack) : ''), getLocale());
    } },
    async saveCover(receiptId) {
      const path = await catalog.saveCover!(receiptId);
      if (!path) return null;
      options.revealSavedCover?.(path);
      return basename(path);
    },
    ...hostedMediaRuns(home, media, authorizeMedia, current, management.beforeRun),
    async market(query) {
      const state = store.state();
      const used = new Set([...(state.builtinDownloads ?? []), ...state.plugins.filter(p => p.trust === 'builtin').map(p => p.id)]);
      let counts: Record<string, number> | undefined;
      let remote: Listing[] = [];
      try {
        await community?.flushInstalls();
        [counts, remote] = await Promise.all([community?.counts(), catalog.market(query)]);
      } catch (error) { if (!offlineMarket(error)) throw error; }
      const locale = getLocale();
      const local = bundles.map(b => ({ ...listing(localizeBuiltin(b, locale)), popularity: counts ? counts[b.manifest.id] ?? 0 : Number(used.has(b.manifest.id)) }))
        .filter(p => (!p.adult || query?.adult) && p.title.includes(query?.query ?? ''));
      return [...local, ...remote.filter(p => !builtin(p.pluginId))];
    },
    async detail(id) {
      const bundle = builtin(id);
      const b = bundle && localizeBuiltin(bundle, getLocale());
      const installed = current(id);
      const linkAccount = await community?.linkTarget(id);
      const canLinkInstall = !!linkAccount;
      const newer = (version: string) => !!installed && comparePluginVersions(version, installed.version) > 0;
      if (!b) {
        const detail = await catalog.detail(id);
        return { ...detail, updateAvailable: newer(detail.version), canLinkInstall, linkAccount };
      }
      const review = store.state().builtinReviews?.[id];
      let reviews = review ? [{ author: desktopMessages('thisDevice'), ...review }] : [];
      try { if (community) reviews = [...await community.reviews(id), ...reviews]; }
      catch (error) { if (!offlineMarket(error)) throw error; }
      return { ...listing(b), updateAvailable: newer(b.manifest.version), canLinkInstall, linkAccount, permissions: b.manifest.permissions, danger: [], demo: b.manifest.demo,
        history: [{ version: b.manifest.version, note: b.manifest.releaseNote }], reviews };
    },
    linkInstall: community && ((id, accountKey) => community.link(id, accountKey)),
    async review(id, rating, body) {
      if (!builtin(id)) return catalog.review!(id, rating, body);
      if (community) {
        try { return await catalog.review!(id, rating, body); }
        catch (error) { if (!offlineMarket(error)) throw error; }
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof body !== 'string' || !body.trim() || body.trim().length > 500) {
        throw new Error(desktopMessages('enterAStarRatingAndAReviewOfUp'));
      }
      return store.write(() => {
        const state = store.state(true);
        state.builtinReviews = { ...state.builtinReviews, [id]: { rating, body: body.trim() } };
        store.saveState(state);
      });
    },
    async inspect(src) {
      const b = 'market' in src ? builtin(src.market) : undefined;
      if (!b) return catalog.inspect(src);
      const preview = await manager.inspectBundled(await bundledZip(b), await builtinGrant(b));
      const view = localizeBuiltin(b, getLocale());
      return { ...preview, title: view.manifest.name, command: view.manifest.command, description: view.skill.description };
    },
    async install(src, consent, target, scope) {
      const b = 'market' in src ? builtin(src.market) : undefined;
      const entry = b ? await manager.installBundled(await bundledZip(b), consent, target, scope, await builtinGrant(b)) : await catalog.install(src, consent, target, scope);
      if ('market' in src) await community?.flushInstalls();
      return entry;
    },
    remove: manager.remove, revoke: manager.revoke, setEnabled: manager.setEnabled,
    ...(MARKET_ORIGIN && tokenStore ? {
      hostedAuth: {
        async status() {
          const tokens = await tokenStore.read();
          if (!tokens) return { signedIn: false as const };
          return { signedIn: true as const, email: tokens.email, accountId: tokens.accountId };
        },
        async start(email: string, locale: string) {
          const res = await fetch(new URL('/v1/auth/start', MARKET_ORIGIN), {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, locale }),
            redirect: 'error', signal: AbortSignal.timeout(15_000),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => null);
            throw new Error(body?.error?.code ?? 'auth_start_failed');
          }
        },
        async verify(email: string, code: string, consent?: SignupConsent) {
          const res = await fetch(new URL('/v1/auth/verify', MARKET_ORIGIN), {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, code, ...(consent ? { consent } : {}) }),
            redirect: 'error', signal: AbortSignal.timeout(15_000),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => null);
            throw new Error(body?.error?.code ?? 'verify_failed');
          }
          const data: unknown = await res.json();
          if (typeof data !== 'object' || data === null
            || typeof (data as Record<string, unknown>).accessToken !== 'string'
            || typeof (data as Record<string, unknown>).refreshToken !== 'string'
            || typeof (data as Record<string, unknown>).accountId !== 'string') {
            throw new Error('verify_invalid_response');
          }
          const { accessToken, refreshToken, accountId } = data as { accessToken: string; refreshToken: string; accountId: string };
          await tokenStore.write({ accessToken, refreshToken, accountId, email });
        },
        async logout() {
          const tokens = await tokenStore.read();
          if (tokens) {
            await fetch(new URL('/v1/auth/logout', MARKET_ORIGIN), {
              method: 'POST', headers: { Authorization: 'Bearer ' + tokens.accessToken },
              redirect: 'error', signal: AbortSignal.timeout(15_000),
            }).catch(() => undefined);
          }
          await tokenStore.delete();
        },
        ...(options.openUrl ? {
          // 이 분기는 MARKET_ORIGIN 이 있을 때만 만든다(위 조건).
          async googleAvailable() { return (await googleClientId(MARKET_ORIGIN!)) !== null; },
          async google(consent?: SignupConsent) {
            googleAbort?.abort();
            const controller = new AbortController();
            googleAbort = controller;
            try {
              const result = await googleSignIn({ origin: MARKET_ORIGIN!, open: options.openUrl!, signal: controller.signal }, consent);
              if ('emailCode' in result) return { emailCode: result.emailCode };
              await tokenStore.write(result);
              return undefined;
            } finally { if (googleAbort === controller) googleAbort = undefined; }
          },
          async googleCancel() { googleAbort?.abort(); },
        } : {}),
      },
    } : {}),
  };
  const projectImages: HostedImages = { ...images, async generate({projectId, conversationId, ...request}) {
    if (conversationId !== undefined) {
      if (projectId !== undefined) throw new Error(desktopMessages('chooseEitherAConversationOrAProject'));
      const conversation = extensions.conversations && (await extensions.conversations()).find(c => c.id === conversationId);
      if (!conversation) throw new Error(desktopMessages('conversationNotFound2'));
      const pack = await options.engine.getPack(conversation.packId);
      if (!pack) throw new Error(desktopMessages('workNotFound2'));
      if (!request.readOnly && (await projectSettings.disabled(conversation.packId)).includes('/장면이미지')) {
        return { error:'project_tool_disabled', status:403, billing:'not_charged' };
      }
      if (!options.resolveChatListing) throw new Error(desktopMessages('couldNotVerifyStoreAccessForThisWork'));
      const listing = await options.resolveChatListing(conversation.packId);
      if (pack.manifest.rating === '19' || listing?.rating === '19') {
        if (conversation.provider !== 'grok' || !(await options.engine.connections()).some(c => c.id === 'grok' && c.connected)) {
          throw new Error(desktopMessages('adultChatsRequireAConnectedGrokSubscription'));
        }
        if (!listing || listing.rating !== '19' || !listing.owned || !request.adult) throw new Error(desktopMessages('checkTheAdultWorkEntitlementAndAgeVerification'));
      }
      if (request.pluginId !== listing?.pluginId) throw new Error(desktopMessages('checkAccessToTheWorkInThisConversation'));
    }
    if (projectId !== undefined) await authorizeHostedProject(projectId, '/장면이미지');
    return images.generate(request, management.id);
  } };
  return { api, services, images: projectImages, packs, cover, hosted, shareRequest,
    addSignedOutListener: (fn: () => void) => { signedOutListeners.push(fn); },
    addMarketLockedListener: (fn: (lock: { requested: Market; applied: Market; until: string }) => void) => { marketLockedListeners.push(fn); },
    close() { runs.close(); management.close(); } };
}
