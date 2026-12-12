import { nodeMessages } from '@opencharacter/core/locale/node-messages';
// 경계 규칙 문구(agentPrompt.boundary). 단일 진입점의 부수효과에 기대지 않게 등록을 직접 가져온다.
import { agentPromptText } from '@opencharacter/core/locale/agent-prompt';
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';
import {
  ACT_KINDS, byteLength, describeError, EPISODE_KINDS, FLOW_LIMITS, ID_PATTERN, PLAY_LIMITS, SKY_SEASON_RULES, SKY_SEASONS, SKY_TIMES, SKY_WEATHERS,
  TEMPERS, TIER_ADULT_AGE, validateWorld, withEngineKeys, WORLD_BASES, WORLD_FORMAT, WORLD_LANGS, WORLD_LIMITS, WORLD_MAX_BYTES, WORLD_TIERS,
  type ValidateResult,
} from '@brnd-corp/altr-world-format';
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
  /**
   * 호스트가 이 실행의 pack 루트(checkFs roots.pack)를 작업 중인 팩 하나로 정했을 때만 true.
   * 서재 전체가 root 면 켜지 않는다. write_world 도 root 에 pack.json 이 없으면 쓰지 않는다.
   */
  worldPack?: boolean;
}

const WORLD_TOOLS: Record<string, { key?: string; description: string }> = {
  get_world_schema: { description: 'segye.world/1 format name, size limit, field limits, allowed values and a minimal valid example.' },
  check_world: { key: 'world', description: 'Check a segye.world/1 document (JSON text). Returns ok and bytes, or errors with path, code and message.' },
  write_world: { key: 'world', description: 'Check a segye.world/1 document and, only if it passes, save it to the work as world/world.json.' },
};

/** get_world_schema 의 답. 값은 모두 @brnd-corp/altr-world-format 상수에서 온다. example 은 검사를 통과하는 가장 작은 문서다. */
function worldSchema() {
  return {
    format: WORLD_FORMAT, maxBytes: WORLD_MAX_BYTES, langs: WORLD_LANGS, bases: WORLD_BASES, tiers: WORLD_TIERS, adultTierMinAge: TIER_ADULT_AGE,
    idPattern: ID_PATTERN.source, episodeKinds: EPISODE_KINDS, actKinds: ACT_KINDS, tempers: TEMPERS,
    sky: { times: SKY_TIMES, seasonRules: SKY_SEASON_RULES, seasons: SKY_SEASONS, weathers: SKY_WEATHERS },
    limits: WORLD_LIMITS, flowLimits: FLOW_LIMITS, playLimits: PLAY_LIMITS,
    example: {
      format: WORLD_FORMAT, name: 'Rain Tea House', lang: 'en',
      npcs: [{ id: 'maru', name: 'Maru', age: 27, persona: 'Owner of a tea house that opens only on rainy days.', speech: 'Slow and plain.' }],
      episodes: [{ id: 'first_cup', name: 'First Cup', cast: ['maru'], premise: 'A guest comes in just before closing.',
        opening: '21:40, a rainy night in late March. Steam rises from the kettle and the bell on the door rings once.' }],
    },
  };
}

/** 검사 결과를 모델이 읽을 답으로. 실패면 오류 목록(path·code·message)을 그대로 준다. */
function worldReply(result: ValidateResult, saved?: string) {
  if (!result.ok) return { content: JSON.stringify({ ok: false, errors: result.errors }), isError: true };
  return { content: JSON.stringify({ ok: true, bytes: result.bytes, ...(saved && { saved }) }) };
}

/** 도구 입력의 world 칸. JSON 글이면 읽어 객체로, 읽을 수 없는 글은 그대로 두어 검사기가 bad_json·too_large 로 거절하게 한다. */
function worldInput(input: unknown): unknown {
  const value: unknown = input && typeof input === 'object' && Object.hasOwn(input, 'world') ? Reflect.get(input, 'world') : undefined;
  if (typeof value === 'string') {
    if (!value.trim()) throw new Error(nodeMessages('invalidToolInput') + 'world');
    if (byteLength(value) > WORLD_MAX_BYTES * 4) return value;
    try { return JSON.parse(value); } catch { return value; }
  }
  if (!value || typeof value !== 'object') throw new Error(nodeMessages('invalidToolInput') + 'world');
  return value;
}

const STALE_TEMP = /^\.world-[0-9a-f-]{36}\.json$/;
const notFound = (error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
};

/** 검사기 오류와 같은 모양의 저장본 오류. 덮어쓰면 엔진 키를 잃으므로 사용자가 파일을 손보게 한다. */
const storedError = (): ValidateResult => ({ ok: false, errors: [{ path: 'world/world.json', code: 'stored_unreadable', message: describeError('stored_unreadable', {
  note: '작품에 저장된 world/world.json 을 JSON 으로 읽을 수 없어 덮어쓰지 않았습니다. 엔진 키를 잃지 않도록, 그 파일을 고치거나 작품 밖으로 옮긴 뒤 다시 저장하세요.',
}) }] });

/**
 * 팩의 world 폴더(게이트웨이가 확인한 실제 경로) 안 world.json 을 고친다. 저장본을 prev 로 넣어 엔진 키를 고정하고,
 * 통과한 문서만 임시 파일을 거쳐 바꿔 넣는다. 새 팩이면 world 폴더는 검사를 통과한 뒤에 만든다.
 */
async function writeWorld(dir: string, input: unknown) {
  // pack 루트가 서재 전체가 아니라 작품 하나(pack.json 이 있는 폴더)일 때만 쓴다.
  const manifest = await lstat(join(dirname(dir), 'pack.json')).catch(notFound);
  if (!manifest?.isFile()) throw new Error(nodeMessages('invalidPackLibraryPath'));
  const folder = await lstat(dir).catch(notFound);
  if (folder && !folder.isDirectory()) throw new Error(nodeMessages('invalidPackLibraryPath'));
  const target = join(dir, 'world.json');
  const file = folder && await lstat(target).catch(notFound);
  if (file && !file.isFile()) throw new Error(nodeMessages('invalidPackLibraryPath'));
  let prev: unknown;
  if (file) {
    try { prev = JSON.parse(await readFile(target, 'utf8')); } catch { return worldReply(storedError()); }
  }
  const doc = worldInput(input);
  const result = validateWorld(typeof doc === 'string' ? doc : withEngineKeys(doc, prev), { prev });
  if (!result.ok) return worldReply(result);
  const pretty = JSON.stringify(result.world, null, 2) + '\n';
  const text = byteLength(pretty) <= WORLD_MAX_BYTES ? pretty : JSON.stringify(result.world);
  if (!folder) {
    await mkdir(dir, { mode: 0o700 });
    if (!(await lstat(dir)).isDirectory()) throw new Error(nodeMessages('invalidPackLibraryPath'));
  }
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isFile() && STALE_TEMP.test(entry.name)) await rm(join(dir, entry.name), { force: true });
  }
  const temp = join(dir, '.world-' + randomUUID() + '.json');
  try {
    await writeFile(temp, text, { flag: 'wx', mode: 0o600 });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
  return worldReply(result, 'world/world.json');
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
    const world = WORLD_TOOLS[name];
    if (b.manifest.id === 'world-game' && world) {
      if (name === 'write_world' && !ports.worldPack) continue;
      handlers.set(name, {
        spec: { ...tool, pluginId: b.manifest.id, description: world.description,
          inputSchema: { type: 'object', properties: world.key ? { [world.key]: { type: 'string' } } : {},
            required: world.key ? [world.key] : [], additionalProperties: false } },
        resources: () => name === 'write_world' ? [{ kind: 'fs', scope: 'write', path: 'pack/world' }] : [],
        estimateMilliwon: () => 0,
        run: async (input, _signal, targets) => {
          if (name === 'get_world_schema') return { content: JSON.stringify(worldSchema()) };
          if (name === 'check_world') {
            const doc = worldInput(input);
            return worldReply(validateWorld(typeof doc === 'string' ? doc : withEngineKeys(doc)));
          }
          const target = targets?.[0];
          if (target?.kind !== 'fs' || basename(target.path) !== 'world') throw new Error(nodeMessages('anApprovedPackLibraryIsRequired'));
          return writeWorld(target.path, input);
        },
      });
      continue;
    }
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
  const agentTools = novel || b.manifest.id === 'world-game';
  if (!agentTools && b.manifest.tools.some(t => t.name !== 'read_reference')) {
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
