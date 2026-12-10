import { useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { t } from '../../../../i18n/index.ts';
import { type ProviderOption } from '../chat/chat-model.ts';
import { useDismiss } from '../chat/useDismiss.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import { HomeIcon } from './HomeIcons.tsx';
import { STUDIO_KINDS, draftKind, kindIcon, kindLabel, type HomeAttachment, type HomeDraft, type HomeWork, type KindChoice } from './home-model.ts';

export interface HomeComposerProps {
  readonly draft: HomeDraft;
  readonly onDraft: (next: HomeDraft) => void;
  readonly onSend: () => void;
  readonly busy: boolean;
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly providers: readonly ProviderOption[];
  readonly provider: string;
  readonly onProvider: (id: string) => void;
  readonly works: readonly HomeWork[];
  /** Opens a file picker; resolves the picked references (or nothing when cancelled). */
  readonly onReference?: () => Promise<readonly HomeAttachment[] | null | undefined>;
  /** Art styles the author can pick (from the example packs' scenes); empty disables the button. */
  readonly artStyles?: readonly string[];
  readonly onSkills?: () => void;
}

type Menu = 'kind' | 'model' | 'base' | 'style' | null;

function providerName(provider: string, providers: readonly ProviderOption[]) {
  const found = providers.find(p => p.id === provider);
  if (!found) return { name: t('plugins-studio.v5Model'), sub: '' };
  return { name: found.name, sub: t('plugins-studio.v5MySubscription') };
}

/** The big home input: kind, ask first, model and send under the text; references, art style, skills and the base work below it. */
export function HomeComposer(props: HomeComposerProps) {
  const { draft, onDraft, providers, provider, works } = props;
  const [menu, setMenu] = useState<Menu>(null);
  const [focus, setFocus] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, menu !== null, () => setMenu(null));
  const kind = draftKind(draft);
  const ready = draft.text.trim().length > 0 && !props.busy;
  const model = providerName(provider, providers);
  const base = works.find(w => w.id === draft.baseWorkId);
  const artStyles = props.artStyles ?? [];
  const toggle = (next: Exclude<Menu, null>) => setMenu(menu === next ? null : next);
  const pickKind = (next: KindChoice) => { onDraft({ ...draft, kind: next, from: null }); setMenu(null); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    if (ready) props.onSend();
  };
  const addReferences = async () => {
    const picked = await props.onReference?.();
    if (!picked?.length) return;
    const known = new Set(draft.references.map(r => r.id));
    onDraft({ ...draft, references: [...draft.references, ...picked.filter(r => !known.has(r.id))] });
  };

  return <div className="oc-sv5h-compose" ref={root}>
    <div className="oc-sv5h-big" data-focus={focus || undefined}>
      {draft.from || draft.references.length ? <div className="oc-sv5h-big__chips">
        {draft.from ? <button type="button" className="oc-sv5h-from" data-studio="home-from" title={t('plugins-studio.v5RemoveContext')}
          onClick={() => onDraft({ ...draft, from: null })}>
          {draft.from.image ? <AssetImg src={draft.from.image} alt="" /> : null}{t('plugins-studio.v5FollowFrom', { title: draft.from.title })}<HomeIcon name="x" size={12} strokeWidth={2} />
        </button> : null}
        {draft.references.map(r => <button key={r.id} type="button" className="oc-sv5h-from" data-studio="home-ref" title={t('plugins-studio.v5RemoveContext')}
          onClick={() => onDraft({ ...draft, references: draft.references.filter(x => x.id !== r.id) })}>
          <HomeIcon name="paperclip" size={12} strokeWidth={2} />{r.label}<HomeIcon name="x" size={12} strokeWidth={2} />
        </button>)}
      </div> : null}
      <textarea ref={props.inputRef} value={draft.text} data-studio="home-input" aria-label={t('plugins-studio.v5HomePlaceholder')}
        placeholder={t('plugins-studio.v5HomePlaceholder')} rows={3}
        onChange={e => onDraft({ ...draft, text: e.target.value })} onKeyDown={onKey} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} />
      <div className="oc-sv5h-big__bar">
        <button type="button" className="oc-sv5h-iconbtn" data-studio="home-attach" aria-label={t('plugins-studio.v5AttachFile')} title={t('plugins-studio.v5AttachFile')}
          disabled={!props.onReference} onClick={() => void addReferences()}><HomeIcon name="plus" /></button>
        <span className="oc-sv5h-anchor">
          <button type="button" className="oc-sv5h-pick oc-sv5h-pick--box" data-studio="home-kind" data-kind={kind} aria-haspopup="menu" aria-expanded={menu === 'kind'}
            onClick={() => toggle('kind')}><b>{kindLabel(kind)}</b><HomeIcon name="chevron-down" size={12} strokeWidth={2} /></button>
          {menu === 'kind' ? <div className="oc-sv5-pop oc-sv5h-pop" data-studio="home-kind-pop" role="menu">
            {(['auto', ...STUDIO_KINDS] as const).map(k => <button key={k} type="button" role="menuitemradio" aria-checked={kind === k} className="oc-sv5-pop__row"
              data-kind={k} onClick={() => pickKind(k)}>
              {k === 'auto' ? <HomeIcon name="layers" size={14} /> : <HomeIcon name={kindIcon(k)} size={14} />}<span>{kindLabel(k)}</span>
              {kind === k ? <HomeIcon name="check" size={14} strokeWidth={2} /> : null}
            </button>)}
          </div> : null}
        </span>
        <span className="oc-sv5h-gap" />
        <button type="button" className="oc-sv5h-pick" data-studio="home-ask-first" aria-pressed={draft.askFirst} data-on={draft.askFirst || undefined}
          onClick={() => onDraft({ ...draft, askFirst: !draft.askFirst })}><HomeIcon name="hand" size={14} />{t('plugins-studio.v5AskBeforeMaking')}</button>
        <span className="oc-sv5h-anchor">
          <button type="button" className="oc-sv5h-pick" data-studio="home-model" aria-haspopup="menu" aria-expanded={menu === 'model'} onClick={() => toggle('model')}>
            <b>{model.name}</b>{model.sub}<HomeIcon name="chevron-down" size={12} strokeWidth={2} />
          </button>
          {menu === 'model' ? <div className="oc-sv5-pop oc-sv5h-pop oc-sv5h-pop--end" data-studio="home-model-pop" role="menu" aria-label={t('plugins-studio.v5Model')}>
            {providers.map(p => <button key={p.id} type="button" role="menuitemradio" aria-checked={provider === p.id} className="oc-sv5-pop__row" data-studio="home-model-row"
              data-provider={p.id} onClick={() => { props.onProvider(p.id); setMenu(null); }}>
              <span>{p.name}</span><small>{t('plugins-studio.v5MySubscription')}</small>{provider === p.id ? <HomeIcon name="check" size={14} strokeWidth={2} /> : null}
            </button>)}
          </div> : null}
        </span>
        <button type="button" className="oc-sv5h-send" data-studio="home-send" data-ready={ready || undefined} disabled={!ready}
          aria-label={t('plugins-studio.v5Send')} title={t('plugins-studio.v5Send')} onClick={props.onSend}><HomeIcon name="arrow-up" size={16} strokeWidth={2.2} /></button>
      </div>
    </div>
    <div className="oc-sv5h-under">
      <button type="button" className="oc-sv5h-pick" data-studio="home-reference" disabled={!props.onReference} onClick={() => void addReferences()}>
        <HomeIcon name="paperclip" size={14} />{t('plugins-studio.v5Reference')}
      </button>
      <span className="oc-sv5h-anchor">
        <button type="button" className="oc-sv5h-pick" data-studio="home-art-style" aria-haspopup="menu" aria-expanded={menu === 'style'} data-on={draft.artStyle ? true : undefined}
          disabled={!artStyles.length} onClick={() => toggle('style')}>
          <HomeIcon name="image" size={14} />{draft.artStyle ?? t('plugins-studio.v5ArtStyle')}
        </button>
        {menu === 'style' ? <div className="oc-sv5-pop oc-sv5h-pop" data-studio="home-art-style-pop" role="menu" aria-label={t('plugins-studio.v5ArtStyle')}>
          <button type="button" role="menuitemradio" aria-checked={!draft.artStyle} className="oc-sv5-pop__row" onClick={() => { onDraft({ ...draft, artStyle: null }); setMenu(null); }}>
            <span>{t('plugins-studio.v5ArtStyleNone')}</span>{draft.artStyle ? null : <HomeIcon name="check" size={14} strokeWidth={2} />}
          </button>
          {artStyles.map(style => <button key={style} type="button" role="menuitemradio" aria-checked={draft.artStyle === style} className="oc-sv5-pop__row"
            data-studio="home-art-style-row" onClick={() => { onDraft({ ...draft, artStyle: style }); setMenu(null); }}>
            <span>{style}</span>{draft.artStyle === style ? <HomeIcon name="check" size={14} strokeWidth={2} /> : null}
          </button>)}
        </div> : null}
      </span>
      <button type="button" className="oc-sv5h-pick" data-studio="home-skills" disabled={!props.onSkills} onClick={props.onSkills}>
        <HomeIcon name="wrench" size={14} />{t('plugins-studio.v5Skills')}
      </button>
      <span className="oc-sv5h-anchor oc-sv5h-anchor--end">
        <button type="button" className="oc-sv5h-pick" data-studio="home-base-work" aria-haspopup="menu" aria-expanded={menu === 'base'} disabled={!works.length}
          onClick={() => toggle('base')}>{base ? base.title : t('plugins-studio.v5StartWithoutWork')}<HomeIcon name="chevron-down" size={12} strokeWidth={2} /></button>
        {menu === 'base' ? <div className="oc-sv5-pop oc-sv5h-pop oc-sv5h-pop--end" data-studio="home-base-pop" role="menu">
          <button type="button" role="menuitemradio" aria-checked={!base} className="oc-sv5-pop__row" onClick={() => { onDraft({ ...draft, baseWorkId: null }); setMenu(null); }}>
            <span>{t('plugins-studio.v5StartWithoutWork')}</span>{base ? null : <HomeIcon name="check" size={14} strokeWidth={2} />}
          </button>
          {works.map(w => <button key={w.id} type="button" role="menuitemradio" aria-checked={base?.id === w.id} className="oc-sv5-pop__row" data-work={w.id}
            onClick={() => { onDraft({ ...draft, baseWorkId: w.id }); setMenu(null); }}>
            <span>{w.title}</span>{base?.id === w.id ? <HomeIcon name="check" size={14} strokeWidth={2} /> : null}
          </button>)}
        </div> : null}
      </span>
    </div>
  </div>;
}
