import { useRef, useState, type KeyboardEvent } from 'react';
import { t, useI18n } from '../../../../../i18n/index.ts';
import type { FlowNode } from '../../state/flow-graph.ts';
import { askPlaceholderKey, fieldLabelKey, shownFields, type NodeFieldKey, type NodeFieldValues } from './fields.ts';
import { FormIcon } from './FormIcon.tsx';
import { NodeAsk } from './NodeAsk.tsx';
import { AssetImg } from '../../../../../parts/AssetImg.tsx';
import './node-form.css';

/** One expression picture on an expressions node. */
export interface NodeFace { readonly src: string; readonly name: string }

export interface NodeFormProps {
  readonly node: FlowNode;
  /** The node's texts. A field shows when the node kind carries it and the value is defined. */
  readonly values: NodeFieldValues;
  /** An edited field, sent once when the field loses focus with a changed value. */
  readonly onField: (key: NodeFieldKey, value: string) => void;
  /** Every picture version of this node, oldest first. */
  readonly images?: readonly string[];
  /** Index of the version the node uses now. */
  readonly version?: number;
  readonly onVersion?: (index: number) => void;
  /** Draws a new picture version with the connected provider. */
  readonly onRedraw?: () => void;
  /** A picture is being drawn: the picture shows the redraw veil. */
  readonly drawing?: boolean;
  /** Why the last drawing failed, as the provider said it. */
  readonly drawError?: string;
  readonly faces?: readonly NodeFace[];
  /** Asks the connected model to change this node only. */
  readonly onAsk: (text: string) => void;
  /** The model is changing this node: the picture shows a redraw veil and new asks wait. */
  readonly busy?: boolean;
  /** The last AI change to this node is not judged yet: the first field glows and offers keep and undo. */
  readonly fresh?: boolean;
  readonly onKeep?: () => void;
  readonly onUndo?: () => void;
  /** Label of the model that answers, such as the connected provider. */
  readonly model: string;
}

interface FieldProps {
  readonly label: string;
  readonly value: string;
  readonly fresh: boolean;
  readonly onCommit: (value: string) => void;
  readonly verdict?: { readonly onKeep?: () => void; readonly onUndo?: () => void };
}

/** One editable text. Keeps a draft while focused, follows the owner's value when it changes (an AI edit, an undo). */
function Field({ label, value, fresh, onCommit, verdict }: FieldProps) {
  const [draft, setDraft] = useState(value);
  const [base, setBase] = useState(value);
  const dropped = useRef(false);
  if (value !== base) {
    setBase(value);
    setDraft(value);
  }
  const commit = () => {
    // Escape drops the draft and blurs in the same tick, before the reset draft renders.
    if (dropped.current) {
      dropped.current = false;
      return;
    }
    if (draft !== value) onCommit(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    setDraft(value);
    dropped.current = true;
    e.currentTarget.blur();
  };
  return <div className="oc-sv5n-f" data-fresh={fresh ? '' : undefined}>
    <span className="oc-sv5n-f__label">
      {label}
      {verdict
        ? <span className="oc-sv5n-verdict" data-show={fresh ? '' : undefined} aria-hidden={!fresh}>
          <button type="button" className="oc-sv5n-verdict__keep" data-studio="verdict-keep" tabIndex={fresh ? 0 : -1} onClick={verdict.onKeep}>{t('plugins-studio.keepChange')}</button>
          <button type="button" className="oc-sv5n-verdict__undo" data-studio="verdict-undo" tabIndex={fresh ? 0 : -1} onClick={verdict.onUndo}>{t('plugins-studio.v5Undo')}</button>
        </span>
        : null}
    </span>
    <textarea className="oc-sv5n-f__text" aria-label={label} rows={1} value={draft}
      onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
  </div>;
}

interface ShotProps {
  readonly images: readonly string[];
  readonly version: number;
  readonly onVersion?: (index: number) => void;
  readonly onRedraw?: (() => void) | undefined;
  readonly busy: boolean;
}

/** The node's picture with the version stepper and the redraw veil. */
function Shot({ images, version, onVersion, onRedraw, busy }: ShotProps) {
  const at = Math.min(Math.max(0, version), images.length - 1);
  return <div className="oc-sv5n-shot" data-studio="node-shot" data-busy={busy ? '' : undefined}>
    {images.length > 0 ? <AssetImg src={images[at]} alt="" draggable={false} /> : null}
    {onRedraw ? <span className="oc-sv5n-shot__ver oc-sv5n-shot__redraw">
      <button type="button" data-studio="node-redraw" aria-label={t('plugins-studio.v5Redraw')} title={t('plugins-studio.v5Redraw')}
        disabled={busy} onClick={onRedraw}><FormIcon name="refresh" /></button>
    </span> : null}
    {images.length > 0 ? <span className="oc-sv5n-shot__ver">
      <button type="button" aria-label={t('plugins-studio.v5PrevVersion')} title={t('plugins-studio.v5PrevVersion')}
        disabled={at === 0 || !onVersion} onClick={() => onVersion?.(at - 1)}><FormIcon name="left" /></button>
      <span>{t('plugins-studio.v5VersionOf', { current: at + 1, total: images.length })}</span>
      <button type="button" aria-label={t('plugins-studio.v5NextVersion')} title={t('plugins-studio.v5NextVersion')}
        disabled={at === images.length - 1 || !onVersion} onClick={() => onVersion?.(at + 1)}><FormIcon name="right" /></button>
    </span> : null}
    <span className="oc-sv5n-shot__busy" data-on={busy ? '' : undefined} aria-hidden={!busy}>
      <span><span className="oc-sv5n-spin" />{t('plugins-studio.v5Redrawing')}</span>
    </span>
  </div>;
}

/**
 * The form under a selected flow node: flip picture versions, edit the prompt, summary, script and advance condition,
 * and ask the model to change this node only, then keep or undo that change.
 */
export function NodeForm({ node, values, onField, images = [], version, onVersion, onRedraw, drawing = false, drawError, faces, onAsk, busy = false, fresh = false, onKeep, onUndo, model }: NodeFormProps) {
  useI18n();
  const keys = shownFields(node.kind, values);

  return <div className="oc-sv5n" data-studio="node-form" data-node={node.id} data-busy={busy ? '' : undefined}
    role="group" aria-label={node.title} onWheel={e => e.stopPropagation()}>
    <div className="oc-sv5n__body">
      {images.length > 0 || onRedraw ? <Shot images={images} version={version ?? images.length - 1} onVersion={onVersion} onRedraw={onRedraw} busy={busy || drawing} /> : null}
      {drawError ? <p className="oc-sv5n-err" role="alert" data-studio="node-draw-error">{drawError}</p> : null}
      {faces && faces.length > 0
        ? <div className="oc-sv5n-faces">{faces.map(face => <span key={face.name}><AssetImg src={face.src} alt="" draggable={false} />{face.name}</span>)}</div>
        : null}
      {keys.map((key, i) => <Field key={node.id + ':' + key} label={t(fieldLabelKey(node.kind, key))} value={values[key] ?? ''}
        fresh={fresh && i === 0} onCommit={value => onField(key, value)} verdict={i === 0 ? { onKeep, onUndo } : undefined} />)}
    </div>
    <NodeAsk label={t(askPlaceholderKey(node.kind))} model={model} busy={busy} onAsk={onAsk} tour />
  </div>;
}
