import { t } from '../../i18n/index.ts';
import type { Pack } from '@opencharacter/core/studio';

/** 출판 창의 '올리기 전 검사'가 경고로 보여 주는 항목. 작업 화면 상단의 경고 수도 같은 목록을 센다. */
export function publishWarnings(pack: Pack): { id: string; text: string }[] {
  return (pack.story?.episodes ?? []).filter(e => e.goal.trim().length < 10)
    .map(e => ({ id: e.id, text: e.title + t('plugins-editor.needsALongerDescription') }));
}
