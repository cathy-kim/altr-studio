import { z } from 'zod';
import { RESERVED_COMMANDS } from './pack-command.ts';
export { packCommand, RESERVED_COMMANDS } from './pack-command.ts';
import { AccountProviderIdSchema, imageInfo, isCreativeBuiltinId, LOCALES, PATH_SEGMENT_ID, PluginIdSchema, SHA256_TAG, SignatureSchema, type Locale, type ProviderId, type Signature } from '@brnd-corp/altr-pack';

/** 목록 그림(표지·미리보기) 바이트의 MIME 형식. png·jpeg·webp 이고 크기를 읽을 수 있을 때만 돌려준다. */
export function coverRefMimeType(bytes: Uint8Array) {
  const { format, width, height } = imageInfo(bytes);
  if (!width || !height) return;
  if (format === 'png') return 'image/png';
  if (format === 'jpg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
}

/** 시장별 가격(통화 최소 단위). */
type MarketPrices = Partial<Record<'KRW' | 'USD' | 'JPY', number>>;

export const MANIFEST_VERSION = 1 as const;
export const BUILTIN_PLUGIN_IDS: readonly string[] = ['humanize', 'worldbuilder', 'world-game', 'character-sheet', 'first-scene', 'translate', 'review', 'scene-image', 'cover', 'bgm', 'voice', 'builtin_webnovel', 'builtin_webtoon-cover'];
export type CostClass = 'subscription' | 'external' | 'credit';
export type ToolEffect = 'read' | 'write' | 'delete';
export type RunsOn = 'desktop' | 'web' | 'mobile';
export type PluginKind = 'skill' | 'remote-mcp' | 'local-mcp' | 'chat';
export type PluginAvailability = 'available' | 'placeholder';
export type PluginOrigin = 'bundled' | 'file' | 'market';
export interface ManifestParseContext { origin: PluginOrigin }
export interface PluginSettings {
  oauth?: { cimdUrl?: string; clientId?: string };
  timeouts?: { toolMs?: number };
}

export type McpServerDecl =
  | { id: string; transport: 'http'; url: string }
  | { id: string; transport: 'stdio'; command: string; args: string[] };

export interface PluginPermissions {
  fs: { read: string[]; write: string[] };
  net: string[];
  accounts: ProviderId[];
  cost: CostClass;
  adult: boolean;
}

export interface PluginPrice {
  launch?: { start: string; end: string; percent: number };
  coupon?: { code: string; percent: number };
  bundle?: { pluginId: string; percent: number };
  mode: 'free' | 'once' | 'credit';
  krw?: number;
  prices?: MarketPrices;
  perTurnCredits?: number;
  trial?: { turns: number };
  royaltyPercent?: number;
}

export type License = 'personal' | 'derivative-attribution' | 'commercial';

export interface PluginManifest {
  language?: Locale;
  locales?: z.infer<typeof ManifestLocalesSchema>;
  listing?: z.infer<typeof ListingMetadataSchema>;
  manifestVersion: 1;
  id: string;
  version: string;
  name: string;
  command: string;
  contains: { skills: string[]; mcp: McpServerDecl[]; settings?: PluginSettings };
  chat: boolean;
  runs_on: RunsOn[];
  permissions: PluginPermissions;
  tools: { name: string; cost: CostClass; effect: ToolEffect }[];
  price: PluginPrice;
  license: License;
  author: { id: string; name: string };
  originalAuthorId?: string;
  demo?: { before: string; after: string };
  releaseNote?: string;
  availability?: PluginAvailability;
  originConfirmed?: boolean;
  files?: Record<string, string>;
  signature?: Signature;
}

const CostClassSchema = z.enum(['subscription', 'external', 'credit']);
const ToolEffectSchema = z.enum(['read', 'write', 'delete']);
const RelativePathSchema = z.string().min(1).refine((value) => {
  const normalized = value.replaceAll('\\', '/');
  return !value.includes('\\') && !normalized.includes('\0') && !normalized.startsWith('/') && !/^[A-Za-z]:/u.test(normalized) && !normalized.split('/').includes('..');
}, '상대 경로만 허용합니다');
const NetHostSchema = z.string().refine((value) => {
  const host = value.startsWith('*.') ? value.slice(2) : value;
  if (host.length === 0 || host.length > 253 || host.includes('..') || !host.includes('.')) return false;
  return host.split('.').every((label) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u.test(label));
}, '호스트 이름 형식');
export const FS_SCOPES = ['pack:**', 'pack:audio/**', 'pack:assets/**', 'pack:world/**', 'refs:**', 'plugin:**', 'plugin:proposals/**'] as const;
export type FsScope = typeof FS_SCOPES[number];
const FsScopeSchema = z.enum(FS_SCOPES);
const SemverSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'semver 형식');
const CommandSchema = z.string().regex(/^\/[^\s/]{1,62}$/u, '명령 이름 형식').refine((value) => value === value.normalize('NFC'), '명령은 NFC 정규화가 필요합니다');
const ToolNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/, '도구 이름 형식');
const PluginSettingsSchema = z.object({
  oauth: z.object({
    cimdUrl: z.string().url().refine((value) => value.startsWith('https://'), 'CIMD URL은 https만 허용').optional(),
    clientId: z.string().min(1).optional(),
  }).strict().optional(),
  timeouts: z.object({ toolMs: z.number().int().positive().optional() }).strict().optional(),
}).strict();
const HttpServerSchema = z.object({
  id: z.string().regex(PATH_SEGMENT_ID, 'MCP id 형식'),
  transport: z.literal('http'),
  url: z.string().url().refine((value) => value.startsWith('https://'), 'MCP HTTP는 https만 허용'),
}).strict();
const StdioServerSchema = z.object({ id: z.string().regex(PATH_SEGMENT_ID, 'MCP id 형식'), transport: z.literal('stdio'), command: z.string().min(1), args: z.array(z.string()) }).strict();
const McpServerSchema = z.union([HttpServerSchema, StdioServerSchema]);
const TrialSchema = z.object({ turns: z.number().int().positive() }).strict();
const ListingImage = z.string().max(175000).refine(value => {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || value.length > 175000) return false;
  try {
    const bytes = Uint8Array.from(atob(match[2]!), c => c.charCodeAt(0));
    return bytes.length <= 128 * 1024 && coverRefMimeType(bytes) === match[1];
  } catch { return false; }
}, '128 KiB 이하의 PNG, JPEG 또는 WebP 이미지를 선택하세요.');
const ListingMetadataSchema = z.object({
  description: z.string().max(2000).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(24).optional(),
  cover: ListingImage.optional(),
  previews: z.array(ListingImage).max(4).optional(),
  visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  derivativeRoyaltyPercent: z.number().int().min(0).max(30).optional(),
  sourcePluginId: z.string().regex(PATH_SEGMENT_ID).optional(),
}).strict();
const LaunchOffer = z.object({
  start: z.string().date(), end: z.string().date(), percent: z.number().int().min(1).max(99),
}).strict().refine(({ start, end }) => start <= end, '출시 할인 종료일은 시작일 이후여야 합니다.');
export const PriceSchema = z.object({
  launch: LaunchOffer.optional(),
  coupon: z.object({ code: z.string().regex(/^[A-Z0-9_-]{1,32}$/), percent: z.number().int().min(1).max(99) }).strict().optional(),
  bundle: z.object({ pluginId: z.string().regex(PATH_SEGMENT_ID), percent: z.number().int().min(1).max(99) }).strict().optional(),
  mode: z.enum(['free', 'once', 'credit']),
  prices: z.object({
    KRW: z.number().int().positive().max(99_999_999).optional(),
    USD: z.number().int().positive().max(99_999_999).optional(),
    JPY: z.number().int().positive().max(99_999_999).optional(),
  }).strict().refine(prices => Object.keys(prices).length > 0).optional(),
  krw: z.number().int().nonnegative().optional(),
  perTurnCredits: z.number().int().positive().optional(),
  trial: TrialSchema.optional(),
  royaltyPercent: z.number().int().min(0).max(30).optional(),
}).strict().superRefine((price, ctx) => {
  if (price.krw !== undefined && price.prices?.KRW !== undefined && price.krw !== price.prices.KRW) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'conflicting KRW prices' });
  if (price.mode === 'once' && price.krw === undefined && !price.prices) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['krw'], message: '1회 구매 상품에는 시장 가격이 필요합니다' });
  if ((price.coupon || price.bundle || price.launch) && price.mode !== 'once') ctx.addIssue({ code:z.ZodIssueCode.custom, message:'할인은 1회 구매에만 적용합니다.' });
  if (price.mode === 'once' && price.krw === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['krw'], message: 'once 가격은 1원 이상이어야 합니다' });
  if (price.mode === 'credit' && price.perTurnCredits === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['perTurnCredits'], message: 'credit 가격에는 perTurnCredits가 필요합니다' });
  if (price.mode !== 'once' && (price.krw !== undefined || price.prices)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['krw'], message: '시장 가격은 1회 구매 상품에만 쓸 수 있습니다' });
  if (price.mode === 'free' && price.perTurnCredits !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['perTurnCredits'], message: '무료 상품에 턴당 요금을 지정할 수 없습니다' });
});

const DemoSchema = z.object({ before: z.string().trim().min(1).max(2000), after: z.string().trim().min(1).max(2000) }).strict();
const ReleaseNoteSchema = z.string().trim().min(1).max(500);
const ManifestCopySchema = z.object({ name: z.string().trim().min(1), description: z.string().trim().min(1).max(2000).optional(),
  demo: DemoSchema.optional(), releaseNote: ReleaseNoteSchema.optional() }).strict();
const ManifestLocalesSchema = z.object({ ko: ManifestCopySchema, en: ManifestCopySchema, ja: ManifestCopySchema,
  'zh-CN': ManifestCopySchema, 'zh-TW': ManifestCopySchema }).partial().strict();

const ManifestBaseSchema = z.object({
  language: z.enum(LOCALES).optional(),
  locales: ManifestLocalesSchema.optional(),
  listing: ListingMetadataSchema.optional(),
  manifestVersion: z.literal(MANIFEST_VERSION),
  id: PluginIdSchema,
  version: SemverSchema,
  name: z.string().min(1),
  command: CommandSchema,
  contains: z.object({ skills: z.array(RelativePathSchema), mcp: z.array(McpServerSchema), settings: PluginSettingsSchema.optional() }).strict(),
  chat: z.boolean(),
  runs_on: z.array(z.enum(['desktop', 'web', 'mobile'])).min(1),
  permissions: z.object({
    fs: z.object({ read: z.array(FsScopeSchema), write: z.array(FsScopeSchema) }).strict(),
    net: z.array(NetHostSchema),
    accounts: z.array(AccountProviderIdSchema),
    cost: CostClassSchema,
    adult: z.boolean(),
  }).strict(),
  tools: z.array(z.object({ name: ToolNameSchema, cost: CostClassSchema, effect: ToolEffectSchema }).strict()),
  price: PriceSchema,
  license: z.enum(['personal', 'derivative-attribution', 'commercial']),
  author: z.object({ id: z.string().min(1), name: z.string().min(1) }).strict(),
  originalAuthorId: z.string().min(1).optional(),
  demo: DemoSchema.optional(),
  releaseNote: ReleaseNoteSchema.optional(),
  availability: z.enum(['available', 'placeholder']).optional(),
  originConfirmed: z.boolean().optional(),
  files: z.record(RelativePathSchema, z.string().regex(SHA256_TAG, "'sha256-<base64>' 형식")).optional(),
  signature: SignatureSchema.optional(),
}).strict().superRefine((manifest, ctx) => {
  const rank: Record<CostClass, number> = { subscription: 0, external: 1, credit: 2 };
  for (const [index, tool] of manifest.tools.entries()) {
    if (rank[tool.cost] > rank[manifest.permissions.cost]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tools', index, 'cost'], message: '도구 비용이 플러그인 비용 상한을 넘습니다' });
    }
  }
  if (manifest.price.mode === 'once' && manifest.price.perTurnCredits !== undefined && manifest.files && !manifest.files['pack.ocpack']) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price'], message: '복수 이용 방식은 대화 팩에만 적용됩니다' });
  }
  if (manifest.permissions.adult && (manifest.price.mode !== 'once' || manifest.price.perTurnCredits !== undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['price', 'mode'], message: '성인 플러그인은 once 가격이어야 합니다' });
  }
  if (manifest.price.mode !== 'free' && manifest.originConfirmed !== true) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['originConfirmed'], message: '유료 플러그인은 원작 확인이 필요합니다' });
  }
});

export const PluginManifestSchema = ManifestBaseSchema;

type ManifestIssue = z.ZodIssue;

function kindFor(manifest: PluginManifest): PluginKind | undefined {
  if (manifest.contains.mcp.length > 0) {
    const transports = new Set(manifest.contains.mcp.map((server) => server.transport));
    if (transports.size !== 1) return undefined;
    return transports.has('http') ? 'remote-mcp' : 'local-mcp';
  }
  return manifest.chat ? 'chat' : 'skill';
}

export function parseManifest(raw: unknown, ctx: ManifestParseContext): { ok: true; manifest: PluginManifest; kind: PluginKind } | { ok: false; issues: ManifestIssue[] } {
  const rawCommand = typeof raw === 'object' && raw !== null && 'command' in raw && typeof raw.command === 'string' ? raw.command : undefined;
  const reservedKeys = new Set(RESERVED_COMMANDS.map((command) => command.normalize('NFKC').toLowerCase()));
  if (ctx.origin !== 'bundled' && rawCommand !== undefined && reservedKeys.has(rawCommand.normalize('NFKC').toLowerCase())) {
    return { ok: false, issues: [{ code: z.ZodIssueCode.custom, path: ['command'], message: '내장 명령은 bundled 플러그인만 사용할 수 있습니다' }] };
  }
  const parsed = PluginManifestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues };
  if (ctx.origin !== 'bundled' && isCreativeBuiltinId(parsed.data.id)) {
    return { ok: false, issues: [{ code: z.ZodIssueCode.custom, path: ['id'], message: '내장 창작 스킬 전용 ID입니다' }] };
  }
  if (ctx.origin !== 'bundled' && reservedKeys.has(parsed.data.command.normalize('NFKC').toLowerCase())) {
    return { ok: false, issues: [{ code: z.ZodIssueCode.custom, path: ['command'], message: '내장 명령은 bundled 플러그인만 사용할 수 있습니다' }] };
  }
  const kind = kindFor(parsed.data);
  if (!kind) return { ok: false, issues: [{ code: z.ZodIssueCode.custom, path: ['contains', 'mcp'], message: 'MCP 전송 종류를 섞을 수 없습니다' }] };
  return { ok: true, manifest: parsed.data, kind };
}
