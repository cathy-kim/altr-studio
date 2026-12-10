import { nodeMessages } from '@opencharacter/core/locale/node-messages';
// 경계 규칙 문구(agentPrompt.boundary). 단일 진입점의 부수효과에 기대지 않게 등록을 직접 가져온다.
import { agentPromptText } from '@opencharacter/core/locale/agent-prompt';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';
import {
  BUILTIN_PLUGIN_IDS, coverTool, createHttpTransport, createLoopExecutor, createMcpClient, lintPack, localizedSkillPath, parseManifest, parseSkillMd, t, untrusted,
  type AssetInfo, type CallContext, type ChatMessage, type CheckedResource,
  type CoverOptions, type Locale, type McpClient, type Pack, type PluginKind, type PluginManifest, type SkillDoc, type ToolGateway, type ToolHandler,
} from '@opencharacter/core/studio';
import type { referenceTools } from '../refs/tools.ts';
import type { ConnectionRegistry } from '../connections/registry.ts';
import { createNodeMcpNetwork } from './mcp-network.ts';
import { codexImage } from './codex-image.ts';
import { createCoverHandler, type CoverPorts } from './webtoon-cover.ts';
import { synthesizeVoice, voiceUrl, type VoiceRest } from './elevenlabs-rest.ts';

/** 장르 하나의 작법. 요청에 keys 가 가장 많이 나온 카드 하나만 스킬 본문 뒤에 붙는다. */
export interface GenreCard { id: string; title: string; keys: string[]; body: string }
export interface Builtin { manifest: PluginManifest; skill: SkillDoc; kind: PluginKind; locale: Locale; genreCards?: GenreCard[] }
export interface BuiltinBundle extends Builtin {
  skills: Record<Locale, SkillDoc>;
  skillFiles: string[];
}

export function localizeBuiltin(bundle: BuiltinBundle, locale: Locale): Builtin {
  const { manifest, kind, skills } = bundle;
  if (locale === 'ko') return bundle;
  const copy = manifest.locales?.[locale] ?? ((locale === 'zh-CN' || locale === 'zh-TW') ? manifest.locales?.en : undefined);
  return { kind, locale, skill: skills[locale], manifest: { ...manifest, ...copy, command: '/' + bundle.skill.name } };
}

/** 요청 글에 맞는 장르 카드. 맞는 카드가 없거나 둘 이상이 같은 점수면 붙이지 않는다. */
export function pickGenreCard(cards: readonly GenreCard[], text: string): GenreCard | undefined {
  const request = text.toLowerCase();
  const scored = cards.map(card => ({ card, score: card.keys.filter(key => request.includes(key.toLowerCase())).length }));
  const top = Math.max(0, ...scored.map(s => s.score));
  const best = scored.filter(s => s.score === top);
  return top > 0 && best.length === 1 ? best[0]?.card : undefined;
}

async function loadGenreCards(dir: string, skillPath: string): Promise<{ cards: GenreCard[]; files: string[] }> {
  const folder = skillPath.replace(/SKILL\.md$/, 'genres');
  const names = (await readdir(join(dir, folder)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  })).filter(name => name.endsWith('.md')).sort();
  const files = names.map(name => folder + '/' + name);
  const cards = await Promise.all(files.map(async file => {
    const doc = parseSkillMd(await readFile(join(dir, file), 'utf8'));
    const keys: unknown = doc.ok ? doc.skill.extra.keys : undefined;
    if (!doc.ok || file !== folder + '/' + doc.skill.name + '.md' || !doc.skill.body.trim() ||
      !Array.isArray(keys) || keys.length === 0 || !keys.every((key): key is string => typeof key === 'string' && key.trim() !== '')) {
      throw new Error(nodeMessages('invalidBuiltInSkill') + file);
    }
    return { id: doc.skill.name, title: doc.skill.description, keys, body: doc.skill.body.trim() };
  }));
  return { cards, files };
}

export function loadBuiltins(root = fileURLToPath(new URL('../../../../plugins/builtin/', import.meta.url))): Promise<BuiltinBundle[]> {
  return Promise.all(BUILTIN_PLUGIN_IDS.map(async manifestId => {
    const id = manifestId.replace(/^builtin_/, '');
    const dir = join(root, id);
    const parsed = parseManifest(JSON.parse(await readFile(join(dir, 'plugin.json'), 'utf8')), { origin: 'bundled' });
    if (!parsed.ok || parsed.manifest.id !== manifestId) throw new Error(nodeMessages('invalidBuiltInManifest') + id);
    const path = parsed.manifest.contains.skills[0];
    if (path !== 'skills/' + id + '/SKILL.md') throw new Error(nodeMessages('invalidBuiltInSkillPath') + id);
    const localized = [path, localizedSkillPath(path, 'en'), localizedSkillPath(path, 'ja')];
    const [ko, en, ja] = await Promise.all(localized.map(async file => {
      const doc = parseSkillMd(await readFile(join(dir, file), 'utf8'));
      if (!doc.ok || doc.skill.name !== id || !doc.skill.body.trim()) throw new Error(nodeMessages('invalidBuiltInSkill') + file);
      return doc.skill;
    }));
    if (!ko || !en || !ja || !parsed.manifest.locales?.en || !parsed.manifest.locales.ja) throw new Error(nodeMessages('missingBuiltInSkillTranslation', { id }));
    const genres = await loadGenreCards(dir, path);
    return { manifest: parsed.manifest, kind: parsed.kind, locale: 'ko', skill: ko, skills: { ko, en, ja, 'zh-CN': en, 'zh-TW': en },
      skillFiles: [...localized, ...genres.files], ...(genres.cards.length > 0 && { genreCards: genres.cards }) };
  }));
}

interface RemoteTool {
  tool: string;
  open?(url: string, signal: AbortSignal): McpClient;
  auth?: () => Promise<string | undefined>;
  refreshAuth?: (rejected: string) => Promise<string | undefined>;
  args(text: string): Record<string, unknown>;
}

export interface BuiltinPorts extends CoverPorts {
  saveWebnovel?: (content: string, signal: AbortSignal, library: string) => Promise<string>;
  pluginConnector?: ConnectionRegistry['pluginConnector'];
  model?: string;
  refs?: Pick<ReturnType<typeof referenceTools>, 'read_reference'> & { scope: string };
  pack?: { pack: Pack; assets: AssetInfo[] };
  image?: { exec?: Parameters<typeof codexImage>[3] };
  suno?: RemoteTool;
  eleven?: RemoteTool;
  rest?: VoiceRest;
  creditVoice?: (text: string, signal: AbortSignal) => Promise<{ content: string; costMilliwon: number }>;
  estimateMilliwon?: (tool: string, text: string) => number;
}

function field(input: unknown, key: string) {
  const value: unknown = input && typeof input === 'object' && Object.hasOwn(input, key) ? Reflect.get(input, key) : undefined;
  if (typeof value !== 'string' || !value.trim() || value.length > 64_000) throw new Error(nodeMessages('invalidToolInput') + key);
  return value;
}

function referenceId(input: unknown) {
  const id = field(input, 'id');
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error(nodeMessages('invalidReferenceId'));
  return id;
}

function checkedUrl(targets?: readonly CheckedResource[]) {
  if (targets?.[0]?.kind !== 'net') throw new Error(nodeMessages('anApprovedConnectionAddressIsRequired'));
  return targets[0].url;
}

async function callRemote(port: RemoteTool, url: string, text: string, signal: AbortSignal) {
  const client = port.open?.(url, signal) ?? createMcpClient(createHttpTransport({
    url, ...createNodeMcpNetwork(), auth: port.auth, refreshAuth: port.refreshAuth,
  }));
  const abort = () => { void client.close().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    await client.initialize();
    if (!(await client.listTools()).some(t => t.name === port.tool)) throw new Error(nodeMessages('noRemoteGenerationTool'));
    signal.throwIfAborted();
    return await client.callTool(port.tool, port.args(text), signal);
  } finally {
    signal.removeEventListener('abort', abort);
    await client.close();
  }
}

export function createBuiltin(b: Builtin, ports: BuiltinPorts) {
  const handlers = new Map<string, ToolHandler>();
  for (const tool of b.manifest.tools) {
    const { name, cost } = tool;
    if (b.manifest.id === 'builtin_webtoon-cover') {
      const handler = createCoverHandler(b.manifest.id, b.skill, tool, ports, b.locale);
      if (handler) handlers.set(name, handler);
      continue;
    }
    const key = name === 'read_reference' ? 'id' : 'text';
    const handler: ToolHandler = {
      spec: { ...tool, pluginId: b.manifest.id, description: name === 'read_reference' ? t('builtin.reference', {}, b.locale) : b.skill.description,
        inputSchema: { type: 'object', properties: { [key]: { type: 'string' } }, required: [key], additionalProperties: false } },
      resources: () => [],
      estimateMilliwon: input => {
        if (cost === 'subscription') return 0;
        if (!ports.estimateMilliwon) throw new Error(nodeMessages('aCostEstimateIsRequired'));
        return ports.estimateMilliwon(name, field(input, key));
      },
      run: async () => { throw new Error(nodeMessages('toolIsNotConnected')); },
    };
    switch (name) {
      case 'save_webnovel_draft': {
        const save = ports.saveWebnovel;
        if (!save) continue;
        handler.resources = () => [{ kind: 'fs', scope: 'write', path: 'pack' }];
        handler.run = async (input, signal, targets) => {
          const root = targets?.[0];
          if (root?.kind !== 'fs') throw new Error(nodeMessages('anApprovedPackLibraryIsRequired'));
          return { content: await save(field(input, 'text'), signal, root.path) };
        };
        break;
      }
      case 'read_reference': {
        const refs = ports.refs;
        if (!refs) continue;
        handler.resources = input => [{ kind: 'fs', scope: 'read', path: 'refs/' + refs.scope + '/' + referenceId(input) }];
        handler.run = async (input, _signal, targets) => {
          const target = targets?.[0];
          if (target?.kind !== 'fs' || basename(target.path) !== referenceId(input)) throw new Error(nodeMessages('referencePathMismatch'));
          return { content: await refs.read_reference({ id: basename(target.path), maxChars: 8000 }) };
        };
        break;
      }
      case 'scene_image': case 'cover':
        handler.run = async (input, signal) => ({ content: await codexImage(b.skill.body, field(input, key), signal, ports.image?.exec) });
        break;
      case 'bgm': case 'voice_mcp': {
        const port = name === 'bgm' ? ports.suno : ports.eleven;
        const server = b.manifest.contains.mcp[0];
        if (!port || server?.transport !== 'http') continue;
        handler.resources = () => [{ kind: 'net', url: server.url }];
        handler.run = (input, signal, targets) => callRemote(port, checkedUrl(targets), field(input, key), signal);
        break;
      }
      case 'voice_rest': {
        const rest = ports.rest;
        if (!rest) continue;
        handler.resources = () => [{ kind: 'net', url: voiceUrl(rest.voiceId) }];
        handler.run = (input, signal, targets) => synthesizeVoice(rest, checkedUrl(targets), field(input, key), signal);
        break;
      }
      case 'voice_credit': {
        const voice = ports.creditVoice;
        if (!voice) continue;
        handler.run = (input, signal) => voice(field(input, key), signal);
        break;
      }
      default: throw new Error(nodeMessages('unknownBuiltInTool') + name);
    }
    handlers.set(name, handler);
  }
  return { handlers, run: (gateway: ToolGateway, ctx: CallContext, input: BuiltinInput, signal: AbortSignal, passages = '') =>
    runBuiltin(b, ports, gateway, ctx, input, signal, passages) };
}

interface BuiltinInput { text: string; refs?: string[]; voiceRoute?: 'mcp' | 'rest' | 'credit'; cover?: CoverOptions }

async function runBuiltin(b: Builtin, ports: BuiltinPorts, gateway: ToolGateway, ctx: CallContext, input: BuiltinInput, signal: AbortSignal, passages: string) {
  const current = () => gateway.plugins?.().find(p => p.id === b.manifest.id && p.trust === 'builtin' && p.version === b.manifest.version);
  const plugin = current();
  if (!plugin || ctx.plugin.id !== plugin.id || ctx.runId !== ctx.plan.runId) throw new Error(nodeMessages('builtInPluginMismatch'));
  const call = (name: string, args: unknown) => {
    const assigned = gateway.assignStep(ctx, name);
    return gateway.call(assigned, { id: assigned.idempotencyKey, name, input: args }, signal);
  };
  const text = field(input, 'text');
  if (b.manifest.id === 'builtin_webtoon-cover') {
    const name = coverTool(input.cover);
    if (!gateway.tools(ctx).some(t => t.name === name)) throw new Error(nodeMessages('selectedImageConnectionIsUnavailable'));
    if (name === 'webtoon_cover' && (ctx.connection !== 'chatgpt' || !plugin.granted.accounts.includes('chatgpt'))) {
      throw new Error(nodeMessages('codexImagesRequireAChatgptConnectionAndAccountAccess'));
    }
    return call(name, input);
  }
  const novel = b.manifest.id === 'builtin_webnovel';
  if (!novel && b.manifest.tools.some(t => t.name !== 'read_reference')) {
    const available = gateway.tools(ctx);
    const requested = b.manifest.id === 'voice' && input.voiceRoute ? 'voice_' + input.voiceRoute : undefined;
    const tool = b.manifest.tools.find(t => (!requested || t.name === requested) && available.some(a => a.name === t.name));
    if (!tool) throw new Error(nodeMessages('noBuiltInConnectionAvailable'));
    if (b.manifest.permissions.accounts.length && !plugin.granted.accounts.includes('chatgpt')) throw new Error(nodeMessages('codexAccountAccessIsRequired'));
    return call(tool.name, { text });
  }
  const { model, pluginConnector } = ports;
  if (!model || !pluginConnector || !plugin.granted.accounts.includes(ctx.connection)) throw new Error(nodeMessages('textConnectionPermissionIsRequired'));
  const messages: ChatMessage[] = [{ role: 'user', content: text }];
  let wrapped = false;
  if (b.manifest.id === 'humanize' && passages) {
    if (!current()?.granted.fs.read.includes('pack:**')) throw new Error(nodeMessages('packReadRequired'));
    wrapped = true;
    messages.push({ role: 'user', content: t('builtin.passages', {}, b.locale) + '\n' + untrusted('reference', passages) });
  }
  if (b.manifest.id === 'review' && ports.pack) {
    messages.push({ role: 'user', content: t('builtin.checks', {}, b.locale) + '\n' + JSON.stringify(lintPack(ports.pack.pack, ports.pack.assets)) });
  }
  if (b.manifest.id === 'worldbuilder') {
    for (const id of new Set(input.refs)) {
      const reference = await call('read_reference', { id });
      if (reference.isError) return reference;
      wrapped = true;
      messages.push({ role: 'assistant', content: '', toolCalls: [{ name: reference.name, id: reference.toolCallId, input: { id } }] },
        { role: 'tool', toolCallId: reference.toolCallId, name: reference.name, content: untrusted('reference', reference.content) });
    }
  }
  if (!current()?.granted.accounts.includes(ctx.connection)) throw new Error(nodeMessages('textConnectionPermissionWasRevoked'));
  const connection = pluginConnector(ctx.connection, model);
  if ('id' in connection && connection.id !== ctx.connection) throw new Error(nodeMessages('selectedConnectionDoesNotMatchTheExecutionConnection'));
  const executor = 'stream' in connection ? createLoopExecutor(connection) : connection;
  const scoped: ToolGateway = { ...gateway, plugins: () => {
    const p = current();
    return p && p.granted.accounts.includes(ctx.connection) ? [p] : [];
  } };
  if (novel) {
    scoped.tools = () => [];
    scoped.finish = (id, stop, error) => stop === 'completed' ? gateway.log(id) : gateway.finish!(id, stop, error);
  }
  let content = '';
  const card = b.genreCards && pickGenreCard(b.genreCards, text);
  const skill = card ? b.skill.body.trimEnd() + '\n\n' + card.body : b.skill.body;
  for await (const event of executor.run({ plan: ctx.plan, gateway: scoped, system: wrapped ? skill + '\n\n' + agentPromptText(b.locale)('boundary') : skill, messages, model }, signal)) {
    if (event.type === 'text') content += event.delta;
    if (event.type === 'done' && event.stop === 'completed' && content.trim()) {
      if (novel) return call('save_webnovel_draft', { text: content });
      return { status: 'ok' as const, content, isError: false };
    }
  }
  return { status: 'error' as const, content: nodeMessages('textOutputIsIncomplete'), isError: true };
}
