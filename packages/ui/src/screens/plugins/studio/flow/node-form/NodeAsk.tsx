import { useState, type KeyboardEvent } from 'react';
import { t, useI18n } from '../../../../../i18n/index.ts';
import { FormIcon } from './FormIcon.tsx';
import './node-form.css';

const sending = (e: KeyboardEvent) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing;

export interface NodeAskProps {
  /** Placeholder and accessible name, such as "How should I fix this episode?". */
  readonly label: string;
  /** Label of the model that answers, such as the connected provider. */
  readonly model: string;
  readonly busy: boolean;
  readonly onAsk: (text: string) => void;
  /** The onboarding tour rings this box (data-tour="ask"). */
  readonly tour?: boolean;
}

/** The box under a node form that asks the connected model to change this node only. */
export function NodeAsk({ label, model, busy, onAsk, tour = false }: NodeAskProps) {
  useI18n();
  const [ask, setAsk] = useState('');
  const ready = ask.trim().length > 0 && !busy;
  const send = () => {
    const text = ask.trim();
    if (!text || busy) return;
    setAsk('');
    onAsk(text);
  };
  return <div className="oc-sv5n-ask" data-studio="node-ask" data-tour={tour ? 'ask' : undefined}>
    <input value={ask} onChange={e => setAsk(e.target.value)} aria-label={label}
      placeholder={busy ? t('plugins-studio.v5Fixing') : label}
      onKeyDown={e => { if (!sending(e)) return; e.preventDefault(); send(); }} />
    <div className="oc-sv5n-ask__bar">
      <FormIcon name="refresh" size={14} strokeWidth={1.75} />
      <span className="oc-sv5n-ask__model">{model}</span>
      <button type="button" className="oc-sv5n-send" data-studio="node-ask-send" data-ready={ready ? '' : undefined} disabled={!ready}
        aria-label={t('plugins-studio.v5Send')} title={t('plugins-studio.v5Send')} onClick={send}><FormIcon name="up" size={14} strokeWidth={2.2} /></button>
    </div>
  </div>;
}
