import { t } from '../../i18n/index.ts';
import type { PackSummary } from '@opencharacter/core/studio';

/** 사이드바 작품 줄 썸네일: 서재 표지와 같은 주소(이미 호스트가 읽을 수 있는 주소), 없으면 첫 인물 초상. */
export function packThumb(pack: PackSummary): string | undefined {
  return pack.coverPath ?? pack.characters.find(character => character.portraitPath)?.portraitPath;
}

/** 사이드바 작품 줄 상태. 실행 중 표시(`작업 중`)는 호출한 화면이 `working` 으로 알려 준다. */
export function packStatus(pack: PackSummary, working = false): string | undefined {
  return working ? t('plugins-studio.working') : pack.catalogPrice ? t('plugins-studio.onSaleStudioAgent') : pack.local ? t('plugins-studio.draft') : undefined;
}
