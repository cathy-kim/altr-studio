import { useI18n, t } from '../../i18n/index.ts';
import type { PluginRunSummary } from '@opencharacter/core/studio';
import { useEffect, useState } from 'react';
import { usePluginApi } from '../../studio-context.ts';
import { errorText, STOP_LABELS, costText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';

export function RunHistory() {
  const { locale } = useI18n();
  const api = usePluginApi();
  const [rows, setRows] = useState<PluginRunSummary[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => api.onEvent(event => { if (event.type === 'done') setRevision(n => n + 1); }), [api]);
  useEffect(() => {
    let live = true;
    setError('');
    if (!api.runHistory) setError(t('plugins-runs.runHistoryIsUnavailableOnThisHost'));
    else void api.runHistory().then(history => { if (live) setRows(history); })
      .catch((cause: unknown) => { if (live) setError(errorText(cause)); });
    return () => { live = false; };
  }, [api, revision]);
  return <section className="px-4 py-5 md:px-6">
    <h1 className="mb-5 text-2xl font-semibold">{t('plugins-runs.runHistory')}</h1>
    {error ? <div role="alert">{error} <Button onClick={() => setRevision(n => n + 1)}>{t('plugins-runs.retry')}</Button></div>
      : !rows ? <p role="status">{t('plugins-runs.loadingHistory')}</p>
      : rows.length === 0 ? <p className="text-sm text-text-2">{t('plugins-runs.noRunHistoryOnThisDevice')}</p>
      : <ul className="grid gap-2">{rows.map(row => <li key={row.runId} className="rounded-lg bg-surface p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><strong>{row.pluginId ?? t('plugins-runs.previousRuns')}</strong>
          <span>{row.stop ? STOP_LABELS[row.stop] : t('plugins-runs.finalStatusUnavailable')}</span></div>
        <p className="my-1 text-text-2">{t('plugins-runs.toolCalls', { value: new Date(row.at).toLocaleString(locale), steps: row.steps, value3: costText({ krw: row.milliwon / 1000, credits: row.usage?.credits || undefined }) })}</p>
        {row.tools.length > 0 && <p>{row.tools.join(' · ')}</p>}
      </li>)}</ul>}
  </section>;
}
