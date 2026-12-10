import { t, useI18n } from '../../../../i18n/index.ts';
import { Cover } from '../../../../parts/Cover.tsx';
import { SafeHtml } from '../../../../parts/SafeHtml.tsx';
import type { ReaderPreviewProps } from '../../../../product-slots.tsx';

/**
 * 상세 페이지 탭의 HTML 간이 미리보기(공개 Studio). 표지·이름·작가·한 줄 소개 아래에 정화한 상세 설명을 그린다.
 * 구역 짚기는 본 앱과 같다. 서재 상세의 머리·탭(첫 장면·댓글)은 본 앱이 ProductSlots.ReaderPreview 로 끼운다.
 */
export function SimpleReaderPreview({ pack, html, assetUrl, picked, onPick }: ReaderPreviewProps) {
  useI18n();
  const cover = pack.manifest.cover ? assetUrl(pack.manifest.cover) : undefined;
  const lead = pack.manifest.tagline?.trim().split(/\r?\n/)[0];
  return <div className="oc-sv5-page__reader" data-studio="page-simple">
    <header className="mx-auto flex w-full max-w-[1000px] items-start gap-4 px-4 pt-6 md:px-8">
      <div className="w-24 shrink-0 md:w-32"><Cover {...(cover ? { src: cover } : {})} title={pack.manifest.name} ratio="3/4" className="rounded-lg border border-line" /></div>
      <div className="grid min-w-0 gap-1">
        <h1 className="text-2xl font-bold">{pack.manifest.name}</h1>
        <p className="text-sm text-text-2">{pack.manifest.creator}</p>
        {lead ? <p className="text-sm">{lead}</p> : null}
      </div>
    </header>
    <div className="mx-auto grid w-full max-w-[1000px] gap-6 px-4 pt-4 pb-8 md:px-8">
      {html.trim()
        ? <SafeHtml html={html} assetUrl={assetUrl} label={t('plugins-studio.v5TabPage')} onPickSection={onPick} picked={picked} />
        : <p className="oc-sv5-page__empty" data-studio="page-empty">{t('plugins-studio.v5PageEmpty')}</p>}
    </div>
  </div>;
}
