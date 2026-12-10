import type { Pack, PackSummary } from '@opencharacter/core/studio';

/** 비주얼 노벨 팩: 제작자가 manifest 에 format: 'vn' 을 적은 스토리. 표정 그림이 있어도 형식이 없으면 스토리 채팅이다. */
export function isVnPack(pack: Pack | undefined): boolean {
  return pack?.manifest.kind === 'story' && pack.manifest.format === 'vn';
}

/** 목록(요약)만 있을 때의 같은 판정. */
export function isVnSummary(summary: PackSummary | undefined): boolean {
  return summary?.kind === 'story' && summary.format === 'vn';
}
