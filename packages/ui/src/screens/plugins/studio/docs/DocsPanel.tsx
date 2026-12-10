import { useState, type ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import { autosaveLabel, useAutosave } from '../../notion/useAutosave.ts';
import './docs.css';

/** One manuscript section: an episode script, a greeting, a stage speech. */
export interface DocEntry {
  readonly id: string;
  readonly heading: string;
  readonly text: string;
  /** Hint shown while the section is empty. Defaults to the script hint. */
  readonly placeholder?: string;
  /** More editors under the text, such as a person's ALTR fields. */
  readonly extra?: ReactNode;
}

interface DocsPanelProps {
  readonly docs: readonly DocEntry[];
  /** Saves the sections that changed (id to new text). Throws on failure; the status then shows the error. */
  readonly onSave: (changes: Readonly<Record<string, string>>) => Promise<void>;
  /** Wait after the last keystroke before saving (ms). */
  readonly delay?: number;
  readonly readOnly?: boolean;
  /** More editors shown after the sections in the same scroll, such as the story's items. */
  readonly children?: ReactNode;
}

/** The docs tab: every script section of the work, edited in place and saved automatically. */
export function DocsPanel({ docs, onSave, delay, readOnly = false, children }: DocsPanelProps) {
  useI18n();
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [saved, setSaved] = useState<Readonly<Record<string, string>>>({});
  const [revision, setRevision] = useState(0);

  const current = (doc: DocEntry) => drafts[doc.id] ?? doc.text;
  const changes: Record<string, string> = {};
  for (const doc of docs) {
    if (current(doc) !== (saved[doc.id] ?? doc.text)) changes[doc.id] = current(doc);
  }
  const dirty = Object.keys(changes).length > 0;

  const autosave = useAutosave({
    dirty,
    revision,
    delay,
    disabled: readOnly,
    save: async () => {
      const sent = { ...changes };
      await onSave(sent);
      setSaved(prev => ({ ...prev, ...sent }));
    },
  });

  const edit = (id: string, text: string) => {
    setDrafts(prev => ({ ...prev, [id]: text }));
    setRevision(r => r + 1);
  };

  return <div className="oc-sv5-docs" data-studio="docs">
    <span className="oc-sv5-docs__status" data-studio="doc-status" data-status={autosave.status} role="status">{autosaveLabel(autosave.status)}</span>
    {docs.map(doc => <section key={doc.id} className="oc-sv5-docs__section" data-studio="doc" data-doc={doc.id}>
      <h4 id={'oc-sv5-doc-' + doc.id}>{doc.heading}</h4>
      <textarea className="oc-sv5-docs__text" aria-labelledby={'oc-sv5-doc-' + doc.id} value={current(doc)} readOnly={readOnly}
        placeholder={doc.placeholder ?? t('plugins-studio.v5FieldScript')} rows={Math.max(3, current(doc).split('\n').length)}
        onChange={e => edit(doc.id, e.target.value)} onBlur={() => { void autosave.flush(); }} />
      {doc.extra}
    </section>)}
    {children}
  </div>;
}
