/**
 * 제작 설정(Studio 만들기 직전 카드). 형식마다 기본값이 있고, 장르에 따라 트로프·문체·호칭·첫 수를 제안한다.
 * 사용자가 카드에서 고치고 확인하면 productionBrief 가 기획 요청 글 뒤에 붙는다.
 * 기본값·제안은 인기 상위 작품과 하위 작품의 형식·문체 차이를 비교해 정했다.
 */

export type ProductionFormat = 'character' | 'story' | 'vn';
export const PRODUCTION_FORMATS: readonly ProductionFormat[] = ['character', 'story', 'vn'];
export type ProductionGenre = 'romance' | 'bl' | 'romance-fantasy' | 'fantasy' | 'slice-of-life' | 'other';
export const PRODUCTION_GENRES: readonly ProductionGenre[] = ['romance', 'bl', 'romance-fantasy', 'fantasy', 'slice-of-life', 'other'];
export type ImageSource = 'ai' | 'upload' | 'later';
export const IMAGE_SOURCES: readonly ImageSource[] = ['ai', 'upload', 'later'];
export type RelationAxes = 'none' | 'affection' | 'affection-contempt';
export type SpeechStyle = 'haeche' | 'haeyoche' | 'hapsyoche';
export type AddressTerm = 'name' | 'nim' | 'neo' | 'dangsin';
export type OpeningMove = 'image' | 'status' | 'narration';

/** 카드에서 숫자로 고치는 항목. 형식마다 쓰는 항목이 다르다(PRODUCTION_FIELDS). */
export type ProductionCountKey =
  | 'characters' | 'units' | 'examples' | 'choicesPerUnit' | 'endings' | 'places'
  | 'cover' | 'expressions' | 'sceneImages' | 'backgrounds' | 'bgm';

export interface ProductionSpec {
  readonly format: ProductionFormat;
  readonly genre: ProductionGenre;
  readonly counts: Readonly<Record<ProductionCountKey, number>>;
  readonly imageSource: ImageSource;
  readonly voice: boolean;
  readonly relations: RelationAxes;
  /** 첫인사 길이(자). 캐릭터챗만 쓴다. */
  readonly greetingLength?: { readonly min: number; readonly max: number };
  readonly tropes: readonly string[];
  readonly speech: SpeechStyle;
  readonly address: AddressTerm;
  readonly opening: OpeningMove;
}

export interface ProductionField { readonly key: ProductionCountKey; readonly min: number; readonly max: number }
const F = (key: ProductionCountKey, min: number, max: number): ProductionField => ({ key, min, max });

/** 형식마다 카드에 보이는 숫자 항목과 범위. 여기 없는 항목은 0 으로 둔다. */
export const PRODUCTION_FIELDS: Readonly<Record<ProductionFormat, readonly ProductionField[]>> = {
  character: [F('characters', 1, 6), F('units', 1, 10), F('examples', 0, 6), F('cover', 0, 1), F('expressions', 0, 6), F('sceneImages', 0, 10)],
  story: [F('characters', 1, 8), F('units', 1, 12), F('places', 1, 10), F('cover', 0, 1), F('expressions', 0, 6), F('sceneImages', 0, 12), F('bgm', 0, 4)],
  vn: [F('characters', 1, 6), F('units', 1, 12), F('choicesPerUnit', 1, 6), F('endings', 1, 6), F('cover', 0, 1), F('expressions', 0, 6), F('backgrounds', 0, 12), F('sceneImages', 0, 12), F('bgm', 0, 4)],
};

const ZERO: Record<ProductionCountKey, number> = {
  characters: 0, units: 0, examples: 0, choicesPerUnit: 0, endings: 0, places: 0, cover: 0, expressions: 0, sceneImages: 0, backgrounds: 0, bgm: 0,
};

type FormatDefaults = Pick<ProductionSpec, 'counts' | 'voice' | 'relations' | 'greetingLength'>;
/** 형식 기본값. units 는 캐릭터챗의 시작 세트, 스토리챗의 에피소드, 비주얼 노벨의 챕터다. sceneImages 는 첫 장면 그림 또는 에피소드·챕터 CG 수다. */
export const FORMAT_DEFAULTS: Readonly<Record<ProductionFormat, FormatDefaults>> = {
  character: { counts: { ...ZERO, characters: 1, units: 3, examples: 4, cover: 1, expressions: 6, sceneImages: 1 },
    voice: false, relations: 'none', greetingLength: { min: 800, max: 1500 } },
  story: { counts: { ...ZERO, characters: 3, units: 3, places: 3, cover: 1, expressions: 6, sceneImages: 3, bgm: 1 },
    voice: false, relations: 'affection' },
  vn: { counts: { ...ZERO, characters: 1, units: 3, choicesPerUnit: 3, endings: 2, cover: 1, expressions: 6, backgrounds: 3, sceneImages: 3, bgm: 2 },
    voice: true, relations: 'affection-contempt' },
};

type Localized = Readonly<{ ko: string; en: string; ja: string; 'zh-CN': string; 'zh-TW': string }>;
interface GenreSuggestion {
  readonly tropes: readonly string[];
  readonly speech: SpeechStyle;
  readonly address: AddressTerm;
  readonly opening: OpeningMove;
  readonly reason: Localized;
}

/** 장르 제안. 근거는 한국어 캐릭터챗 상위 10% 대 하위 50%의 비율 차(무료 채팅 반응, 인과 아님). */
export const GENRE_SUGGESTIONS: Readonly<Record<ProductionGenre, GenreSuggestion>> = {
  romance: { tropes: ['enemies-to-lovers', 'older-partner', 'obsession'], speech: 'haeche', address: 'name', opening: 'image', reason: {
    ko: '로맨스 상위작에 혐관 2.7배, 연상 2.5배가 많고 반말이 78%입니다.',
    en: 'Top romance works carry enemies-to-lovers 2.7x and older partners 2.5x more often, and 78% use casual speech.',
    ja: '恋愛の上位作では犬猿から恋が2.7倍、年上が2.5倍多く、78%がタメ口です。', 'zh-CN': '恋爱类头部作品中,欢喜冤家多 2.7 倍,年上多 2.5 倍,78% 用随意口吻。', 'zh-TW': '戀愛類頭部作品中,歡喜冤家多 2.7 倍,年上多 2.5 倍,78% 用隨意口吻。' } },
  bl: { tropes: ['obsession', 'enemies-to-lovers', 'redemption'], speech: 'haeche', address: 'name', opening: 'status', reason: {
    ko: 'BL 은 상위작 비중 16%로 하위작의 9.5배입니다.',
    en: 'BL is 16% of top works, 9.5x its share in the rest.',
    ja: 'BLは上位作の16%で、下位作の9.5倍です。', 'zh-CN': 'BL 占头部作品的 16%,是其余作品的 9.5 倍。', 'zh-TW': 'BL 占頭部作品的 16%,是其餘作品的 9.5 倍。' } },
  'romance-fantasy': { tropes: ['obsession', 'redemption', 'contract-marriage'], speech: 'haeche', address: 'nim', opening: 'image', reason: {
    ko: '로맨스 판타지는 상위작 비중이 2.5배이고, 호칭 "님"이 1.6배 많습니다.',
    en: 'Romance fantasy is 2.5x more common among top works, and honorific address is 1.6x more common.',
    ja: 'ロマンスファンタジーは上位作で2.5倍、敬称呼びが1.6倍多いです。', 'zh-CN': '浪漫奇幻在头部作品中多 2.5 倍,敬称多 1.6 倍。', 'zh-TW': '浪漫奇幻在頭部作品中多 2.5 倍,敬稱多 1.6 倍。' } },
  fantasy: { tropes: ['game-rpg', 'isekai', 'adventure'], speech: 'haeche', address: 'name', opening: 'status', reason: {
    ko: '상태창·괄호 메타로 여는 작품이 상위작에 6배 많습니다.',
    en: 'Openings with a status window or bracketed meta are 6x more common among top works.',
    ja: 'ステータス画面や括弧メタで始まる作品が上位作に6倍多いです。', 'zh-CN': '以状态栏或括号元信息开场的作品在头部作品中多 6 倍。', 'zh-TW': '以狀態欄或括號元資訊開場的作品在頭部作品中多 6 倍。' } },
  'slice-of-life': { tropes: ['childhood-friend', 'tsundere'], speech: 'haeche', address: 'name', opening: 'image', reason: {
    ko: '소꿉친구 1.2배, 츤데레 1.1배이고 힐링만으로는 약합니다.',
    en: 'Childhood friends (1.2x) and tsundere (1.1x) do well; healing alone is weak.',
    ja: '幼なじみ1.2倍、ツンデレ1.1倍で、癒やしだけでは弱めです。', 'zh-CN': '青梅竹马 1.2 倍、傲娇 1.1 倍,只有治愈偏弱。', 'zh-TW': '青梅竹馬 1.2 倍、傲嬌 1.1 倍,只有療癒偏弱。' } },
  other: { tropes: ['enemies-to-lovers', 'tsundere'], speech: 'haeche', address: 'name', opening: 'image', reason: {
    ko: '장르가 흐린 작품은 0.22배로 크게 뒤집니다. 장르를 하나 정하기를 권합니다.',
    en: 'Works with no clear genre do 0.22x as well. Pick one genre.',
    ja: 'ジャンルが曖昧な作品は0.22倍と大きく劣ります。ジャンルを一つ決めましょう。', 'zh-CN': '类型模糊的作品只有 0.22 倍,明显落后。请选定一个类型。', 'zh-TW': '類型模糊的作品只有 0.22 倍,明顯落後。請選定一個類型。' } },
};

const TROPE_LABELS: Readonly<Record<string, Localized>> = {
  'enemies-to-lovers': { ko: '혐관', en: 'enemies to lovers', ja: '犬猿から恋', 'zh-CN': '欢喜冤家', 'zh-TW': '歡喜冤家' },
  'older-partner': { ko: '연상', en: 'older partner', ja: '年上', 'zh-CN': '年上', 'zh-TW': '年上' },
  obsession: { ko: '집착', en: 'obsession', ja: '執着', 'zh-CN': '执着', 'zh-TW': '執著' },
  redemption: { ko: '구원', en: 'redemption', ja: '救済', 'zh-CN': '救赎', 'zh-TW': '救贖' },
  'contract-marriage': { ko: '계약결혼', en: 'contract marriage', ja: '契約結婚', 'zh-CN': '契约婚姻', 'zh-TW': '契約婚姻' },
  'game-rpg': { ko: '게임·RPG', en: 'game / RPG', ja: 'ゲーム・RPG', 'zh-CN': '游戏·RPG', 'zh-TW': '遊戲·RPG' },
  isekai: { ko: '이세계·환생', en: 'isekai', ja: '異世界・転生', 'zh-CN': '异世界·转生', 'zh-TW': '異世界·轉生' },
  adventure: { ko: '모험', en: 'adventure', ja: '冒険', 'zh-CN': '冒险', 'zh-TW': '冒險' },
  'childhood-friend': { ko: '소꿉친구', en: 'childhood friend', ja: '幼なじみ', 'zh-CN': '青梅竹马', 'zh-TW': '青梅竹馬' },
  tsundere: { ko: '츤데레', en: 'tsundere', ja: 'ツンデレ', 'zh-CN': '傲娇', 'zh-TW': '傲嬌' },
};

/** 문장에서 형식을 찾는 말. 앞의 형식이 먼저 맞는다. */
const FORMAT_WORDS: readonly [ProductionFormat, readonly string[]][] = [
  ['vn', ['비주얼 노벨', '비주얼노벨', '미연시', '갈게', 'visual novel', 'galge', 'ビジュアルノベル', 'ノベルゲーム', 'ギャルゲ']],
  ['story', ['스토리', '에피소드', '웹소설', '연재', 'story', 'episode', 'ストーリー', 'エピソード']],
];
const GENRE_WORDS: readonly [ProductionGenre, readonly string[]][] = [
  ['bl', ['bl', '비엘', 'boys love', 'ボーイズラブ']],
  ['romance-fantasy', ['로판', '로맨스 판타지', '로맨스판타지', '영애', '황녀', '공작', 'romance fantasy', 'romantasy', '悪役令嬢', '令嬢']],
  ['fantasy', ['판타지', '마법', '던전', '헌터', '이세계', 'fantasy', 'magic', 'dungeon', 'isekai', 'ファンタジー', '魔法', '異世界']],
  ['slice-of-life', ['일상', '힐링', 'slice of life', 'cozy', '日常', '癒やし']],
  ['romance', ['로맨스', '연애', '짝사랑', '츤데레', '소꿉친구', 'romance', 'love', 'tsundere', '恋愛', 'ラブ', 'ツンデレ']],
];

function matches(text: string, word: string): boolean {
  // 영문 낱말은 낱말 경계로 본다(예: 'bl' 이 'table' 안에서 맞지 않게).
  if (/^[a-z ]+$/u.test(word)) return new RegExp('(?:^|[^a-z])' + word + '(?:$|[^a-z])', 'u').test(text);
  return text.includes(word);
}
const findIn = <T>(table: readonly [T, readonly string[]][], text: string): T | undefined => {
  const lower = text.toLowerCase();
  return table.find(([, words]) => words.some(word => matches(lower, word)))?.[0];
};

export const detectFormat = (text: string): ProductionFormat | undefined => findIn(FORMAT_WORDS, text);
export const detectGenre = (text: string): ProductionGenre => findIn(GENRE_WORDS, text) ?? 'other';

/** 형식과 장르의 기본 설정. */
export function productionDefaults(format: ProductionFormat, genre: ProductionGenre): ProductionSpec {
  const base = FORMAT_DEFAULTS[format];
  const suggestion = GENRE_SUGGESTIONS[genre];
  return {
    format, genre, counts: { ...base.counts }, imageSource: 'ai', voice: base.voice, relations: base.relations,
    ...(base.greetingLength ? { greetingLength: { ...base.greetingLength } } : {}),
    tropes: [...suggestion.tropes], speech: suggestion.speech, address: suggestion.address, opening: suggestion.opening,
  };
}

/**
 * 만들기 요청의 제작 설정 제안. workKind 가 정해져 있으면 그 형식, 아니면 문장에서 찾고 없으면 캐릭터챗.
 * genre 를 주면 그 장르, 아니면 문장에서 찾는다.
 */
export function suggestProduction({ text, workKind, genre }: { text: string; workKind?: ProductionFormat | undefined; genre?: ProductionGenre | undefined }): ProductionSpec {
  return productionDefaults(workKind ?? detectFormat(text) ?? 'character', genre ?? detectGenre(text));
}

/** 형식을 바꾼다: 숫자·관계·소리는 새 형식 기본값, 장르 제안과 이미지 받는 법은 그대로. */
export function changeFormat(spec: ProductionSpec, format: ProductionFormat): ProductionSpec {
  const next = productionDefaults(format, spec.genre);
  return { ...next, imageSource: spec.imageSource, tropes: spec.tropes, speech: spec.speech, address: spec.address, opening: spec.opening };
}

/** 장르를 바꾼다: 장르 제안만 새로 받고 숫자는 그대로. */
export function changeGenre(spec: ProductionSpec, genre: ProductionGenre): ProductionSpec {
  const suggestion = GENRE_SUGGESTIONS[genre];
  return { ...spec, genre, tropes: [...suggestion.tropes], speech: suggestion.speech, address: suggestion.address, opening: suggestion.opening };
}

/** 숫자 하나를 고친다. 형식이 쓰지 않는 항목이면 그대로, 범위 밖이면 자른다. */
export function setCount(spec: ProductionSpec, key: ProductionCountKey, value: number): ProductionSpec {
  const field = PRODUCTION_FIELDS[spec.format].find(f => f.key === key);
  if (!field || !Number.isFinite(value)) return spec;
  const clamped = Math.min(field.max, Math.max(field.min, Math.round(value)));
  return { ...spec, counts: { ...spec.counts, [key]: clamped } };
}

type Lang = keyof Localized;
const lang = (locale: string): Lang => (locale === 'ko' || locale === 'ja' || locale === 'zh-CN' || locale === 'zh-TW' ? locale : 'en');

export const tropeLabel = (slug: string, locale = 'ko'): string => TROPE_LABELS[slug]?.[lang(locale)] ?? slug;
export const genreReason = (genre: ProductionGenre, locale = 'ko'): string => GENRE_SUGGESTIONS[genre].reason[lang(locale)];

const WORDS = {
  ko: {
    head: '[제작 설정 · 사용자 확인]', format: { character: '캐릭터챗', story: '스토리챗', vn: '비주얼 노벨' },
    genre: { romance: '로맨스', bl: 'BL', 'romance-fantasy': '로맨스 판타지', fantasy: '판타지', 'slice-of-life': '일상', other: '기타' },
    source: { ai: 'AI 로 생성한다', upload: '작가가 직접 올린다', later: '나중에 채운다(자리만 둔다)' },
    speech: { haeche: '반말(해체)', haeyoche: '해요체', hapsyoche: '합쇼체' },
    address: { name: '이름', nim: '님', neo: '너', dangsin: '당신' },
    opening: { image: '그림으로 연다', status: '상태창·괄호 메타로 연다', narration: '서술로 연다' },
    relations: { none: '없음', affection: '인물별 호감(인물→나) 1축', 'affection-contempt': '호감(상대→나)·경멸(나→상대) 2축, 호감이 오르면 성 대신 이름으로 부른다' },
    count: { characters: '인물', units: { character: '시작 세트', story: '에피소드', vn: '챕터' }, examples: '예시 대화', choicesPerUnit: '챕터당 선택', endings: '엔딩',
      places: '장소', cover: '표지', expressions: '인물당 표정', sceneImages: { character: '첫 장면 그림', story: '에피소드 CG', vn: '챕터 CG' }, backgrounds: '배경', bgm: 'BGM' },
    line: { format: '형식', genre: '장르', amount: '분량', greeting: '첫인사 길이', images: '이미지', relations: '관계 변수', sound: '소리', suggest: '장르 제안',
      tropes: '트로프', speech: '문체', address: '호칭', voiceOn: '음성 켬(이름을 부르는 대사는 플레이 시작 때 만든다)', voiceOff: '음성 없음', chars: '자', none: '없음',
      follow: '위 설정을 지켜 만든다. 숫자는 정확히 맞추고, 이미지는 받는 방법에 따라 프롬프트나 빈 자리를 남긴다.' },
  },
  en: {
    head: '[Production settings, confirmed by the writer]', format: { character: 'Character chat', story: 'Story chat', vn: 'Visual novel' },
    genre: { romance: 'Romance', bl: 'BL', 'romance-fantasy': 'Romance fantasy', fantasy: 'Fantasy', 'slice-of-life': 'Slice of life', other: 'Other' },
    source: { ai: 'generate with AI', upload: 'the writer uploads them', later: 'fill in later (leave slots)' },
    speech: { haeche: 'casual', haeyoche: 'polite', hapsyoche: 'formal' },
    address: { name: 'by name', nim: 'honorific', neo: 'informal you', dangsin: 'formal you' },
    opening: { image: 'open with a picture', status: 'open with a status window or bracketed meta', narration: 'open with narration' },
    relations: { none: 'none', affection: 'one affection axis per character (character to me)', 'affection-contempt': 'two axes, affection (them to me) and contempt (me to them); as affection rises they switch from surname to first name' },
    count: { characters: 'characters', units: { character: 'opening sets', story: 'episodes', vn: 'chapters' }, examples: 'example exchanges', choicesPerUnit: 'choices per chapter', endings: 'endings',
      places: 'places', cover: 'cover', expressions: 'expressions per character', sceneImages: { character: 'first scene picture', story: 'episode CGs', vn: 'chapter CGs' }, backgrounds: 'backgrounds', bgm: 'BGM tracks' },
    line: { format: 'Format', genre: 'Genre', amount: 'Amount', greeting: 'Greeting length', images: 'Images', relations: 'Relationship variables', sound: 'Sound', suggest: 'Genre suggestions',
      tropes: 'tropes', speech: 'speech', address: 'address', voiceOn: 'voice on (lines that say the player name are made when play starts)', voiceOff: 'no voice', chars: 'characters', none: 'none',
      follow: 'Follow these settings. Match the numbers exactly; for images, write prompts or leave empty slots according to the source.' },
  },
  ja: {
    head: '[制作設定・作者確認済み]', format: { character: 'キャラチャット', story: 'ストーリーチャット', vn: 'ビジュアルノベル' },
    genre: { romance: '恋愛', bl: 'BL', 'romance-fantasy': 'ロマンスファンタジー', fantasy: 'ファンタジー', 'slice-of-life': '日常', other: 'その他' },
    source: { ai: 'AIで生成する', upload: '作者がアップロードする', later: 'あとで入れる(枠だけ置く)' },
    speech: { haeche: 'タメ口', haeyoche: 'です・ます', hapsyoche: '丁寧語' },
    address: { name: '名前', nim: '敬称', neo: 'お前・君', dangsin: 'あなた' },
    opening: { image: '絵で始める', status: 'ステータス画面・括弧メタで始める', narration: '地の文で始める' },
    relations: { none: 'なし', affection: '人物ごとの好感度(人物→自分)1軸', 'affection-contempt': '好感度(相手→自分)・軽蔑(自分→相手)の2軸、好感度が上がると名字ではなく名前で呼ぶ' },
    count: { characters: '人物', units: { character: '開始セット', story: 'エピソード', vn: 'チャプター' }, examples: '会話例', choicesPerUnit: 'チャプターごとの選択', endings: 'エンディング',
      places: '場所', cover: '表紙', expressions: '人物ごとの表情', sceneImages: { character: '最初の場面の絵', story: 'エピソードCG', vn: 'チャプターCG' }, backgrounds: '背景', bgm: 'BGM' },
    line: { format: '形式', genre: 'ジャンル', amount: '分量', greeting: '最初の挨拶の長さ', images: '画像', relations: '関係変数', sound: '音', suggest: 'ジャンルの提案',
      tropes: 'トロープ', speech: '文体', address: '呼び方', voiceOn: '音声あり(名前を呼ぶ台詞はプレイ開始時に作る)', voiceOff: '音声なし', chars: '字', none: 'なし',
      follow: 'この設定を守って作る。数は正確に合わせ、画像は入手方法に従ってプロンプトか空き枠を置く。' },
  },
  'zh-CN': {
    head: '[制作设置 · 作者已确认]', format: { character: '角色聊天', story: '故事聊天', vn: '视觉小说' },
    genre: { romance: '恋爱', bl: 'BL', 'romance-fantasy': '浪漫奇幻', fantasy: '奇幻', 'slice-of-life': '日常', other: '其他' },
    source: { ai: '用 AI 生成', upload: '作者自己上传', later: '之后再补(只留位置)' },
    speech: { haeche: '随意口吻', haeyoche: '礼貌口吻', hapsyoche: '正式口吻' },
    address: { name: '叫名字', nim: '敬称', neo: '你', dangsin: '您' },
    opening: { image: '以图片开场', status: '以状态栏或括号元信息开场', narration: '以叙述开场' },
    relations: { none: '无', affection: '每个角色一条好感(角色对我)', 'affection-contempt': '好感(对方对我)与轻蔑(我对对方)两条,好感上升后改用名字称呼' },
    count: { characters: '角色', units: { character: '开场组', story: '剧集', vn: '章节' }, examples: '示例对话', choicesPerUnit: '每章选项', endings: '结局',
      places: '地点', cover: '封面', expressions: '每个角色的表情', sceneImages: { character: '第一个场景图', story: '剧集 CG', vn: '章节 CG' }, backgrounds: '背景', bgm: 'BGM' },
    line: { format: '形式', genre: '类型', amount: '分量', greeting: '开场白长度', images: '图片', relations: '关系变量', sound: '声音', suggest: '类型建议',
      tropes: '桥段', speech: '口吻', address: '称呼', voiceOn: '开启语音(叫玩家名字的台词在开始游玩时生成)', voiceOff: '无语音', chars: '字', none: '无',
      follow: '按以上设置制作。数字要完全一致;图片按获取方式写提示词或留空位。' },
  },
  'zh-TW': {
    head: '[製作設定 · 作者已確認]', format: { character: '角色聊天', story: '故事聊天', vn: '視覺小說' },
    genre: { romance: '戀愛', bl: 'BL', 'romance-fantasy': '浪漫奇幻', fantasy: '奇幻', 'slice-of-life': '日常', other: '其他' },
    source: { ai: '用 AI 生成', upload: '作者自己上傳', later: '之後再補(只留位置)' },
    speech: { haeche: '隨意口吻', haeyoche: '禮貌口吻', hapsyoche: '正式口吻' },
    address: { name: '叫名字', nim: '敬稱', neo: '你', dangsin: '您' },
    opening: { image: '以圖片開場', status: '以狀態欄或括號元資訊開場', narration: '以敘述開場' },
    relations: { none: '無', affection: '每個角色一條好感(角色對我)', 'affection-contempt': '好感(對方對我)與輕蔑(我對對方)兩條,好感上升後改用名字稱呼' },
    count: { characters: '角色', units: { character: '開場組', story: '劇集', vn: '章節' }, examples: '範例對話', choicesPerUnit: '每章選項', endings: '結局',
      places: '地點', cover: '封面', expressions: '每個角色的表情', sceneImages: { character: '第一個場景圖', story: '劇集 CG', vn: '章節 CG' }, backgrounds: '背景', bgm: 'BGM' },
    line: { format: '形式', genre: '類型', amount: '分量', greeting: '開場白長度', images: '圖片', relations: '關係變數', sound: '聲音', suggest: '類型建議',
      tropes: '橋段', speech: '口吻', address: '稱呼', voiceOn: '開啟語音(叫玩家名字的台詞在開始遊玩時生成)', voiceOff: '無語音', chars: '字', none: '無',
      follow: '按以上設定製作。數字要完全一致;圖片按獲取方式寫提示詞或留空位。' },
  },
} as const;

/** 숫자 항목의 이름(형식에 따라 달라지는 units·sceneImages 포함). UI 도 이 이름을 쓴다. */
export function countLabel(key: ProductionCountKey, format: ProductionFormat, locale = 'ko'): string {
  const label = WORDS[lang(locale)].count[key];
  return typeof label === 'string' ? label : label[format];
}
export const formatLabel = (format: ProductionFormat, locale = 'ko'): string => WORDS[lang(locale)].format[format];
export const genreLabel = (genre: ProductionGenre, locale = 'ko'): string => WORDS[lang(locale)].genre[genre];
export const imageSourceLabel = (source: ImageSource, locale = 'ko'): string => WORDS[lang(locale)].source[source];
export const relationsLabel = (relations: RelationAxes, locale = 'ko'): string => WORDS[lang(locale)].relations[relations];
export const speechLabel = (speech: SpeechStyle, locale = 'ko'): string => WORDS[lang(locale)].speech[speech];
export const addressLabel = (address: AddressTerm, locale = 'ko'): string => WORDS[lang(locale)].address[address];
export const openingLabel = (opening: OpeningMove, locale = 'ko'): string => WORDS[lang(locale)].opening[opening];

const IMAGE_KEYS: readonly ProductionCountKey[] = ['cover', 'expressions', 'backgrounds', 'sceneImages'];

/** 기획 요청 글 뒤에 붙일 제작 설정. 사용자가 카드에서 확인한 값만 쓴다. */
export function productionBrief(spec: ProductionSpec, locale = 'ko'): string {
  const w = WORDS[lang(locale)];
  const fields = PRODUCTION_FIELDS[spec.format].map(f => f.key);
  const part = (key: ProductionCountKey) => countLabel(key, spec.format, locale) + ' ' + spec.counts[key];
  const amount = fields.filter(key => !IMAGE_KEYS.includes(key) && key !== 'bgm').map(part);
  const images = fields.filter(key => IMAGE_KEYS.includes(key)).map(part);
  const sound = [spec.counts.bgm > 0 ? countLabel('bgm', spec.format, locale) + ' ' + spec.counts.bgm : '', spec.voice ? w.line.voiceOn : w.line.voiceOff].filter(Boolean);
  const tropes = spec.tropes.map(slug => tropeLabel(slug, locale)).join(', ');
  return [
    w.head,
    `${w.line.format}: ${w.format[spec.format]} / ${w.line.genre}: ${w.genre[spec.genre]}`,
    `${w.line.amount}: ${amount.join(', ')}`,
    spec.greetingLength ? `${w.line.greeting}: ${spec.greetingLength.min}~${spec.greetingLength.max}${w.line.chars}` : '',
    `${w.line.images}: ${images.join(', ')} (${w.source[spec.imageSource]})`,
    `${w.line.relations}: ${w.relations[spec.relations]}`,
    `${w.line.sound}: ${sound.join(', ')}`,
    `${w.line.suggest}: ${w.line.tropes} ${tropes || w.line.none}; ${w.line.speech} ${w.speech[spec.speech]}; ${w.line.address} ${w.address[spec.address]}; ${w.opening[spec.opening]}`,
    w.line.follow,
  ].filter(Boolean).join('\n');
}
