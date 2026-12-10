import type { Pack } from '@opencharacter/core/studio';
import { useEffect, useRef, useState } from 'react';
import { formatNumber, t, useI18n } from '../../../../i18n/index.ts';
import { useProductSlots } from '../../../../product-slots.tsx';
import { SimpleReaderPreview } from './SimpleReaderPreview.tsx';
import { useDismiss } from '../chat/useDismiss.ts';
import { WorkIcon } from '../work/WorkIcons.tsx';
import { codeLines } from './code-view.ts';
import './page.css';

/** 상세 설명의 한 판: 채팅이 만든 HTML 과 그 요청. 오래된 것부터. */
export interface DetailVersion {
  readonly html: string;
  readonly label: string;
}

export interface DetailPagePanelProps {
  readonly pack: Pack;
  /** 지금 저장된 상세 HTML(정화된 글). 없으면 빈 글. */
  readonly html: string;
  readonly assetUrl: (path: string) => string;
  /** 채팅이 상세 설명을 만드는 중. */
  readonly generating: boolean;
  /** 짚은 구역 id. */
  readonly picked: string | null;
  /** 구역을 누르면 채팅 입력창에 그 구역 칩을 붙인다. 없으면 짚을 수 없다(보기 전용). */
  readonly onPick?: ((section: { id: string; label: string }) => void) | undefined;
  readonly versions: readonly DetailVersion[];
  /** 이전 판으로 되돌린다. 없으면 목록만 보인다. */
  readonly onRestore?: ((html: string) => void) | undefined;
  /** 주소 칸에 보일 글(게시 주소, 없으면 작품 이름). */
  readonly address: string;
  /**
   * 900 미만: 독자 화면을 Story 작품 상세로 연다(예전 그대로). 없으면(넓은 폭) Studio 를 떠나지 않고 같은 탭에서 폰 폭 독자 화면을
   * 보인다.
   */
  readonly onOpenReader?: (() => void) | undefined;
}

type Mode = 'preview' | 'code';
type Width = 'desktop' | 'mobile';

/**
 * 상세 페이지 탭(Lovable 식 미리보기). 작가는 HTML 을 직접 쓰지 않는다: 채팅이 만든 상세 설명을 정화 경로로 보여 주고(본 앱은 독자 상세와 같은 머리·탭),
 * 코드는 읽기 전용으로만 보인다. 구역을 누르면 채팅에서 그 구역만 고칠 수 있게 칩을 붙인다. 판 목록에서 이전 판으로 되돌린다.
 */
export function DetailPagePanel(props: DetailPagePanelProps) {
  useI18n();
  const { pack, html, assetUrl, generating, picked, versions } = props;
  const [mode, setMode] = useState<Mode>('preview');
  const [width, setWidth] = useState<Width>('desktop');
  const [reload, setReload] = useState(0);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const pop = useRef<HTMLDivElement>(null);
  useDismiss(pop, open, () => setOpen(false));
  useEffect(() => { if (!copied) return; const h = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(h); }, [copied]);
  const current = versions.findLastIndex(v => v.html.trim() === html.trim());
  const copy = () => { void navigator.clipboard?.writeText(html).then(() => setCopied(true), () => undefined); };
  // 본 앱은 서재 상세와 같은 머리·탭(StudioReaderPreview)을 끼우고, 공개 Studio 는 HTML 간이 미리보기를 그린다.
  const Reader = useProductSlots().ReaderPreview ?? SimpleReaderPreview;

  return <div className="oc-sv5-page" data-studio="page" data-generating={generating || undefined}>
    <div className="oc-sv5-page__bar" role="toolbar" aria-label={t('plugins-studio.v5TabPage')}>
      <div className="oc-sv5-page__seg" role="group" aria-label={t('plugins-studio.v5TabPage')}>
        {(['preview', 'code'] as const).map(m => <button key={m} type="button" aria-pressed={mode === m} data-on={mode === m || undefined}
          data-studio={'page-mode-' + m} onClick={() => setMode(m)}>
          <WorkIcon name={m === 'preview' ? 'eye' : 'code'} size={15} />{t(m === 'preview' ? 'plugins-studio.v5PagePreviewMode' : 'plugins-studio.v5PageCodeMode')}
        </button>)}
      </div>
      <div className="oc-sv5-page__seg" role="group" aria-label={t('plugins-studio.v5PageDesktop')}>
        {(['desktop', 'mobile'] as const).map(w => <button key={w} type="button" aria-pressed={width === w} data-on={width === w || undefined}
          disabled={mode === 'code'} data-studio={'page-' + w} aria-label={t(w === 'desktop' ? 'plugins-studio.v5PageDesktop' : 'plugins-studio.v5PageMobile')}
          title={t(w === 'desktop' ? 'plugins-studio.v5PageDesktop' : 'plugins-studio.v5PageMobile')} onClick={() => setWidth(w)}>
          <WorkIcon name={w === 'desktop' ? 'monitor' : 'phone'} size={15} />
        </button>)}
      </div>
      <div className="oc-sv5-page__address" data-studio="page-address">
        {generating
          ? <><i className="oc-sv5c-spin" aria-hidden="true" /><span role="status">{t('plugins-studio.v5PageGenerating')}</span></>
          : <span role="status" className="oc-sv5-page__url">{props.address}</span>}
        <button type="button" className="oc-sv5-iconbtn" data-studio="page-refresh" aria-label={t('plugins-studio.v5PageRefresh')} title={t('plugins-studio.v5PageRefresh')}
          onClick={() => setReload(n => n + 1)}><WorkIcon name="refresh" size={15} /></button>
      </div>
      {versions.length > 0 ? <div className="oc-sv5-page__versions" ref={pop}>
        <button type="button" className="oc-sv5-page__btn" data-studio="page-versions" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <WorkIcon name="history" size={15} />{t('plugins-studio.v5PageVersion', { n: formatNumber((current >= 0 ? current : versions.length - 1) + 1) })}
        </button>
        {open ? <div className="oc-sv5-pop oc-sv5-page__pop" role="dialog" aria-label={t('plugins-studio.v5PageVersions')} data-studio="page-versions-pop">
          <p className="oc-sv5-pop__hint">{t('plugins-studio.v5PageVersions')}</p>
          {versions.map((v, i) => ({ v, i })).reverse().map(({ v, i }) => <div key={i} className="oc-sv5-page__vrow" data-studio="page-version" data-now={i === current || undefined}>
            <b>{t('plugins-studio.v5PageVersion', { n: formatNumber(i + 1) })}</b><span>{v.label || t('plugins-studio.v5PageVersionBase')}</span>
            {i === current
              ? <small>{t('plugins-studio.v5PageVersionNow')}</small>
              : props.onRestore ? <button type="button" data-studio="page-version-restore" disabled={generating} onClick={() => { setOpen(false); props.onRestore?.(v.html); }}>{t('plugins-studio.v5Undo')}</button> : null}
          </div>)}
        </div> : null}
      </div> : null}
      {props.onOpenReader
        ? <button type="button" className="oc-sv5-page__btn" data-studio="page-reader" onClick={props.onOpenReader}>
          <WorkIcon name="external" size={15} />{t('plugins-studio.v5PageReader')}
        </button>
        : <button type="button" className="oc-sv5-page__btn" data-studio="page-reader" aria-pressed={mode === 'preview' && width === 'mobile'}
          data-on={mode === 'preview' && width === 'mobile' || undefined} onClick={() => { setMode('preview'); setWidth('mobile'); }}>
          <WorkIcon name="phone" size={15} />{t('plugins-studio.v5PageReader')}
        </button>}
    </div>
    {generating ? <div className="oc-sv5-page__progress" role="progressbar" aria-label={t('plugins-studio.v5PageGenerating')} /> : null}
    {mode === 'code'
      ? <CodeView html={html} copied={copied} onCopy={copy} />
      : <section className="oc-sv5-page__stage" aria-label={t('plugins-studio.v5PagePreview')} data-studio="page-preview" data-width={width}>
        <div className="oc-sv5-page__frame" data-width={width} key={reload}>
          <Reader pack={pack} html={html} assetUrl={assetUrl} picked={picked} onPick={generating ? undefined : props.onPick} />
        </div>
      </section>}
  </div>;
}

function CodeView({ html, copied, onCopy }: { html: string; copied: boolean; onCopy: () => void }) {
  const lines = codeLines(html);
  return <section className="oc-sv5-page__code" aria-label={t('plugins-studio.v5PageCodeMode')} data-studio="page-code">
    <div className="oc-sv5-page__codebar">
      <span>{t('plugins-studio.v5PageReadOnly')}</span>
      <button type="button" className="oc-sv5-page__btn" data-studio="page-copy" disabled={!html} onClick={onCopy}>
        <WorkIcon name="copy" size={14} />{copied ? t('plugins-studio.v5PageCopied') : t('plugins-studio.v5PageCopy')}
      </button>
    </div>
    <ol className="oc-sv5-page__lines" data-studio="page-code-lines">
      {lines.map((parts, i) => <li key={i}>{parts.map((p, j) => p.kind === 'text' ? p.text : <span key={j} data-tok={p.kind}>{p.text}</span>)}</li>)}
    </ol>
    <p className="oc-sv5-page__safe"><WorkIcon name="shield" size={14} />{t('plugins-studio.v5PageSafeNote')}</p>
  </section>;
}
