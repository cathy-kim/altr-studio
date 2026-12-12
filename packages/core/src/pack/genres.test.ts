import { describe, expect, test } from 'vitest';
import { LOCALES, MAX_PACK_GENRES, PACK_GENRES, PackManifestSchema } from '@brnd-corp/altr-pack';
import { PACK_GENRE_LABELS, packGenreLabel, packGenreOf, packListingMatchesGenre } from './genres.ts';

const valid = {
  id: 'seoha', version: '0.1.0', name: '책방', kind: 'character', creator: 'me',
  rating: 'all', price: 0, license: 'CC-BY-4.0',
};

// Story 장르 칩 줄(운영자가 확인한 장르 분류표와 같은 값·순서).
const CHIP_ROW = ['시뮬레이션', '로맨스', 'GL', '1:1 롤플레잉', 'SF/판타지', '로판', '일상/현대', '무협', '시대', 'BL', '2차 창작', '유틸리티', '기타'];

describe('장르 고정 목록', () => {
  test('Story 장르 칩 줄과 같은 13개를 같은 순서로 둔다', () => {
    expect(PACK_GENRES.map(genre => PACK_GENRE_LABELS[genre].ko)).toEqual(CHIP_ROW);
    expect(MAX_PACK_GENRES).toBe(2);
  });
  test('다섯 언어 화면 이름이 모두 있다', () => {
    for (const genre of PACK_GENRES) for (const locale of LOCALES) expect(packGenreLabel(genre, locale).trim()).not.toBe('');
    expect(packGenreLabel('rofan', 'en')).toBe('Romance fantasy');
    expect(packGenreLabel('martialArts', 'zh-TW')).toBe('武俠');
  });
  test('id·화면 이름·옛 태그 표기를 장르 id 로 읽고, 트로프는 장르가 아니다', () => {
    expect(packGenreOf('romance')).toBe('romance');
    expect(packGenreOf('로맨스')).toBe('romance');
    expect(packGenreOf(' Romance ')).toBe('romance');
    expect(packGenreOf('로맨스판타지')).toBe('rofan');
    expect(packGenreOf('SF/ファンタジー')).toBe('scifiFantasy');
    expect(packGenreOf('2차 창작')).toBe('fanfic');
    expect(packGenreOf('츤데레')).toBeUndefined();
    expect(packGenreOf('미스터리')).toBeUndefined();
  });
});

describe('manifest genres', () => {
  test('1~2개 목록 안 값을 받는다', () => {
    expect(PackManifestSchema.parse({ ...valid, genres: ['romance'] }).genres).toEqual(['romance']);
    expect(PackManifestSchema.parse({ ...valid, genres: ['rofan', 'fanfic'] }).genres).toEqual(['rofan', 'fanfic']);
  });
  test('필드가 없는 기존 팩은 그대로 읽히고 genres 가 생기지 않는다', () => {
    const parsed = PackManifestSchema.parse(valid);
    expect(parsed).not.toHaveProperty('genres');
    expect(parsed.tags).toEqual([]);
  });
  test.each([
    ['목록 밖 값', ['mystery']],
    ['화면 이름(id 가 아님)', ['로맨스']],
    ['중복', ['romance', 'romance']],
    ['3개 이상', ['romance', 'bl', 'gl']],
    ['빈 배열', []],
    ['문자열 하나', 'romance'],
  ])('%s 은 거절한다', (_label, genres) => {
    expect(PackManifestSchema.safeParse({ ...valid, genres }).success).toBe(false);
  });
  test('genres 를 모르는 옛 앱(필드 없는 스키마)도 genres 가 있는 팩을 읽는다', () => {
    const old = PackManifestSchema.omit({ genres: true });
    const parsed = old.safeParse({ ...valid, genres: ['romance', 'bl'] });
    expect(parsed.success).toBe(true);
    expect(parsed.data).not.toHaveProperty('genres');
  });
});

describe('목록 장르 조건', () => {
  test('genres 가 있으면 genres 만 본다(트로프 tags 는 보지 않는다)', () => {
    const item = { genres: ['romance'], tags: ['미스터리', 'BL'] };
    expect(packListingMatchesGenre(item, 'romance')).toBe(true);
    expect(packListingMatchesGenre(item, '로맨스')).toBe(true);
    expect(packListingMatchesGenre(item, 'bl')).toBe(false);
    expect(packListingMatchesGenre(item, '미스터리')).toBe(false);
  });
  test('genres 가 없으면 옛 동작대로 tags 에서 같은 값을 찾고, 장르 id 는 같은 장르 태그 표기로도 찾는다', () => {
    const old = { tags: ['미스터리', '로맨스'] };
    expect(packListingMatchesGenre(old, '미스터리')).toBe(true);
    expect(packListingMatchesGenre(old, '로맨스')).toBe(true);
    expect(packListingMatchesGenre(old, 'romance')).toBe(true);
    expect(packListingMatchesGenre(old, 'bl')).toBe(false);
    expect(packListingMatchesGenre({}, 'romance')).toBe(false);
  });
});
