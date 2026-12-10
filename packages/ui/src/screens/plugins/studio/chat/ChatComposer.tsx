import { useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../../../../i18n/index.ts';
import { mentionQuery, slashQuery } from '../state/chat-turns.ts';
import {
  THINK_DEPTHS, compactTokens, dropMentionQuery, matchCommands, matchMentions, usagePercent,
  type ContextChip, type ContextUsage, type ProviderOption, type SlashCommand, type ThinkDepth,
} from './chat-model.ts';
import { ChatIcon } from './ChatIcons.tsx';
import { useDismiss } from './useDismiss.ts';

const DEPTH_LABEL: Record<ThinkDepth, string> = { fast: 'plugins-studio.v5DepthFast', normal: 'plugins-studio.v5DepthNormal', deep: 'plugins-studio.v5DepthDeep' };
const RING = 2 * Math.PI * 7;

export interface ComposerModel {
  readonly providers: readonly ProviderOption[];
  readonly provider: string;
  readonly onProvider: (id: string) => void;
  readonly usage?: ContextUsage;
  readonly onAttach?: () => void;
}

interface ChatComposerProps extends ComposerModel {
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly onSend: () => void;
  readonly onStop: () => void;
  readonly running: boolean;
  readonly placeholder: string;
  readonly chips: readonly ContextChip[];
  readonly onDropChip: (key: string) => void;
  readonly tags: readonly string[];
  readonly onAddTag: (tag: string) => void;
  readonly onDropTag: (tag: string) => void;
  readonly mentions: readonly string[];
  readonly commands: readonly SlashCommand[];
  readonly plan: boolean;
  readonly onPlan: (on: boolean) => void;
  readonly depth: ThinkDepth;
  readonly onDepth: (depth: ThinkDepth) => void;
}

function providerLabel(provider: string, providers: readonly ProviderOption[]) {
  const found = providers.find(p => p.id === provider);
  if (!found) return { name: t('plugins-studio.v5Model'), sub: '' };
  return { name: found.name, sub: t('plugins-studio.v5MySubscription') };
}

/** The composer: context chips, the text box, slash and mention popovers, the + menu, the context ring and the model chip. */
export function ChatComposer(props: ChatComposerProps) {
  const { text, onText, running, chips, tags, mentions, plan, provider, providers, usage } = props;
  const [menu, setMenu] = useState<'plus' | 'model' | null>(null);
  const [active, setActive] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useDismiss(root, menu !== null, () => setMenu(null));

  const sq = slashQuery(text);
  const mq = mentionQuery(text);
  const popOpen = closedFor !== text;
  const commands = popOpen && sq !== null ? matchCommands(props.commands, sq) : [];
  const found = popOpen && mq !== null && sq === null ? matchMentions(mentions, mq) : [];
  const listLength = commands.length || found.length;
  const type = (value: string) => { onText(value); setActive(0); };
  const focus = () => box.current?.focus();
  const pickCommand = (c: SlashCommand) => {
    if (c.disabled) return;
    if (c.cmd === '/plan') { props.onPlan(!plan); type(''); } else type(c.cmd + ' ');
    focus();
  };
  const pickMention = (m: string) => { props.onAddTag(m); type(dropMentionQuery(text)); focus(); };
  const pickActive = () => {
    const c = commands[active];
    if (c) return pickCommand(c);
    const m = found[active];
    if (m) pickMention(m);
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (listLength > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : listLength - 1;
        setActive(i => (i + step) % listLength);
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); pickActive(); return; }
      if (e.key === 'Escape') { e.preventDefault(); setClosedFor(text); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); props.onSend(); }
  };
  const ready = text.trim().length > 0;
  const current = providerLabel(provider, providers);
  const pct = usagePercent(usage);

  return <div className="oc-sv5c-composer" ref={root}>
    {commands.length > 0 ? <div className="oc-sv5-pop oc-sv5c-pop--cmd" data-studio="slash-pop" role="listbox" aria-label={t('plugins-studio.v5CommandsSkills')}>
      {commands.map((c, i) => <button key={c.cmd} type="button" role="option" aria-selected={i === active} className="oc-sv5-pop__row" data-studio="slash-row"
        disabled={c.disabled} aria-disabled={c.disabled || undefined} onMouseDown={e => e.preventDefault()} onClick={() => pickCommand(c)}><span>{c.cmd}</span><small>{c.desc}</small></button>)}
      <p className="oc-sv5-pop__hint">{t('plugins-studio.v5SlashHint')}</p>
    </div> : null}
    {found.length > 0 ? <div className="oc-sv5-pop oc-sv5c-pop--cmd" data-studio="mention-pop" role="listbox" aria-label={t('plugins-studio.v5Mention')}>
      {found.map((m, i) => <button key={m} type="button" role="option" aria-selected={i === active} className="oc-sv5-pop__row" data-studio="mention-row"
        onMouseDown={e => e.preventDefault()} onClick={() => pickMention(m)}><span>{m}</span></button>)}
    </div> : null}
    {chips.length > 0 || tags.length > 0 ? <div className="oc-sv5c-chips">
      {chips.map(c => <button key={c.key} type="button" className="oc-sv5c-chip" data-studio="ctx-chip" data-key={c.key} title={t('plugins-studio.v5RemoveContext')}
        onClick={() => props.onDropChip(c.key)}><ChatIcon name="crosshair" size={12} strokeWidth={2} />{c.label}<ChatIcon name="x" size={12} strokeWidth={2} /></button>)}
      {tags.map(tag => <button key={tag} type="button" className="oc-sv5c-chip" data-studio="ctx-chip" data-tag={tag} title={t('plugins-studio.v5RemoveContext')}
        onClick={() => props.onDropTag(tag)}><ChatIcon name="at-sign" size={12} strokeWidth={2} />{tag}<ChatIcon name="x" size={12} strokeWidth={2} /></button>)}
    </div> : null}
    <textarea ref={box} value={text} data-studio="chat-input" aria-label={props.placeholder} placeholder={props.placeholder}
      onChange={e => type(e.target.value)} onKeyDown={onKey} />
    <div className="oc-sv5c-bar">
      <button type="button" className="oc-sv5-iconbtn oc-sv5c-plus" data-studio="ctx-add" aria-label={t('plugins-studio.v5AddContext')} title={t('plugins-studio.v5AddContext')}
        aria-expanded={menu === 'plus'} onClick={() => setMenu(menu === 'plus' ? null : 'plus')}><ChatIcon name="plus" size={16} /></button>
      {plan ? <button type="button" className="oc-sv5c-planchip" data-studio="plan-chip" onClick={() => props.onPlan(false)}>
        <ChatIcon name="list-checks" size={12} strokeWidth={2} />{t('plugins-studio.v5PlanMode')}<ChatIcon name="x" size={12} strokeWidth={2} />
      </button> : null}
      {usage ? <span className="oc-sv5c-ring" role="img" aria-label={t('plugins-studio.v5ContextUsage', { percent: pct, used: compactTokens(usage.used), limit: compactTokens(usage.limit) })}
        title={t('plugins-studio.v5ContextUsage', { percent: pct, used: compactTokens(usage.used), limit: compactTokens(usage.limit) }) + (usage.estimated ? ' · ' + t('plugins-studio.v5ContextEstimated') : '')}
        data-studio="context-ring" data-estimated={usage.estimated || undefined}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="7" data-on strokeDasharray={(Math.min(pct, 100) / 100) * RING + ' ' + RING} /></svg>
      </span> : <span className="oc-sv5c-bar__gap" />}
      <button type="button" className="oc-sv5c-model" data-studio="model-chip" aria-haspopup="menu" aria-expanded={menu === 'model'}
        onClick={() => setMenu(menu === 'model' ? null : 'model')}>
        <b>{current.name}</b>{current.sub}<ChatIcon name="chevron-down" size={12} strokeWidth={2} />
      </button>
      {running && !ready
        ? <button type="button" className="oc-sv5c-send" data-ready data-studio="stop" aria-label={t('plugins-studio.v5Stop')} title={t('plugins-studio.v5Stop')} onClick={props.onStop}>
          <i className="oc-sv5c-send__stop" aria-hidden="true" />
        </button>
        : <button type="button" className="oc-sv5c-send" data-ready={ready || undefined} data-studio="send" disabled={!ready}
          aria-label={running ? t('plugins-studio.v5Enqueue') : t('plugins-studio.v5Send')} title={running ? t('plugins-studio.v5Enqueue') : t('plugins-studio.v5Send')}
          onClick={props.onSend}><ChatIcon name="arrow-up" size={16} strokeWidth={2.2} /></button>}
    </div>
    {menu === 'plus' ? <div className="oc-sv5-pop oc-sv5c-pop--plus" data-studio="plus-pop" role="menu">
      {props.onAttach ? <button type="button" role="menuitem" className="oc-sv5-pop__row" data-studio="attach" onClick={() => { props.onAttach?.(); setMenu(null); }}>
        <span><ChatIcon name="paperclip" />{t('plugins-studio.v5AttachFile')}</span></button> : null}
      <button type="button" role="menuitem" className="oc-sv5-pop__row" data-studio="ref-settings" onClick={() => { props.onAddTag(t('plugins-studio.v5SettingsDoc')); setMenu(null); }}>
        <span><ChatIcon name="file-text" />{t('plugins-studio.v5RefSettingsDoc')}</span></button>
      <span className="oc-sv5c-rule" aria-hidden="true" />
      <button type="button" role="menuitemcheckbox" aria-checked={plan} className="oc-sv5-pop__row" data-studio="plan-toggle" onClick={() => { props.onPlan(!plan); setMenu(null); }}>
        <span><ChatIcon name="list-checks" />{t('plugins-studio.v5PlanMode')}</span>{plan ? <ChatIcon name="check" strokeWidth={2} /> : null}</button>
      <button type="button" role="menuitem" className="oc-sv5-pop__row" onClick={() => { type('/'); setMenu(null); focus(); }}>
        <span><ChatIcon name="terminal" />{t('plugins-studio.v5CommandsSkills')}</span><small>/</small></button>
      <button type="button" role="menuitem" className="oc-sv5-pop__row" onClick={() => { type(text && !/\s$/.test(text) ? text + ' @' : text + '@'); setMenu(null); focus(); }}>
        <span><ChatIcon name="at-sign" />{t('plugins-studio.v5Mention')}</span><small>@</small></button>
    </div> : null}
    {menu === 'model' ? <div className="oc-sv5-pop oc-sv5c-pop--model" data-studio="model-pop" role="menu" aria-label={t('plugins-studio.v5Model')}>
      {providers.map(p => <button key={p.id} type="button" role="menuitemradio" aria-checked={provider === p.id} className="oc-sv5-pop__row" data-studio="model-row" data-provider={p.id}
        onClick={() => { props.onProvider(p.id); setMenu(null); }}>
        <span>{p.name}</span><small>{t('plugins-studio.v5MySubscription')}</small>{provider === p.id ? <ChatIcon name="check" strokeWidth={2} /> : null}
      </button>)}
      <span className="oc-sv5c-rule" aria-hidden="true" />
      <p className="oc-sv5-pop__hint">{t('plugins-studio.v5ThinkDepth')}</p>
      <div className="oc-sv5c-seg" role="radiogroup" aria-label={t('plugins-studio.v5ThinkDepth')}>
        {THINK_DEPTHS.map(d => <button key={d} type="button" role="radio" aria-checked={d === props.depth} data-studio="depth" data-depth={d}
          data-on={d === props.depth || undefined} onClick={() => props.onDepth(d)}>{t(DEPTH_LABEL[d])}</button>)}
      </div>
    </div> : null}
  </div>;
}
