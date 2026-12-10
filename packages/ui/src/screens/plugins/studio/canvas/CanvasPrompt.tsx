import { useRef, useState } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { FormIcon } from '../flow/node-form/FormIcon.tsx';
import '../flow/node-form/node-form.css';

interface CanvasPromptProps {
  /** The tile's picture prompt, such as the scene description. */
  readonly text: string;
  /** Style, ratio and version notes shown under the text. */
  readonly chips: readonly string[];
  /** Draws this tile's picture from the prompt (or sends it to the chat when drawing is not available). */
  readonly onSend: (text: string) => void;
  /** The picture is being drawn. */
  readonly busy?: boolean;
  /** Why the last drawing failed, as the provider said it. */
  readonly error?: string | undefined;
  /** Puts the writer's own picture in this tile; absent when the work cannot take files. */
  readonly onUpload?: ((file: File) => void) | undefined;
}

/** The pictures a tile takes from the writer's files. */
export const UPLOAD_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** The prompt form under a selected canvas tile: edit the picture prompt and send it to the agent. */
export function CanvasPrompt({ text, chips, onSend, busy = false, error, onUpload }: CanvasPromptProps) {
  useI18n();
  const [draft, setDraft] = useState(text);
  const file = useRef<HTMLInputElement>(null);
  const ready = draft.trim().length > 0 && !busy;
  const send = () => { if (ready) onSend(draft.trim()); };
  return <div className="oc-sv5-cprompt" data-studio="canvas-prompt" data-busy={busy ? '' : undefined}>
    {busy ? <p className="oc-sv5-cprompt__busy" role="status" data-studio="canvas-prompt-busy"><span className="oc-sv5n-spin" />{t('plugins-studio.v5LabelDrawing')}</p> : null}
    {error ? <p className="oc-sv5-cprompt__err" role="alert" data-studio="canvas-prompt-error">{error}</p> : null}
    <textarea rows={2} value={draft} data-studio="canvas-prompt-text" aria-label={t('plugins-studio.v5FieldImagePrompt')}
      placeholder={t('plugins-studio.v5FieldImagePrompt')} disabled={busy} onChange={e => setDraft(e.target.value)} />
    <div className="oc-sv5-cprompt__bar">
      {chips.map(chip => <span key={chip} className="oc-sv5-cprompt__chip">{chip}</span>)}
      {onUpload ? <>
        <input ref={file} type="file" accept={UPLOAD_IMAGE_TYPES.join(',')} hidden data-studio="canvas-prompt-file"
          onChange={e => { const picked = e.target.files?.[0]; e.target.value = ''; if (picked) onUpload(picked); }} />
        <button type="button" className="oc-sv5-cprompt__upload" data-studio="canvas-prompt-upload" disabled={busy}
          onClick={() => file.current?.click()}>{t('plugins-studio.v5CanvasUpload')}</button>
      </> : null}
      <button type="button" className="oc-sv5n-send" data-studio="canvas-prompt-send" data-ready={ready ? '' : undefined} disabled={!ready}
        aria-label={t('plugins-studio.v5Send')} title={t('plugins-studio.v5Send')} onClick={send}><FormIcon name="up" size={14} strokeWidth={2.2} /></button>
    </div>
  </div>;
}
