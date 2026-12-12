// 팩 장르(manifest.genres)의 화면 이름과 옛 태그 표기 → 장르 id 대응. 목록 자체(PACK_GENRES)는 @brnd-corp/altr-pack 이 정본이다.
// 화면 이름은 앱 Story 장르 칩과 같은 문구다.
import { PACK_GENRES, isPackGenre, type Locale, type PackGenre } from '@brnd-corp/altr-pack';

export const PACK_GENRE_LABELS: Readonly<Record<PackGenre, Readonly<Record<Locale, string>>>> = {
  simulation: { ko: '시뮬레이션', en: 'Simulation', ja: 'シミュレーション', 'zh-CN': '模拟', 'zh-TW': '模擬' },
  romance: { ko: '로맨스', en: 'Romance', ja: 'ロマンス', 'zh-CN': '恋爱', 'zh-TW': '戀愛' },
  gl: { ko: 'GL', en: 'GL', ja: 'GL', 'zh-CN': 'GL', 'zh-TW': 'GL' },
  roleplay: { ko: '1:1 롤플레잉', en: '1:1 Roleplay', ja: '1:1 ロールプレイ', 'zh-CN': '1:1 角色扮演', 'zh-TW': '1:1 角色扮演' },
  scifiFantasy: { ko: 'SF/판타지', en: 'Sci-fi/Fantasy', ja: 'SF/ファンタジー', 'zh-CN': '科幻/奇幻', 'zh-TW': '科幻/奇幻' },
  rofan: { ko: '로판', en: 'Romance fantasy', ja: 'ロマンスファンタジー', 'zh-CN': '浪漫奇幻', 'zh-TW': '浪漫奇幻' },
  sliceOfLife: { ko: '일상/현대', en: 'Slice of life', ja: '日常/現代', 'zh-CN': '日常/现代', 'zh-TW': '日常/現代' },
  martialArts: { ko: '무협', en: 'Martial arts', ja: '武侠', 'zh-CN': '武侠', 'zh-TW': '武俠' },
  period: { ko: '시대', en: 'Historical', ja: '時代', 'zh-CN': '古代', 'zh-TW': '古代' },
  bl: { ko: 'BL', en: 'BL', ja: 'BL', 'zh-CN': 'BL', 'zh-TW': 'BL' },
  fanfic: { ko: '2차 창작', en: 'Fan fiction', ja: '二次創作', 'zh-CN': '二次创作', 'zh-TW': '二次創作' },
  utility: { ko: '유틸리티', en: 'Utility', ja: 'ユーティリティ', 'zh-CN': '工具', 'zh-TW': '工具' },
  other: { ko: '기타', en: 'Other', ja: 'その他', 'zh-CN': '其他', 'zh-TW': '其他' },
};

export function packGenreLabel(genre: PackGenre, locale: Locale): string {
  return PACK_GENRE_LABELS[genre][locale];
}

/**
 * 장르 필드 전 팩이 장르를 태그에 적던 표기. 화면 이름(다섯 언어)에 더해 운영 태그에서 본 표기를 둔다
 * (앱 Story 장르 칩이 읽는 별칭과 같은 값).
 */
const LEGACY_TAGS: Readonly<Partial<Record<PackGenre, readonly string[]>>> = {
  romance: ['현대로맨스', '현대 로맨스'],
  rofan: ['로맨스판타지', '로맨스 판타지', 'romantasy', 'romance fantasy', 'ロマファン'],
  scifiFantasy: ['sf', 'sci-fi', 'fantasy', '판타지', '다크판타지', '다크 판타지', 'ファンタジー'],
  sliceOfLife: ['일상', '현대', 'slice of life', 'daily life', '日常'],
  roleplay: ['롤플레잉', 'roleplay', 'role-play', 'ロールプレイ'],
  martialArts: ['martial arts', 'wuxia'],
  period: ['시대극', '동양풍', 'historical', 'period'],
  gl: ['백합', 'yuri', '百合'],
  bl: ['boys love', 'ボーイズラブ'],
  fanfic: ['2차창작', 'fanfic', 'fan fiction'],
};

const norm = (text: string): string => text.normalize('NFKC').trim().toLowerCase();

let tagIndex: Map<string, PackGenre> | undefined;
function index(): Map<string, PackGenre> {
  if (tagIndex) return tagIndex;
  const map = new Map<string, PackGenre>();
  for (const genre of PACK_GENRES) {
    map.set(norm(genre), genre);
    for (const label of Object.values(PACK_GENRE_LABELS[genre])) map.set(norm(label), genre);
    for (const tag of LEGACY_TAGS[genre] ?? []) map.set(norm(tag), genre);
  }
  tagIndex = map;
  return map;
}

/** 장르 id 또는 옛 태그 표기(다섯 언어 화면 이름 포함)가 가리키는 장르. 장르가 아닌 값(츤데레 같은 트로프)은 undefined. */
export function packGenreOf(value: string): PackGenre | undefined {
  return isPackGenre(value) ? value : index().get(norm(value));
}

/**
 * 목록 한 줄(서버 요약)이 장르 조건 query 에 드는지. query 는 장르 id 도, 옛 태그 표기('로맨스')도 받는다.
 * genres 가 있는 팩은 genres 만 본다(트로프 tags 는 장르가 아니다). genres 가 없는 팩(장르 필드 전)은 옛 동작대로
 * tags 에 query 와 같은 값이 있으면 들고, query 가 장르를 가리키면 같은 장르로 읽히는 태그 표기도 든다.
 */
export function packListingMatchesGenre(item: { genres?: readonly string[]; tags?: readonly string[] }, query: string): boolean {
  const genre = packGenreOf(query);
  if (Array.isArray(item.genres)) return genre !== undefined && item.genres.includes(genre);
  const tags = item.tags ?? [];
  return tags.includes(query) || (genre !== undefined && tags.some(tag => packGenreOf(tag) === genre));
}
