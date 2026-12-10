import { t, useI18n } from '../../../../i18n/index.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import './assets.css';

/** The six expressions a character chat keeps, in the order the mockup lays them out. */
export const EXPRESSIONS = ['calm', 'smile', 'surprise', 'shy', 'sad', 'angry'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

const EXPRESSION_LABEL: Record<Expression, string> = {
  calm: 'plugins-studio.v5ExprCalm',
  smile: 'plugins-studio.v5ExprSmile',
  surprise: 'plugins-studio.v5ExprSurprise',
  shy: 'plugins-studio.v5ExprShy',
  sad: 'plugins-studio.v5ExprSad',
  angry: 'plugins-studio.v5ExprAngry',
};

export interface AssetImage {
  readonly id: string;
  readonly src: string;
}

interface AssetsPanelProps {
  /** Expression pictures by name; present for a character chat (all six slots show, empty ones as placeholders). */
  readonly expressions?: Partial<Record<Expression, string>>;
  /** Every other picture of the work (scenes, cover, cast). */
  readonly images?: readonly AssetImage[];
}

/** The assets tab: the six named expressions of a character chat, then the rest of the pictures. */
export function AssetsPanel({ expressions, images = [] }: AssetsPanelProps) {
  useI18n();
  const exprTitle = t('plugins-studio.v5ExpressionsTitle', { count: EXPRESSIONS.length });
  return <div className="oc-sv5-assets" data-studio="assets">
    {expressions ? <section className="oc-sv5-assets__expr" aria-label={exprTitle}>
      <header className="oc-sv5-assets__head">
        <b>{exprTitle}</b>
        <span>{t('plugins-studio.v5ExpressionsSub')}</span>
      </header>
      <div className="oc-sv5-assets__grid oc-sv5-assets__grid--named">
        {EXPRESSIONS.map(name => {
          const src = expressions[name];
          return <figure key={name} className="oc-sv5-assets__cell" data-studio="expr" data-expr={name} data-empty={src ? undefined : true}>
            {src ? <AssetImg src={src} alt={t(EXPRESSION_LABEL[name])} /> : null}
            <figcaption className="oc-sv5-assets__tag">{t(EXPRESSION_LABEL[name])}</figcaption>
          </figure>;
        })}
      </div>
    </section> : null}
    {images.length ? <div className="oc-sv5-assets__grid">
      {images.map(image => <figure key={image.id} className="oc-sv5-assets__cell" data-studio="asset">
        <AssetImg src={image.src} alt="" />
      </figure>)}
    </div> : null}
    {/* 에셋 탭은 늘 보이므로 그림이 하나도 없으면 빈 상태를 보인다. */}
    {expressions || images.length ? null : <div className="oc-sv5-assets__empty" data-studio="assets-empty">
      <b>{t('plugins-studio.v5AssetsEmptyTitle')}</b>
      <span>{t('plugins-studio.v5AssetsEmptyBody')}</span>
    </div>}
  </div>;
}
