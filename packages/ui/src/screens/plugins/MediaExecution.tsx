import { useI18n, t } from '../../i18n/index.ts';
import type { MediaKind, MediaOrder, MusicEngine, PluginApi } from '@opencharacter/core/studio';
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePluginApi } from '../../studio-context.ts';
import { errorText } from '../../labels.ts';
import { Button } from '../../parts/Button.tsx';
import { StudioSelect } from './StudioSelect.tsx';
import { mediaJobs } from './media-jobs.ts';

const engineOptions = [
  { id: 'elevenlabs', name: 'ElevenLabs Music' },
  { id: 'minimax', name: 'MiniMax Music' },
  { id: 'stable-audio', name: 'Stable Audio' },
] satisfies { id: MusicEngine; name: string }[];

interface Props {
  pluginId?: string;
  prompt: string;
  conversationId?: string;
  projectId?: string | undefined;
  hostedAllowed?: boolean;
  durationSeconds?: number;
  loop?: boolean;
  children: ReactNode;
}

export function hasHostedMedia(api: PluginApi, pluginId: string | undefined) {
  return (pluginId === 'bgm' || pluginId === 'voice') && !!api.mediaQuote && !!api.mediaGenerate;
}

export function MediaExecution({ pluginId, prompt, conversationId, projectId, hostedAllowed = true, durationSeconds, loop, children }: Props) {
  useI18n();
  const api = usePluginApi();
  const scope = JSON.stringify([conversationId ?? null, projectId ?? null, pluginId]);
  const jobs = mediaJobs(api);
  const job = useSyncExternalStore(jobs.subscribe, () => jobs.get(scope));
  const [hosted, setHosted] = useState(!!job);
  const [musicEngine, setMusicEngine] = useState<MusicEngine>(job?.order.musicEngine ?? 'elevenlabs');
  const [draft, setDraft] = useState<MediaOrder>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  if (!hostedAllowed || !hasHostedMedia(api, pluginId)) return <>{children}</>;
  const kind: MediaKind = pluginId === 'bgm' ? 'music' : 'tts';
  const text = prompt.trim();
  const approved = draft && draft.text === text && draft.projectId === projectId && draft.conversationId === conversationId &&
    draft.durationSeconds === durationSeconds && draft.loop === loop && (kind !== 'music' || draft.musicEngine === musicEngine) ? draft : undefined;
  const display = approved ?? job?.order;
  async function submit() {
    if (lock.current || job?.pending || (!approved && !text)) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const input = { kind, text, ...(kind === 'music' && {musicEngine}), ...(conversationId && {conversationId}), ...(projectId && {projectId}),
        ...(durationSeconds !== undefined && {durationSeconds}), ...(loop !== undefined && {loop}) };
      if (!approved) {
        setDraft(await api.mediaQuote!(input));
      } else {
        setDraft(undefined);
        await jobs.submit(scope, approved, api.mediaGenerate!);
      }
    } catch (cause) { setError(errorText(cause)); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="grid gap-2">
    <StudioSelect label={t('plugins-studio.mediaGenerationMethod')} disabled={busy || job?.pending} value={hosted ? 'hosted' : 'own'} onChange={next => { setHosted(next === 'hosted'); setError(''); }}
      options={[{ value: 'own', label: (kind === 'music' ? t('plugins-studio.sunoMyAccount') : t('plugins-studio.myAccount')) + t('plugins-studio.0OcCredits') }, { value: 'hosted', label: t('plugins-studio.opencharacterHostingUsesCredits') }]} />
    {hosted ? <>
      {kind === 'music' && <StudioSelect label={t('plugins-studio.musicEngine')} disabled={busy || job?.pending} value={musicEngine} options={engineOptions.map(option => ({ value: option.id, label: option.name + t('plugins-studio.credits') }))}
        onChange={next => { const engine = engineOptions.find(option => option.id === next); if (engine) { setMusicEngine(engine.id); setDraft(undefined); setError(''); } }} />}
      {kind === 'music' && musicEngine === 'minimax' && <p className="text-xs text-text-2">{t('plugins-studio.pricedPerTrackDurationIsSentAsA')}</p>}
      {display && <p>{t('plugins-studio.baseFee', { provider: display.quote.provider, model: display.quote.model, apiCost: display.quote.apiCost, serviceFee: display.quote.serviceFee })}{display.quote.rounding > 0 && t('plugins-studio.rounding') + display.quote.rounding}{t('plugins-studio.creditsMediaExecution', { total: display.quote.total })}</p>}
      <Button className="justify-self-start" variant="primary" disabled={busy || job?.pending || !text} onClick={() => void submit()}>
        {busy || job?.pending ? t('plugins-studio.processing') : approved ? approved.quote.total + t('plugins-studio.creditsGenerate') : t('plugins-studio.getHostingEstimate')}
      </Button>
      {error && <p role="alert">{error}</p>}
      {job && !approved && <div>
        <p className="text-sm">{job.order.text}</p>
        {job.error && <div role="alert">{job.error}
          <Button onClick={() => void jobs.submit(scope, job.order, api.mediaGenerate!)}>{t('plugins-studio.checkSameRequestAgain')}</Button></div>}
        {job.audio && <audio aria-label={t('plugins-studio.generatedAudio')} controls src={job.audio} loop={job.order.loop === true} />}
      </div>}
    </> : children}
  </div>;
}
