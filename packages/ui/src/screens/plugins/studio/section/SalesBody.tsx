import { useEffect, useState } from 'react';
import type { AuthorSummary } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { useStudio } from '../../../../studio-context.ts';
import { errorText, RATING_LABELS } from '../../../../labels.ts';
import { AuthorRegister } from '../../AuthorRegister.tsx';
import { useProductSlots } from '../../../../product-slots.tsx';
import type { HomeWork } from '../home/home-model.ts';
import { AppScreen } from './AppScreen.tsx';
import { studioSectionRoute, type SalesTab } from './studio-route.ts';

/** 판매 요약·장부를 읽는 달(YYYY-MM). */
export const thisMonth = () => { const now = new Date(); return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'); };

interface SalesBodyProps {
  readonly tab: SalesTab;
  /** 게시한 작품 › {작품}, 또는 작품 파일 등록의 작품 등록 모드. */
  readonly packId?: string | undefined;
  readonly registerWork?: boolean | undefined;
  readonly works: readonly HomeWork[];
}

/**
 * Studio › 판매·정산 한 화면(옛 plugins/sales 화면을 합쳤다): 개요 · 게시한 작품 · 정산 · 작품 파일 등록.
 * 옛 사이드바 '판매·정산'(작품 등록)과 플러그인 메뉴 '판매 · 정산'(Studio 작업 화면)으로 갈라졌던 목적지를 여기 하나로 모은다.
 * 판매 지표·수익 칸·정산 장부는 본 앱이 ProductSlots.sale 로 끼운다. 없으면(공개 Studio) 무료 게시만: 작품 파일 등록과
 * 수익 칸 없는 게시한 작품 목록(StudioSection 이 탭도 그 둘로 줄인다).
 */
export function SalesBody({ tab, packId, registerWork, works }: SalesBodyProps) {
  useI18n();
  const { pluginApi, authorTools } = useStudio();
  const sale = useProductSlots().sale;
  if (!pluginApi?.authorSummary || !authorTools) {
    return <p className="oc-sv5s-muted" data-studio="sales-unavailable">{t(sale ? 'plugins-studio.v5SalesUnavailable' : 'plugins-studio.v5PublishUnavailable')}</p>;
  }
  if (tab === 'register') return <AppScreen><AuthorRegister key={packId ?? ''} tools={authorTools} packId={packId} registerWork={!!registerWork && !!packId} /></AppScreen>;
  if (tab === 'published' && packId) return <PublishedWork packId={packId} />;
  if (!sale) return <FreePublished works={works} />;
  if (tab === 'payouts') return <sale.SalesPayouts />;
  return <sale.SalesSummary tab={tab === 'published' ? 'published' : 'overview'} works={works} />;
}

/** 수익 칸이 없는 게시한 작품 목록(sale 조각이 없는 공개 Studio): 이름·연령과 바꾸기만. */
function FreePublished({ works }: { readonly works: readonly HomeWork[] }) {
  useI18n();
  const { pluginApi, store } = useStudio();
  const [published, setPublished] = useState<AuthorSummary['works']>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void pluginApi?.authorSummary?.(thisMonth()).then(data => { if (live) setPublished(data.works); }, (e: unknown) => { if (live) setError(errorText(e)); });
    return () => { live = false; };
  }, [pluginApi, attempt]);
  if (error) return <SalesRetry error={error} onRetry={() => { setError(''); setAttempt(n => n + 1); }} />;
  if (!published) return <p className="oc-sv5s-muted" role="status">{t('plugins-studio.v5PublishLoading')}</p>;
  const local = new Set(works.map(w => w.id));
  return <div className="oc-sv5s-stack" data-studio="sales-published">
    <p className="oc-sv5s-muted">{t('plugins-studio.v5PublishPublishedHint')}</p>
    {published.length ? <table className="oc-sv5s-table">
      <thead><tr>{[t('plugins-studio.v5PublishWork'), t('plugins-studio.v5PublishRating'), ''].map((label, i) => <th key={i} scope="col">{label}</th>)}</tr></thead>
      <tbody>{published.map(w => <tr key={w.id} data-studio="sales-work" data-work={w.id}>
        <th scope="row">{w.title}</th>
        <td>{(w.ageRating && RATING_LABELS[w.ageRating]) || t('plugins-studio.v5PublishGeneral')}</td>
        <td>{local.has(w.id) ? <button type="button" className="oc-sv5s-btn" data-studio="sales-edit"
          onClick={() => store.getState().navigate(studioSectionRoute('sales', 'published', { packId: w.id }))}>{t('plugins-studio.v5SalesEdit')}</button> : null}</td>
      </tr>)}</tbody>
    </table> : <p className="oc-sv5s-muted" data-studio="sales-published-empty">{t('plugins-studio.v5SalesPublishedEmpty')}</p>}
  </div>;
}

/** 게시한 작품 › {작품}: 게시 팝업 '정하기' 와 같은 칸(공개 범위·가격·사용 조건·라이선스·연령)을 Studio 안에서 바꾼다. */
function PublishedWork({ packId }: { readonly packId: string }) {
  const { authorTools, store } = useStudio();
  if (!authorTools) return null;
  return <div className="oc-sv5s-stack" data-studio="sales-published-work">
    <div><button type="button" className="oc-sv5s-btn" data-studio="sales-back" onClick={() => store.getState().navigate(studioSectionRoute('sales', 'published'))}>
      {t('plugins-studio.v5SalesBack')}</button></div>
    <AppScreen><AuthorRegister key={packId} tools={authorTools} packId={packId} frame /></AppScreen>
  </div>;
}

/** 읽기 실패 안내와 다시 시도(판매 요약·게시 목록 공용). */
export function SalesRetry({ error, onRetry }: { readonly error: string; readonly onRetry: () => void }) {
  return <div className="oc-sv5s-note"><p role="alert">{error}</p>
    <button type="button" className="oc-sv5s-btn" onClick={onRetry}>{t('plugins-studio.v5SalesRetry')}</button></div>;
}
