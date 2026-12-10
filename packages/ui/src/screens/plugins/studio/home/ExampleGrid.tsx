import { t } from '../../../../i18n/index.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { HomeIcon } from './HomeIcons.tsx';
import { EXAMPLE_FILTERS, exampleMeta, filterExamples, kindIcon, kindLabel, type ExampleFilter, type HomeExample } from './home-model.ts';

interface ExampleGridProps {
  readonly examples: readonly HomeExample[];
  readonly filter: ExampleFilter;
  readonly onFilter: (filter: ExampleFilter) => void;
  readonly onFollow: (example: HomeExample) => void;
}

/** Kind chips and the example grid under the composer; a card's image follows the example. */
export function ExampleGrid({ examples, filter, onFilter, onFollow }: ExampleGridProps) {
  if (!examples.length) return null;
  const shown = filterExamples(examples, filter);
  return <>
    <div className="oc-sv5h-cats" role="radiogroup" aria-label={t('plugins-studio.v5CatAll')}>
      {EXAMPLE_FILTERS.map(f => <button key={f} type="button" role="radio" aria-checked={filter === f} className="oc-sv5h-cat" data-studio="home-cat" data-kind={f}
        data-on={filter === f || undefined} onClick={() => onFilter(f)}>
        <HomeIcon name={f === 'all' ? 'layers' : kindIcon(f)} size={14} />{f === 'all' ? t('plugins-studio.v5CatAll') : kindLabel(f)}
      </button>)}
    </div>
    <ul className="oc-sv5h-grid">
      {shown.map(example => <li key={example.id} className="oc-sv5h-ex" data-studio="home-example" data-kind={example.kind} data-example={example.id}>
        <button type="button" className="oc-sv5h-ex__img" data-studio="home-follow" aria-label={t('plugins-studio.v5FollowFrom', { title: example.title })} onClick={() => onFollow(example)}>
          {example.image ? <AssetImg src={example.image} alt="" style={example.imagePosition ? { objectPosition: example.imagePosition } : undefined} /> : <i aria-hidden="true">{example.title.slice(0, 1)}</i>}
          <span className="oc-sv5h-ex__shade" aria-hidden="true" />
          <span className="oc-sv5h-ex__go" aria-hidden="true"><HomeIcon name="repeat-2" size={14} strokeWidth={2} />{t('plugins-studio.v5FollowMake')}</span>
        </button>
        <div className="oc-sv5h-ex__meta"><b>{example.title}</b><span>{exampleMeta(example)}</span></div>
      </li>)}
    </ul>
  </>;
}
