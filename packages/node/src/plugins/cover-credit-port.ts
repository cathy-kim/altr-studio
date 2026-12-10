import type { CoverFormat } from '@opencharacter/core/studio';
import type { CoverImage } from '../refs/import.ts';

/**
 * 크레딧을 내고 서버에서 표지를 그리는 길(포트). 구현은 비공개 본 앱이 넣는다.
 * 넣지 않은 빌드는 표지를 로컬 생성(Codex 이미지)으로만 그린다.
 */
export interface CoverCreditPort {
  model?: string;
  priceMilliwon: number;
  generate(prompt: string, refs: CoverImage[], format: CoverFormat, signal: AbortSignal, holdId: string): Promise<string>;
}
