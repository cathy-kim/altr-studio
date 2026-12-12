import type { Rating } from '@brnd-corp/altr-pack';
import type { Locale, Market } from '../locale/settings.ts';
import type { PluginPrice } from '@brnd-corp/altr-plugin-api';

/** 보관함 목록에 쓰는 팩 요약. 경로는 이 기기의 절대 경로다. */
export interface PackSummary {
  market?: Market;
  language?: Locale;
  id: string;
  name: string;
  kind: 'character' | 'story';
  /** 이야기 화면 형식(manifest.format). 'vn' 이면 비주얼 노벨이다. */
  format?: 'vn';
  rating: Rating;
  tagline?: string;
  catalogPrice?: PluginPrice;
  tags: string[];
  coverPath?: string;
  characters: Array<{ id: string; name: string; portraitPath?: string }>;
  /** 이미지북. 라벨 → 그림 경로. 팩 밖을 가리키거나 파일이 없는 항목은 빠진다. */
  images?: Array<{ label: string; path: string }>;
  /** 직접 만들었거나 가져온 팩. 서명 검증 키가 생기기 전(3단계)에는 모든 팩이 로컬이다. */
  local: boolean;
}
