import { describe, expect, test } from 'vitest';
import {
  changeFormat, changeGenre, countLabel, detectFormat, detectGenre, genreReason, tropeLabel, PRODUCTION_FIELDS, PRODUCTION_FORMATS, productionBrief, productionDefaults, setCount, suggestProduction,
} from './production.ts';

describe('형식 기본값', () => {
  test('캐릭터챗: 인물 1, 시작 세트 3, 예시 4, 표지 1 + 표정 6 + 첫 장면 1, 첫인사 800~1500자, 관계·소리 없음', () => {
    const spec = productionDefaults('character', 'romance');
    expect(spec.counts).toMatchObject({ characters: 1, units: 3, examples: 4, cover: 1, expressions: 6, sceneImages: 1, bgm: 0 });
    expect(spec.greetingLength).toEqual({ min: 800, max: 1500 });
    expect(spec).toMatchObject({ imageSource: 'ai', relations: 'none', voice: false });
  });
  test('스토리챗: 인물 3, 에피소드 3, 장소 3, 에피소드 CG 3, 호감 1축, BGM 1', () => {
    const spec = productionDefaults('story', 'fantasy');
    expect(spec.counts).toMatchObject({ characters: 3, units: 3, places: 3, cover: 1, expressions: 6, sceneImages: 3, bgm: 1 });
    expect(spec).toMatchObject({ relations: 'affection', voice: false });
    expect(spec.greetingLength).toBeUndefined();
  });
  test('비주얼 노벨: 공략 대상 1, 챕터 3, 선택 3, 엔딩 2, 배경 3, 챕터 CG 3, BGM 2, 호감·경멸 2축, 음성', () => {
    const spec = productionDefaults('vn', 'romance');
    expect(spec.counts).toMatchObject({ characters: 1, units: 3, choicesPerUnit: 3, endings: 2, expressions: 6, backgrounds: 3, sceneImages: 3, bgm: 2 });
    expect(spec).toMatchObject({ relations: 'affection-contempt', voice: true });
  });
  test('기본값은 형식의 범위 안이다', () => {
    for (const format of PRODUCTION_FORMATS) {
      const spec = productionDefaults(format, 'other');
      for (const field of PRODUCTION_FIELDS[format]) {
        expect(spec.counts[field.key]).toBeGreaterThanOrEqual(field.min);
        expect(spec.counts[field.key]).toBeLessThanOrEqual(field.max);
      }
    }
  });
});

describe('문장에서 형식·장르 찾기', () => {
  test.each([
    ['츤데레 라이벌 미연시', 'vn'], ['비주얼 노벨로 만들어 줘', 'vn'], ['a galge about a club', 'vn'], ['10화짜리 웹소설 스토리', 'story'], ['우편배달부 캐릭터', undefined],
  ])('%s → %s', (text, format) => { expect(detectFormat(text)).toBe(format); });
  test.each([
    ['BL 오피스물', 'bl'], ['악역 영애 로판', 'romance-fantasy'], ['던전 헌터 판타지', 'fantasy'], ['힐링 일상', 'slice-of-life'], ['짝사랑 로맨스', 'romance'], ['a stable table', 'other'], ['우편배달부', 'other'],
  ])('%s → %s', (text, genre) => { expect(detectGenre(text)).toBe(genre); });
  test('형식을 정해 두면 문장보다 우선한다', () => {
    expect(suggestProduction({ text: '미연시 느낌', workKind: 'character' }).format).toBe('character');
    expect(suggestProduction({ text: '츤데레 미연시' })).toMatchObject({ format: 'vn', genre: 'romance' });
    expect(suggestProduction({ text: '캐릭터', genre: 'bl' }).genre).toBe('bl');
  });
});

describe('고치기', () => {
  test('숫자는 형식 범위로 자르고, 형식에 없는 항목은 바꾸지 않는다', () => {
    const spec = productionDefaults('character', 'romance');
    expect(setCount(spec, 'expressions', 99).counts.expressions).toBe(6);
    expect(setCount(spec, 'units', 0).counts.units).toBe(1);
    expect(setCount(spec, 'endings', 4)).toBe(spec);
    expect(setCount(spec, 'examples', Number.NaN)).toBe(spec);
  });
  test('형식을 바꾸면 숫자는 새 기본값, 장르 제안·이미지 받는 법은 그대로', () => {
    const spec = { ...changeGenre(productionDefaults('character', 'romance'), 'fantasy'), imageSource: 'upload' as const };
    const vn = changeFormat(spec, 'vn');
    expect(vn.counts.choicesPerUnit).toBe(3);
    expect(vn).toMatchObject({ genre: 'fantasy', imageSource: 'upload', opening: 'status' });
  });
  test('장르를 바꾸면 제안만 바뀐다', () => {
    const spec = setCount(productionDefaults('story', 'romance'), 'units', 5);
    const bl = changeGenre(spec, 'bl');
    expect(bl.counts.units).toBe(5);
    expect(bl.tropes).toContain('obsession');
  });
});

describe('기획 요청에 붙는 글', () => {
  test('한국어: 형식·숫자·이미지 받는 법·관계·소리·장르 제안이 다 들어간다', () => {
    const brief = productionBrief(productionDefaults('vn', 'romance'), 'ko');
    expect(brief).toContain('비주얼 노벨');
    expect(brief).toContain('챕터당 선택 3');
    expect(brief).toContain('엔딩 2');
    expect(brief).toContain('AI 로 생성한다');
    expect(brief).toContain('경멸');
    expect(brief).toContain('BGM 2');
    expect(brief).toContain('혐관');
  });
  test('캐릭터챗은 첫인사 길이, 영어는 영어 문구', () => {
    expect(productionBrief(productionDefaults('character', 'other'), 'ko')).toContain('800~1500자');
    const en = productionBrief(productionDefaults('character', 'other'), 'en');
    expect(en).toContain('Character chat');
    expect(en).not.toMatch(/[가-힣]/u);
    expect(productionBrief(productionDefaults('story', 'bl'), 'zh-CN')).not.toMatch(/[가-힣]/u);
    expect(productionBrief(productionDefaults('story', 'bl'), 'ja')).toContain('ストーリーチャット');
  });
  test('엠 대시·엔 대시를 쓰지 않는다', () => {
    for (const format of PRODUCTION_FORMATS) for (const locale of ['ko', 'en', 'ja']) {
      expect(productionBrief(productionDefaults(format, 'romance-fantasy'), locale)).not.toMatch(/[\u2013\u2014\u2015]/u);
    }
  });
});

describe('중국어', () => {
  test('간체·번체 화면은 항목 이름·장르 근거·설정 글을 그 언어로 쓴다', () => {
    const spec = productionDefaults('vn', 'romance');
    expect(countLabel('units', 'vn', 'zh-CN')).toBe('章节');
    expect(countLabel('units', 'vn', 'zh-TW')).toBe('章節');
    expect(tropeLabel('tsundere', 'zh-TW')).toBe('傲嬌');
    expect(genreReason('bl', 'zh-CN')).toContain('9.5');
    expect(productionBrief(spec, 'zh-CN')).toContain('[制作设置 · 作者已确认]');
    expect(productionBrief(spec, 'zh-TW')).toContain('[製作設定 · 作者已確認]');
    expect(productionBrief(spec, 'zh-TW')).not.toMatch(/[A-Za-z]{4,}/);
    // 번체 글에 간체 글자가 섞이지 않는다.
    expect(productionBrief(spec, 'zh-TW')).not.toMatch(/[数获写词设图为说对开关场节结择变声启时]/);
  });
});
