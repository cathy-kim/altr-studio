import { useI18n } from '../../i18n/index.ts';
import { useEffect, useState } from 'react';
import { useStudio } from '../../studio-context.ts';
import { PROVIDER_LABELS } from '../../labels.ts';

export interface StudioSidebarSummary {
  /** 사이드바 크레딧 줄의 오른쪽 글. 잔액을 읽으면 잔액, 못 읽으면 '확인'. */
  credit: string;
  /** 사이드바 연결 줄의 오른쪽 글. 연결된 서비스 이름, 아직 모르면 '연결 목록'. */
  connected: string;
}

/**
 * 사이드바 크레딧·연결 줄이 보일 실제 값. `refreshKey` 가 바뀌면(모달을 닫은 뒤) 다시 읽는다.
 * 지갑이나 연결을 읽지 못하면 값을 지어내지 않고 이전 문구('확인'·'연결 목록')를 그대로 둔다.
 */
export function useStudioSidebarSummary(refreshKey: unknown): StudioSidebarSummary {
  const { t, locale } = useI18n();
  const { engine, pluginApi } = useStudio();
  const [credit, setCredit] = useState(t('plugins-studio.confirm'));
  const [connected, setConnected] = useState(t('plugins-studio.connections'));
  useEffect(() => {
    let live = true;
    void pluginApi?.wallet?.().then(wallet => { if (live) setCredit(!wallet.localOnly && Number.isFinite(wallet.balance) ? wallet.balance.toLocaleString(locale) : t('plugins-studio.confirm')); }).catch(() => { if (live) setCredit(t('plugins-studio.confirm')); });
    void engine.connections().then(rows => {
      if (!live) return;
      const names = rows.filter(row => row.connected).map(row => PROVIDER_LABELS[row.id]);
      setConnected(names.length ? names.join(', ') : t('plugins-studio.disconnected'));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [engine, pluginApi, refreshKey, locale, t]);
  return { credit, connected };
}
