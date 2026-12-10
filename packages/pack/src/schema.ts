import { z } from 'zod';
import { isCreativeBuiltinId, PATH_SEGMENT_ID } from './ids.ts';
export { isCreativeBuiltinId, PATH_SEGMENT_ID } from './ids.ts';
import { LOCALES, MARKETS } from './languages.ts';

export const RatingSchema = z.enum(['all', '15', '19']);
type ChatProviderIdValue = 'chatgpt' | 'grok' | 'claude' | 'openai-compatible';
export const ProviderIdSchema = z.enum(['chatgpt', 'grok', 'claude', 'openai-compatible']);
export const AccountProviderIdSchema = z.enum(['chatgpt', 'grok', 'claude', 'openai-compatible', 'gemini']);

const ID = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const PluginIdSchema = z.string().refine(id => PATH_SEGMENT_ID.test(id) || isCreativeBuiltinId(id), '플러그인 ID 형식');
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const AssetImagePath = z.string().regex(
  /^assets\/[^./\\\0][^/\\\0]*\.(?:png|jpg|jpeg|webp)$/,
  'assets/ 바로 아래의 png·jpg·webp 이미지 경로를 쓰세요',
);

export const SHA256_TAG = /^sha256-[A-Za-z0-9+/]+={0,2}$/;
const AudioPath = z.string().regex(/^assets\/[^./\\\0][^/\\\0]*\.(?:mp3|ogg|wav|m4a)$/, 'assets/ 바로 아래의 오디오 경로를 쓰세요');
const AssetVideoPath = z.string().regex(/^assets\/[^./\\\0][^/\\\0]*\.mp4$/, 'assets/ 바로 아래의 mp4 영상 경로를 쓰세요');

export const SignatureSchema = z.object({
  alg: z.literal('ed25519'),
  keyId: z.string().min(1),
  /** base64url */
  sig: z.string().min(1),
});
export type Signature = z.infer<typeof SignatureSchema>;

/**
 * 팩 장르 고정 목록(Story 장르 칩 줄과 같은 값·순서). 값은 바뀌지 않는 영문 id 이고 화면 이름은 core 의 pack/genres.ts 가 갖는다.
 * 앞 10개는 칩 줄, 뒤 3개(fanfic·utility·other)는 '더보기' 안에 둔다. 트로프 tags 와 따로다.
 */
export const PACK_GENRES = [
  'simulation', 'romance', 'gl', 'roleplay', 'scifiFantasy', 'rofan', 'sliceOfLife', 'martialArts', 'period', 'bl',
  'fanfic', 'utility', 'other',
] as const;
export type PackGenre = typeof PACK_GENRES[number];
export const PackGenreSchema = z.enum(PACK_GENRES);
/** 팩 하나가 고를 수 있는 장르 수(게시 팝업 '정하기' 에서 1~2개). */
export const MAX_PACK_GENRES = 2;
export const PackGenresSchema = z.array(PackGenreSchema).min(1).max(MAX_PACK_GENRES)
  .refine(genres => new Set(genres).size === genres.length, '같은 장르를 두 번 고를 수 없어요');

export function isPackGenre(value: unknown): value is PackGenre {
  return typeof value === 'string' && (PACK_GENRES as readonly string[]).includes(value);
}

export const PackManifestSchema = z.object({
  id: z.string().regex(ID, '소문자·숫자·하이픈 2~63자'),
  version: z.string().regex(SEMVER, 'semver 형식 (예: 1.0.0)'),
  language: z.enum([...LOCALES, 'zh']).transform(locale => locale === 'zh' ? 'zh-CN' : locale).default('ko'),
  market: z.enum(MARKETS).default('KR'),
  assetsFrom: z.string().regex(ID).optional(),
  name: z.string().min(1),
  kind: z.enum(['character', 'story']),
  /**
   * 본문 형식. 'novel' 이면 소설체(큰따옴표 대사·`---` 장면 끊김)로 쓰게 한다. 없으면 *별표* 지문 그대로다.
   * 다인물 장면은 '이름: 대사' 형식을 쓰므로 이 값과 상관없이 별표 지문을 쓴다.
   */
  prose: z.literal('novel').optional(),
  /** 이야기 화면 형식. 'vn' 이면 비주얼 노벨 화면으로 연다. 없으면 스토리 채팅이다. kind 가 'story' 일 때만 뜻이 있다. */
  format: z.literal('vn').optional(),
  creator: z.string().min(1),
  rating: RatingSchema,
  price: z.number().int().min(0),
  license: z.string().min(1),
  recommendedProviders: z.array(ProviderIdSchema).default([]),
  /** 제작자가 이 팩의 대화에서 허용한 플러그인 ID. 생략하면 허용하지 않는다. */
  chatPlugins: z.array(PluginIdSchema).max(64).optional(),
  currency: z.enum(['KRW','USD','JPY']).optional(),
  /** `.ocpack` 안 파일의 해시 목록. 경로 → 'sha256-<base64>'. `occ pack` 이 채운다. */
  files: z.record(z.string(), z.string().regex(SHA256_TAG, "'sha256-<base64>' 형식")).optional(),
  /** 서버가 게시할 때 붙이는 서명. 서명 대상은 signingPayload(manifest). */
  signature: SignatureSchema.optional(),
  /** 한 줄 소개. */
  tagline: z.string().optional(),
  /** 팩 안 상세 소개 문서(Markdown). 'about.md' 또는 'about/<이름&gt;.md'. 화면이 글로만 그리고 HTML 은 해석하지 않는다. */
  about: z.string().regex(/^about(?:\/[^./\\\0][^/\\\0]*)?\.md$/, "'about.md' 또는 'about/이름.md' 경로를 쓰세요").optional(),
  /** 팩 안 상세 HTML. 'detail.html' 만. 작품 상세 머리 아래 내용 구역을 대신한다. 화면·서버가 허용 목록으로 정화한 뒤 그린다(pack/detail-html.ts). */
  detailHtml: z.literal('detail.html', { message: "'detail.html' 경로를 쓰세요" }).optional(),
  tags: z.array(z.string()).default([]),
  /**
   * 장르 1~2개(PACK_GENRES 안의 값, 중복 없이). 없으면 장르를 정하지 않은 팩이다(이 필드 전 팩).
   * 이 필드를 모르는 옛 앱은 manifest 의 모르는 키를 버리고 읽으므로 그대로 열린다.
   */
  genres: PackGenresSchema.optional(),
  /** 팩 안 표지 이미지의 상대 경로. */
  cover: z.string().optional(),
  media: z.object({
    bgm: z.array(AudioPath).optional(),
    voice: z.record(z.string().regex(PATH_SEGMENT_ID), AudioPath).optional(),
  }).optional(),
});

/**
 * 성장 단계. 제작자가 미리 쓴 문구가 관계·상태 변수 값이 [min, max] 안에 들면 프롬프트에 열린다.
 * 모델은 문구를 쓰지 못하고 열릴 뿐이다.
 */
export const ArcSchema = z
  .object({
    id: z.string().min(1),
    /** 관계 id(relations[].id) 또는 상태 변수 id. */
    var: z.string().min(1),
    min: z.number().optional(),
    max: z.number().optional(),
    text: z.string().min(1),
  })
  .refine((a) => a.min !== undefined || a.max !== undefined, { message: 'min 또는 max 중 하나는 있어야 한다' })
  .refine((a) => a.min === undefined || a.max === undefined || a.min <= a.max, { message: 'min ≤ max' });

/** 진화 정의의 크기 상한. 프롬프트·화면·보관함이 커지지 않게 한 곳에서 정한다. */
export const EVOLUTION_LIMITS = { axes: 4, stages: 8, stickers: 8, conditions: 16, stageText: 600 } as const;

/** 진화 카드·단계에 쓰는 한 줄 글. 줄바꿈과 링크를 받지 않는다(화면에 그대로 보인다). */
const EvolutionLineSchema = z.string().trim().min(1).max(80).regex(/^[^\r\n]+$/, '줄바꿈 없이 80자 이하')
  .refine((s) => !/(?:https?:\/\/|www\.)/i.test(s), '링크를 쓸 수 없습니다');

/** 진화 성격 축. 인물 단위 수치이고, 한 턴 변화량은 maxStep 으로 자른다(RelationSchema.maxStep 과 같은 뜻). */
export const EvolutionAxisSchema = z
  .object({
    id: z.string().regex(PATH_SEGMENT_ID, '소문자·숫자·하이픈 1~63자'),
    label: z.string().trim().min(1).max(40),
    low: z.string().trim().min(1).max(20).optional(),
    high: z.string().trim().min(1).max(20).optional(),
    initial: z.number().finite(),
    min: z.number().finite(),
    max: z.number().finite(),
    maxStep: z.number().finite().positive(),
  })
  .refine((a) => a.min <= a.max, { message: 'min ≤ max', path: ['max'] })
  .refine((a) => a.initial >= a.min && a.initial <= a.max, { message: 'initial 은 [min, max] 안', path: ['initial'] });

/** 진화 조건 한 줄. ArcSchema 와 같은 모양이다. var 는 축·관계·상태 변수 id. */
export const EvolutionConditionSchema = z
  .object({ var: z.string().min(1), min: z.number().finite().optional(), max: z.number().finite().optional() })
  .refine((c) => c.min !== undefined || c.max !== undefined, { message: 'min 또는 max 중 하나는 있어야 한다' })
  .refine((c) => c.min === undefined || c.max === undefined || c.min <= c.max, { message: 'min ≤ max' });

const EXPRESSION_KEYS = ['calm', 'smile', 'sad', 'angry', 'shy', 'surprise'] as const;

/** 진화 단계. 한 번 넘어가면 고정된다(래치). 첫 단계는 조건이 없다. */
export const EvolutionStageSchema = z.object({
  id: z.string().regex(PATH_SEGMENT_ID, '소문자·숫자·하이픈 1~63자'),
  title: z.string().trim().min(1).max(40),
  when: z.object({
    all: z.array(EvolutionConditionSchema).max(EVOLUTION_LIMITS.conditions).optional(),
    /** 선언된 세계 플래그(story.flags)가 모두 켜져 있어야 한다. */
    flags: z.array(z.string().min(1)).max(EVOLUTION_LIMITS.conditions).optional(),
    /** 앞 단계에서 머문 최소 턴 수. 없으면 0. */
    minTurns: z.number().int().min(0).optional(),
  }).strict().optional(),
  /** 단계의 복장. 없는 표정은 기본 세트로 내려간다. */
  outfit: z.object({
    portrait: AssetImagePath.optional(),
    expressions: z.object(Object.fromEntries(EXPRESSION_KEYS.map((k) => [k, AssetImagePath.optional()])) as Record<(typeof EXPRESSION_KEYS)[number], z.ZodOptional<typeof AssetImagePath>>).strict().optional(),
  }).strict().optional(),
  /** 말투·성격 덧붙임 문구. 프롬프트에 그대로 들어가고 앵커와 어긋나면 앵커가 이긴다. */
  text: z.string().trim().min(1).max(EVOLUTION_LIMITS.stageText).optional(),
  /** 전환 순간 화면에 보일 한 줄. */
  announce: EvolutionLineSchema.optional(),
  /** 진화 카드. 없으면 카드를 주지 않는다. image 가 없으면 outfit.portrait, 그것도 없으면 기본 portrait. */
  card: z.object({ image: AssetImagePath.optional(), line: EvolutionLineSchema }).strict().optional(),
  /** 이 단계에서 받는 이모티콘. meaning 은 대화에서 다시 쓸 때 모델에게 글로 갈 뜻이다. */
  stickers: z.array(z.object({
    id: z.string().regex(PATH_SEGMENT_ID, '소문자·숫자·하이픈 1~63자'),
    image: AssetImagePath,
    meaning: z.string().trim().min(1).max(80),
  }).strict()).max(EVOLUTION_LIMITS.stickers).optional(),
});

/** 최대 성격 축 수. */
export const MAX_EVOLUTION_AXES = EVOLUTION_LIMITS.axes;

/** 캐릭터 진화(성격 축과 래치 단계). 단계는 위에서 아래로 한 줄이다. */
export const EvolutionSchema = z.object({
  axes: z.array(EvolutionAxisSchema).max(MAX_EVOLUTION_AXES).default([]),
  stages: z.array(EvolutionStageSchema).min(1).max(EVOLUTION_LIMITS.stages),
}).superRefine((evolution, ctx) => {
  const unique = (ids: string[], path: string, what: string) => {
    const seen = new Set<string>();
    for (const [i, id] of ids.entries()) {
      if (seen.has(id)) ctx.addIssue({ code: 'custom', path: [path, i, 'id'], message: `${what} id 가 겹칩니다: ${id}` });
      seen.add(id);
    }
  };
  unique(evolution.axes.map((a) => a.id), 'axes', '축');
  unique(evolution.stages.map((s) => s.id), 'stages', '단계');
  const stickers = evolution.stages.flatMap((s) => (s.stickers ?? []).map((k) => k.id));
  if (new Set(stickers).size !== stickers.length) ctx.addIssue({ code: 'custom', path: ['stages'], message: '이모티콘 id 가 겹칩니다' });
  if (evolution.stages[0]?.when !== undefined) ctx.addIssue({ code: 'custom', path: ['stages', 0, 'when'], message: '첫 단계에는 조건을 쓰지 않습니다' });
});

/** 시작 세트를 고르는 화면에 보일 짧은 제목. */
const GreetingLabelSchema = z.string().trim().regex(/^[^\r\n]{1,40}$/, '줄바꿈 없이 1~40자');
/** 시작 세트 본문. 빈 글과 공백만 있는 글은 받지 않는다. */
const GreetingTextSchema = z.string().regex(/\S/, '공백만 있는 글은 쓸 수 없습니다');

/** greeting 말고 더 둘 수 있는 시작 세트 수. 기본 greeting 까지 합쳐 10개. */
export const MAX_ALTERNATE_GREETINGS = 9;

/**
 * greeting 말고 고를 수 있는 시작 세트 하나. YAML 에서는 글만 써도 된다(`- "*문이 열린다.*"`).
 * SillyTavern 카드의 alternate_greetings 한 칸과 서로 옮겨진다(label 은 카드에 없어 빠진다).
 */
export const AlternateGreetingSchema = z.preprocess(
  (value) => (typeof value === 'string' ? { text: value } : value),
  z.object({ label: GreetingLabelSchema.optional(), text: GreetingTextSchema }),
);

/** 인물 성향 축 한 줄. 원본 `{k,n,lo,hi,v}` 를 옮긴 값이다. 진화 축(EvolutionAxisSchema)과 달리 대화로 바뀌지 않는다. */
export const CharacterTraitSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  low: z.string(),
  high: z.string(),
  value: z.number().min(0).max(100),
});

/** 인물 내면 칸. persona(배경)에서 라벨로 떼어 낸 글이다. 키가 하나도 없으면 칸째 빼고 쓴다. */
export const CharacterProfileSchema = z.object({
  nature: z.string().min(1).optional(),
  desire: z.string().min(1).optional(),
  wound: z.string().min(1).optional(),
  secret: z.string().min(1).optional(),
  /** 스스로 지키는 행동 규칙. */
  rules: z.string().min(1).optional(),
  other: z.string().min(1).optional(),
}).strict();

/** 민감한 말과 반응. 원본의 엔진 전용 값(block·spots)은 옮기지 않는다. */
export const CharacterLeaveSchema = z.object({
  temper: z.enum(['low', 'normal', 'high']).optional(),
  hurt: z.array(z.string().min(1)).optional(),
  say: z.array(z.string().min(1)).optional(),
  cold: z.array(z.string().min(1)).optional(),
  sorry: z.array(z.string().min(1)).optional(),
  makeup: z.string().min(1).optional(),
  cool: z.string().min(1).optional(),
}).strict();

/** 친밀도 조건. likes·taboo 는 story.acts[].id, hint 는 언어 코드 → 글. */
export const CharacterIntimacySchema = z.object({
  pace: z.enum(['easy', 'normal', 'slow', 'hard']).optional(),
  likes: z.array(z.string().min(1)).optional(),
  taboo: z.array(z.string().min(1)).optional(),
  react: z.enum(['fierce', 'shy', 'soft', 'firm']).optional(),
  hint: z.record(z.string().min(1), z.string().min(1)).optional(),
}).strict();

const CharacterIdKey = z.string().regex(PATH_SEGMENT_ID, '인물 id');

export const CharacterSchema = z.object({
  id: z.string().regex(PATH_SEGMENT_ID, '소문자·숫자·하이픈 1~63자'),
  name: z.string().min(1),
  persona: z.string().min(1),
  speech: z.string().min(1),
  greeting: z.string().min(1),
  /** 시작 세트가 둘 이상일 때 기본 greeting 에 보일 제목. 없으면 화면이 번호로 부른다. */
  greetingLabel: GreetingLabelSchema.optional(),
  /** greeting 말고 새 대화에서 고를 수 있는 시작 세트. */
  alternateGreetings: z.array(AlternateGreetingSchema).max(MAX_ALTERNATE_GREETINGS).optional(),
  examples: z.array(z.object({ user: z.string(), character: z.string() })).default([]),
  /** 팩 안 초상 이미지의 상대 경로. */
  portrait: z.string().optional(),
  expressions: z.object({
    calm: AssetImagePath,
    smile: AssetImagePath,
    sad: AssetImagePath,
    angry: AssetImagePath,
    shy: AssetImagePath,
    surprise: AssetImagePath,
  }).strict().optional(),
  /** 대화가 시작되는 상황. */
  scenario: z.string().optional(),
  /** 바뀌지 않는 핵심 사실. 읽기 전용이며 모델 op 가 닿지 않는다. */
  anchors: z.array(z.string().min(1)).optional(),
  /** 관계 값 임계로 열리는 성장 단계 문구. */
  arcs: z.array(ArcSchema).optional(),
  /** 셀카 잠금 카드. 없으면 꺼짐. reference 는 참조 그림, style 은 제작자가 정한 화풍 한 줄. */
  selfie: z.object({
    enabled: z.boolean(),
    reference: AssetImagePath.optional(),
    style: z.string().max(200).optional(),
  }).strict().optional(),
  /** 캐릭터 진화. 없으면 진화하지 않는다. */
  evolution: EvolutionSchema.optional(),
  /** 분류 표시(예: 시리즈 이름). Studio 세계관 탭의 필터에만 쓰고 프롬프트에는 넣지 않는다. */
  tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  // 아래는 가져오기 칸. 전부 선택이라 옛 팩은 그대로 읽힌다.
  /** 역할 한 줄. */
  role: z.string().trim().min(1).max(80).optional(),
  /** 나이. 성인만. */
  age: z.number().int().min(18).max(120).optional(),
  /** 화면 카드에 보이는 소개 한두 문단. */
  intro: z.string().min(1).optional(),
  profile: CharacterProfileSchema.optional(),
  traits: z.array(CharacterTraitSchema).max(8).optional(),
  /** 이 인물이 본 다른 인물(id → 한 줄). story.relations(관계 변수)와 다른 글이다. */
  relations: z.record(CharacterIdKey, z.string().min(1).max(200)).optional(),
  /** 다른 인물에게 처음 건네는 말(id → 글). 앙상블에서 그 인물이 같은 장면에 있을 때만 쓴다. */
  castGreetings: z.record(CharacterIdKey, z.string().min(1)).optional(),
  leave: CharacterLeaveSchema.optional(),
  intimacy: CharacterIntimacySchema.optional(),
  /** 주로 머무는 장소 이름(글). */
  home: z.string().trim().min(1).max(80).optional(),
});

export const LoreEntrySchema = z.object({
  id: z.string().min(1),
  keys: z.array(z.string().min(1)).min(1),
  content: z.string().min(1),
  extensions: z.record(z.string(), z.unknown()).optional(),
});

export const StateVarSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  initial: z.number(),
  min: z.number(),
  max: z.number(),
});

/** 장면 대본 한 줄(원본 fallback[]). byRole 은 배역 id → 그 배역을 골랐을 때의 대본. */
const ScriptLineSchema = z.object({
  scene: z.string().min(1).optional(),
  text: z.string(),
  choices: z.array(z.string()).optional(),
  memo: z.string().optional(),
  ends: z.array(z.string().min(1)).optional(),
  byRole: z.record(z.string().min(1), z.object({
    text: z.string(),
    choices: z.array(z.string()).optional(),
    scene: z.string().min(1).optional(),
  })).optional(),
});

/** 심문 회차(원본 lb.case + private truth). truth 는 화면에 보이지 않고 그 인물이 말할 때만 프롬프트에 들어간다. */
const InterrogationSchema = z.object({
  goal: z.string(),
  start: z.string().optional(),
  places: z.array(z.object({ id: z.string().min(1), procedure: z.array(z.string()), evidence: z.array(z.string()) })).optional(),
  evidence: z.array(z.object({
    id: z.string().min(1),
    name: z.string().optional(),
    description: z.string().optional(),
    at: z.string().optional(),
  })).optional(),
  people: z.array(z.object({
    characterId: z.string().min(1),
    facts: z.record(z.string(), z.string()).optional(),
    lie: z.object({ says: z.string(), breaks: z.array(z.string()) }).optional(),
    opens: z.string().optional(),
  })).optional(),
  endings: z.array(z.object({ id: z.string().min(1), text: z.string() })).optional(),
  hints: z.array(z.object({ id: z.string().min(1), text: z.string() })).optional(),
  /** 시간 사건(원본 lb.case.events). warn 은 미리 알리는 글, hit·safe 는 막지 못했을 때·막았을 때의 글이다. */
  events: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    warn: z.string().optional(),
    hit: z.string().optional(),
    safe: z.string().optional(),
  })).optional(),
  chips: z.array(z.string()).optional(),
  truth: z.record(z.string(), z.string()).optional(),
});

export const EpisodeSchema = z.object({
  sceneId: z.string().min(1).optional(),
  id: z.string().min(1),
  title: z.string().min(1),
  goal: z.string().min(1),
  advanceWhen: z.string().min(1),
  body: z.string().min(1).optional(),
  hook: z.string().min(1).optional(),
  /**
   * 이 회차로 들어오는 선택지에 보이는 대사(독자가 고르는 말). 앞 회차나 갈래 장면에서 이 회차로 넘어가는 단추에 쓴다.
   * 없으면 화면은 지금처럼 넘어가는 조건 문장을 보인다. 선택 필드라 옛 팩은 그대로 읽힌다.
   */
  choice: z.string().min(1).optional(),
  /** 회차 이벤트 CG. 회차가 시작될 때 장면 그림 대신 화면 가득 보인다. video 는 소리 없이 반복하는 움직이는 판(포스터는 image). */
  cg: z.object({ image: AssetImagePath, video: AssetVideoPath.optional() }).strict().optional(),
  // 아래는 가져오기 칸. 전부 선택이다.
  /** 회차 목록·상세 화면용 소개. 프롬프트에 넣지 않는다. */
  teaser: z.string().optional(),
  premise: z.string().optional(),
  beats: z.string().optional(),
  steps: z.array(z.string()).max(10).optional(),
  /** 장면 대본. 전문은 팩에 두고 프롬프트에는 회차당 상한까지 앞부분만 넣는다. */
  script: z.array(ScriptLineSchema).optional(),
  endings: z.array(z.object({
    id: z.string().min(1),
    label: z.string().optional(),
    memo: z.string().optional(),
    /** 결말 장면. 그 결말에 닿았을 때만 쓴다. */
    text: z.string().optional(),
    scene: z.string().min(1).optional(),
  })).optional(),
  /** 이 회차에 나오는 아이템 id(story.items[].id). */
  items: z.array(z.string().min(1)).optional(),
  missions: z.array(z.object({ kind: z.enum(['hunt', 'strike', 'court']), text: z.string() })).optional(),
  evidence: z.array(z.object({ name: z.string(), description: z.string() })).optional(),
  /** 추리 문제. answer 는 options 의 0부터 센 번호이고 why 와 함께 사용자가 답한 뒤에만 쓴다. */
  deduction: z.object({
    question: z.string(),
    options: z.array(z.string()).min(1),
    answer: z.number().int().min(0),
    hint: z.string().optional(),
    why: z.string().optional(),
  }).refine((d) => d.answer < d.options.length, { message: 'answer 는 options 안의 번호', path: ['answer'] }).optional(),
  brief: z.object({
    background: z.string().optional(),
    goal: z.string().optional(),
    people: z.array(z.object({
      characterId: z.string().optional(),
      name: z.string().optional(),
      role: z.string().optional(),
      line: z.string(),
    })).optional(),
  }).optional(),
  interrogation: InterrogationSchema.optional(),
});

export const WebnovelDraftSchema = z.object({
  title: z.string().trim().min(1).max(200),
  character: CharacterSchema.pick({ id: true, name: true, persona: true, speech: true, greeting: true }),
  episodes: z.array(EpisodeSchema.required({ body: true, hook: true })).min(1),
  lorebook: z.array(LoreEntrySchema.pick({ id: true, keys: true, content: true })).min(1),
}).refine(draft => [draft.episodes, draft.lorebook].every(rows =>
  new Set(rows.map(row => row.id)).size === rows.length), '회차 또는 로어 항목의 id가 겹칩니다');

/**
 * 관계 변수. from 인물이 to('user' 또는 다른 인물)에게 갖는 값. 팩이 선언한 (from, to, id) 쌍만 바뀌고
 * 한 턴 변화량은 maxStep 으로, 값은 [min, max] 로 자른다.
 */
export const RelationSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    from: z.string().regex(PATH_SEGMENT_ID, '인물 id'),
    to: z.union([z.literal('user'), z.string().regex(PATH_SEGMENT_ID, '인물 id')]),
    initial: z.number(),
    min: z.number(),
    max: z.number(),
    maxStep: z.number().positive(),
  })
  .refine((r) => r.from !== 'user', { message: "from 은 'user' 일 수 없다", path: ['from'] })
  .refine((r) => r.min <= r.max, { message: 'min ≤ max', path: ['max'] })
  .refine((r) => r.initial >= r.min && r.initial <= r.max, { message: 'initial 은 [min, max] 안', path: ['initial'] });

/** 바뀌지 않는 인물↔인물 관계 라벨. cast 블록에 읽기 전용으로 들어간다. */
export const BondSchema = z.object({
  a: z.string().min(1),
  b: z.string().min(1),
  label: z.string().min(1),
});

/** 장면. header 는 상황 헤더, cast 는 그 장면에 등장하는 인물 id. */
export const SceneSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  header: z.string().min(1),
  background: AssetImagePath.optional(),
  placeId: z.string().min(1).optional(),
  artStyle: z.string().optional(),
  weather: z.string().optional(),
  mood: z.string().optional(),
  soundCue: z.string().optional(),
  enterWhen: z.string().optional(),
  cast: z.array(z.string().min(1)).min(1),
  next: z.array(z.string().min(1)).optional(),
});

/**
 * 이미지북 한 장(답 안의 `{{img::라벨}}` 슬롯이 가리키는 삽화). 모델이 답 안에 그 줄을 쓰면
 * 화면이 이 그림을 띄운다. 라벨은 한 줄 토큰이라 중괄호·콜론·줄바꿈을 쓰지 않는다.
 */
export const ImageBookEntrySchema = z.object({
  label: z.string().trim().min(1).max(40).regex(/^[^{}:\r\n]+$/, '중괄호·콜론·줄바꿈 없이 40자 이하'),
  /** 팩 안 상대 경로(assets/…). */
  file: AssetImagePath,
  /** 이 그림을 띄울 때. 모델에게 그대로 알려 준다. */
  when: z.string().min(1),
});

/**
 * 팩이 선언한 아이템(선물·소지품). 얻었는지·건넸는지는 모델이 state 블록으로 판정하고(엔진 규칙 판정 없음),
 * 보유 목록은 StoryProgress.items 에 둔다. effect 는 작가가 쓰는 표시용 짧은 글이다.
 */
export const ItemSchema = z.object({
  id: z.string().regex(PATH_SEGMENT_ID, '소문자·숫자·하이픈 1~63자'),
  name: z.string().trim().min(1).max(40),
  image: AssetImagePath.optional(),
  description: z.string().max(500).optional(),
  effect: z.string().max(200).optional(),
  /** 인물이 이 아이템을 받았을 때의 반응(인물 id → 글). */
  reactions: z.record(z.string().min(1), z.string()).optional(),
  /** 선물 맥락. 원본 배율(mul)은 옮기지 않는다. */
  gifts: z.array(z.object({ characterId: z.string().min(1), why: z.string(), scenes: z.array(z.string().min(1)).optional() })).optional(),
});

/** 세력·장소에 속한 인물 id 목록. 인물 id 형식이고 겹치지 않는다. */
const WorldMembersSchema = z.array(z.string().regex(PATH_SEGMENT_ID, '인물 id')).max(500)
  .refine(ids => new Set(ids).size === ids.length, '구성원 id 가 겹칩니다');

export const StorySchema = z.object({
  /** members 는 그 세력에 속한 인물 id. Studio 세계관 탭이 관계도를 세력 상자로 묶을 때 쓴다(없으면 묶지 않는다). */
  factions: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1), members: WorldMembersSchema.optional() })).optional(),
  /** members 는 그 장소를 근거지로 둔 인물 id. 세력에 들지 않은 인물을 장소 상자로 묶을 때 쓴다. */
  places: z.array(z.object({
    id: z.string().min(1), name: z.string().min(1), x: z.number().min(0).max(95), y: z.number().min(0).max(95), members: WorldMembersSchema.optional(),
    /** 부제·설명. 화면용이고 프롬프트에는 넣지 않는다(로어가 담는다). */
    subtitle: z.string().max(80).optional(),
    description: z.string().optional(),
  })).optional(),
  timeline: z.array(z.object({ id: z.string().min(1), date: z.string().min(1), title: z.string().min(1) })).optional(),
  opening: z.string().min(1).optional(),
  variables: z.array(StateVarSchema).default([]),
  episodes: z.array(EpisodeSchema).min(1),
  relations: z.array(RelationSchema).optional(),
  bonds: z.array(BondSchema).optional(),
  scenes: z.array(SceneSchema).optional(),
  /** 선언된 세계 플래그 id. 선언 안 된 플래그는 무시한다. */
  flags: z.array(z.string().min(1)).optional(),
  /** 아이템 목록(선택). 없으면 아이템 규칙을 프롬프트에 넣지 않는다. */
  items: z.array(ItemSchema).max(100).superRefine((items, ctx) => {
    const seen = new Set<string>();
    for (const [i, item] of items.entries()) {
      if (seen.has(item.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `아이템 id 가 겹칩니다: ${item.id}` });
      seen.add(item.id);
    }
  }).optional(),
  // 아래는 가져오기 칸. 전부 선택이다.
  /** 사용자가 할 수 있는 행동. 인물 intimacy.likes·taboo 가 id 를 가리킨다. */
  acts: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), description: z.string() })).optional(),
  /** 사용자가 고를 수 있는 배역. relations 는 인물 id → 처음 관계 값과 한 줄. */
  roles: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    characterId: z.string().optional(),
    subtitle: z.string().optional(),
    blurb: z.string().optional(),
    description: z.string().optional(),
    relations: z.record(z.string().min(1), z.object({ value: z.number(), label: z.string() })).optional(),
  })).optional(),
  /** 회차 묶음(화면용). 프롬프트에 넣지 않는다. */
  series: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    tagline: z.string().optional(),
    stage: z.string().optional(),
    storyYear: z.union([z.number(), z.string()]).optional(),
    lock: z.string().optional(),
    episodes: z.array(z.string().min(1)).optional(),
    cast: z.array(z.string().min(1)).optional(),
    gate: z.string().min(1).optional(),
  })).optional(),
  /** 시리즈 잇기. 다음 시리즈(to)로 넘어갈 때 intro 를 쓴다. from 은 결말(ends)을 고르는 회차 id. */
  chains: z.array(z.object({
    id: z.string().min(1), intro: z.string().optional(), from: z.string().min(1).optional(), to: z.string().min(1), ends: z.array(z.string().min(1)).optional(),
  })).optional(),
  epilogue: z.object({
    era: z.string().optional(),
    opening: z.string().optional(),
    close: z.string().optional(),
    finale: z.string().optional(),
    series: z.string().optional(),
  }).optional(),
});

export type Rating = z.infer<typeof RatingSchema>;
export type ChatProviderId = z.infer<typeof ProviderIdSchema>;
export type ProviderId = z.infer<typeof AccountProviderIdSchema>;
type ParsedManifest = z.infer<typeof PackManifestSchema>;
export type PackManifest = Omit<ParsedManifest, 'market' | 'language'> & Partial<Pick<ParsedManifest, 'market' | 'language'>>;
export type Character = z.infer<typeof CharacterSchema>;
export type LoreEntry = z.infer<typeof LoreEntrySchema>;
export type StateVar = z.infer<typeof StateVarSchema>;
export type Episode = z.infer<typeof EpisodeSchema>;
export type Story = z.infer<typeof StorySchema>;
export type Arc = z.infer<typeof ArcSchema>;
export type Evolution = z.infer<typeof EvolutionSchema>;
export type EvolutionAxis = z.infer<typeof EvolutionAxisSchema>;
export type EvolutionStage = z.infer<typeof EvolutionStageSchema>;
export type Relation = z.infer<typeof RelationSchema>;
export type Bond = z.infer<typeof BondSchema>;
export type Scene = z.infer<typeof SceneSchema>;
export type ImageBookEntry = z.infer<typeof ImageBookEntrySchema>;
export type Item = z.infer<typeof ItemSchema>;
export type CharacterTrait = z.infer<typeof CharacterTraitSchema>;
export type CharacterProfile = z.infer<typeof CharacterProfileSchema>;
export type CharacterLeave = z.infer<typeof CharacterLeaveSchema>;
export type CharacterIntimacy = z.infer<typeof CharacterIntimacySchema>;

export interface Pack {
  manifest: PackManifest;
  privateDraft?: 'created' | 'unverified';
  characters: Character[];
  lore: LoreEntry[];
  story?: Story;
  /** 이미지북. 없으면 대화 중 그림을 띄우지 않는다. */
  images?: ImageBookEntry[];
  /** manifest.about 이 가리키는 소개 문서(Markdown) 본문. 설치된 팩을 읽을 때만 채운다. */
  aboutText?: string;
  /** manifest.detailHtml 이 가리키는 상세 HTML 원문(정화 전). 설치된 팩을 읽을 때만 채운다. 그릴 때는 sanitizeDetailHtml 을 거친다. */
  detailHtml?: string;
}
