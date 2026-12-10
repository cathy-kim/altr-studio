import { z } from 'zod';
import { STUDIO_TABS, type StudioLayout } from '../plugin/api.ts';

/** 작업 상태 하나에 둘 수 있는 노드·타일 수. */
export const MAX_STUDIO_LAYOUT_ITEMS = 2000;
/** 그리기 대상 하나에 남기는 그림 버전 수. 넘치면 오래된 것부터 목록에서 뺀다(그림 파일은 assets 에 남는다). */
export const MAX_STUDIO_IMAGE_VERSIONS = 40;
/** AI 플레이 한 번의 최대 턴 수. */
export const MAX_STUDIO_PLAY_TURNS = 40;

const layoutId = z.string().min(1).max(128);
const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const studioTab = z.enum(STUDIO_TABS);

/** 작업 상태의 모양. 데스크톱 파일 읽기와 원격 studioLayoutSet 이 같이 쓴다. */
export const StudioLayoutSchema = z.object({
  nodes: z.record(layoutId, z.object({ x: coordinate, y: coordinate }).strict())
    .refine(value => Object.keys(value).length <= MAX_STUDIO_LAYOUT_ITEMS, 'too many nodes'),
  canvas: z.record(layoutId, z.object({ dx: coordinate, dy: coordinate }).strict())
    .refine(value => Object.keys(value).length <= MAX_STUDIO_LAYOUT_ITEMS, 'too many tiles'),
  tabs: z.array(studioTab).max(12),
  active: studioTab.optional(),
  images: z.record(layoutId, z.object({
    versions: z.array(z.string().min(1).max(1024)).max(MAX_STUDIO_IMAGE_VERSIONS),
    chosen: z.string().min(1).max(1024).optional(),
  }).strict()).refine(value => Object.keys(value).length <= MAX_STUDIO_LAYOUT_ITEMS, 'too many images').optional(),
}).strict() satisfies z.ZodType<StudioLayout>;
