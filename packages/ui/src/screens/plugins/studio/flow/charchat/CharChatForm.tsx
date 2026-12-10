import type { Pack } from '@opencharacter/core/studio';
import { useState } from 'react';
import { t, useI18n } from '../../../../../i18n/index.ts';
import type { FlowNode } from '../../state/flow-graph.ts';
import { NodeAsk } from '../node-form/NodeAsk.tsx';
import { applyCharchatField, charchatFields, expressionSet, type CharchatField, type CharchatFieldKey, type Expression } from './charchat.ts';
import { AssetImg } from '../../../../../parts/AssetImg.tsx';
import './charchat.css';

export interface CharChatFormProps {
  readonly pack: Pack;
  /** A chat graph node (cast, greeting, stage, variable, expressions or memory). */
  readonly node: FlowNode;
  /** Gets the whole pack with the edit applied; the owner saves it through the editor. */
  readonly onPack: (next: Pack) => void;
  /** Turns a pack image path into a URL the screen can load. */
  readonly image: (path: string) => string;
  /** Asks the connected model to change this node only. Without it the ask box is hidden. */
  readonly onAsk?: (text: string) => void;
  /** Label of the model that answers. */
  readonly model?: string;
  readonly busy?: boolean;
  /** The last AI change to this node is not judged yet: keep and undo show. */
  readonly fresh?: boolean;
  readonly onKeep?: () => void;
  readonly onUndo?: () => void;
  /** The onboarding tour's "ask" step rings this form's ask box (data-tour="ask"). */
  readonly tour?: boolean;
}

function fieldLabel(key: CharchatFieldKey): string {
  switch (key) {
    case 'persona': return t('plugins-studio.v5FieldSummary');
    case 'speech': return t('plugins-studio.v5FieldSpeech');
    case 'greeting': return t('plugins-studio.v5FieldGreeting');
    case 'text': return t('plugins-studio.v5FieldStageSpeech');
    case 'condition': return t('plugins-studio.v5FieldAdvance');
  }
}

function exprLabel(expr: Expression): string {
  switch (expr) {
    case 'calm': return t('plugins-studio.v5ExprCalm');
    case 'smile': return t('plugins-studio.v5ExprSmile');
    case 'sad': return t('plugins-studio.v5ExprSad');
    case 'angry': return t('plugins-studio.v5ExprAngry');
    case 'shy': return t('plugins-studio.v5ExprShy');
    case 'surprise': return t('plugins-studio.v5ExprSurprise');
  }
}

interface FieldProps { readonly field: CharchatField; readonly onCommit: (key: CharchatFieldKey, value: string) => void }

/** Edits locally and saves on blur, so typing does not write the pack on every key. */
function Field({ field, onCommit }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = 'charchat-' + field.key;
  return (
    <div className="oc-charchat__field">
      <label className="oc-charchat__label" htmlFor={id}>{fieldLabel(field.key)}</label>
      <textarea
        id={id}
        className="oc-charchat__text"
        data-field={field.key}
        rows={field.key === 'condition' ? 1 : 3}
        value={draft ?? field.value}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null && draft !== field.value) onCommit(field.key, draft); setDraft(null); }}
      />
    </div>
  );
}

/** Node form body for the character chat graph: greeting saves to character.greeting, stages to arcs (text and range). */
export function CharChatForm({ pack, node, onPack, image, onAsk, model = '', busy = false, fresh = false, onKeep, onUndo, tour = false }: CharChatFormProps) {
  useI18n();
  const commit = (key: CharchatFieldKey, value: string) => {
    const next = applyCharchatField(pack, node.ref, key, value);
    if (next !== pack) onPack(next);
  };
  const ref = node.ref;
  const owner = ref.type === 'expressions' ? pack.characters.find(c => c.id === ref.id) : undefined;
  const faces = owner ? expressionSet(owner) : [];
  return (
    <div className="oc-charchat" data-studio="node-form" data-node={node.id} data-kind={node.kind} data-busy={busy ? '' : undefined}>
      {fresh ? (
        <div className="oc-sv5n-verdict oc-charchat__verdict" data-show="" data-studio="verdict">
          <button type="button" className="oc-sv5n-verdict__keep" data-studio="verdict-keep" onClick={onKeep}>{t('plugins-studio.keepChange')}</button>
          <button type="button" className="oc-sv5n-verdict__undo" data-studio="verdict-undo" onClick={onUndo}>{t('plugins-studio.v5Undo')}</button>
        </div>
      ) : null}
      {faces.length > 0 && (
        <div className="oc-charchat__faces">
          {faces.map(f => (
            <span key={f.expr} className="oc-charchat__face" data-studio="expr" data-expr={f.expr}>
              <AssetImg src={image(f.path)} alt="" />
              {exprLabel(f.expr)}
            </span>
          ))}
        </div>
      )}
      {charchatFields(pack, node).map(f => <Field key={node.id + ':' + f.key} field={f} onCommit={commit} />)}
      {onAsk ? <NodeAsk label={t('plugins-studio.v5AskItem')} model={model} busy={busy} onAsk={onAsk} tour={tour} /> : null}
    </div>
  );
}
