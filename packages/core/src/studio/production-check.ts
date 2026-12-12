/**
 * 만든 결과를 제작 설정 카드와 대조한다. 카드 숫자는 생성 지시로만 전달되므로, 만든 직후 실제 팩의 수를 세어
 * 다른 곳을 알려 준다(고치는 일은 작가가 채팅으로 한다).
 */
import type { Pack } from '@brnd-corp/altr-pack';
import {
  IMAGE_SOURCES, PRODUCTION_FIELDS, PRODUCTION_FORMATS, PRODUCTION_GENRES, type ProductionCountKey, type ProductionSpec,
} from './production.ts';

/** 카드 숫자와 만든 결과가 다른 항목 하나. */
export interface ProductionGap {
  readonly key: ProductionCountKey;
  readonly expected: number;
  readonly actual: number;
}

/** 갈림 장면(다음이 둘 이상)이 가리키는 회차를 엔딩으로 센다. Studio 첫 턴 요약과 같은 판정이다. */
function endingIds(pack: Pack): Set<string> {
  const story = pack.story;
  const targets = new Set((story?.scenes ?? []).filter(s => (s.next?.length ?? 0) >= 2).flatMap(s => s.next ?? []));
  return new Set((story?.episodes ?? []).filter(e => e.sceneId && targets.has(e.sceneId)).map(e => e.id));
}

/** 팩에서 셀 수 있는 글 항목의 실제 수. 이미지·소리·선택 수는 세지 않는다(작가가 나중에 채우거나 런타임이 정한다). */
function actualCounts(pack: Pack, spec: ProductionSpec): Partial<Record<ProductionCountKey, number>> {
  const lead = pack.characters[0];
  if (spec.format === 'character') {
    return {
      characters: pack.characters.length,
      units: lead ? 1 + (lead.alternateGreetings?.length ?? 0) : 0,
      examples: lead?.examples.length ?? 0,
    };
  }
  const episodes = pack.story?.episodes ?? [];
  const endings = endingIds(pack);
  return {
    characters: pack.characters.length,
    units: episodes.length - endings.size,
    ...(spec.format === 'vn' ? { endings: endings.size } : { places: pack.story?.places?.length ?? 0 }),
  };
}

/** 카드 숫자와 다른 항목. 카드 순서대로, 같으면 빈 목록. */
export function productionGaps(spec: ProductionSpec, pack: Pack): ProductionGap[] {
  const actual = actualCounts(pack, spec);
  return PRODUCTION_FIELDS[spec.format].flatMap(({ key }) => {
    const got = actual[key];
    return got === undefined || got === spec.counts[key] ? [] : [{ key, expected: spec.counts[key], actual: got }];
  });
}

const RELATIONS = ['none', 'affection', 'affection-contempt'];
const SPEECH = ['haeche', 'haeyoche', 'hapsyoche'];
const ADDRESS = ['name', 'nim', 'neo', 'dangsin'];
const OPENING = ['image', 'status', 'narration'];

/** 저장된 값(기기 저장소의 JSON)이 제작 설정인지 본다. 깨지거나 옛 모양이면 믿지 않는다. */
export function isProductionSpec(value: unknown): value is ProductionSpec {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const format = v.format as ProductionSpec['format'];
  if (!PRODUCTION_FORMATS.includes(format)) return false;
  if (!PRODUCTION_GENRES.includes(v.genre as ProductionSpec['genre'])) return false;
  if (!IMAGE_SOURCES.includes(v.imageSource as ProductionSpec['imageSource'])) return false;
  if (typeof v.voice !== 'boolean' || !RELATIONS.includes(v.relations as string)) return false;
  if (!SPEECH.includes(v.speech as string) || !ADDRESS.includes(v.address as string) || !OPENING.includes(v.opening as string)) return false;
  if (!Array.isArray(v.tropes) || !v.tropes.every(x => typeof x === 'string')) return false;
  const counts = v.counts as Record<string, unknown> | undefined;
  if (typeof counts !== 'object' || counts === null) return false;
  return PRODUCTION_FIELDS[format].every(f => typeof counts[f.key] === 'number');
}
