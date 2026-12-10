import { useEffect, useState } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';

/** The loudest sample of each of `bars` equal slices, scaled so the loudest bar is 1. Silence gives all zeros. */
export function peaks(samples: ArrayLike<number>, bars: number): number[] {
  const size = Math.max(1, Math.floor(samples.length / bars));
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let max = 0;
    for (let i = b * size; i < Math.min(samples.length, (b + 1) * size); i++) max = Math.max(max, Math.abs(samples[i] ?? 0));
    out.push(max);
  }
  const top = Math.max(...out, 0);
  return top > 0 ? out.map(v => v / top) : out;
}

type Wave = { readonly state: 'loading' } | { readonly state: 'empty' } | { readonly state: 'ready'; readonly bars: readonly number[] };

/** Decodes the audio file and measures its peaks. Without a file, or when it cannot be read or decoded, the wave is empty. */
function useWave(src: string | undefined, bars: number): Wave {
  const [wave, setWave] = useState<Wave>(src ? { state: 'loading' } : { state: 'empty' });
  useEffect(() => {
    const Ctx = globalThis.AudioContext;
    if (!src || !Ctx) { setWave({ state: 'empty' }); return; }
    let live = true;
    setWave({ state: 'loading' });
    const ctx = new Ctx();
    void fetch(src).then(res => res.arrayBuffer()).then(data => ctx.decodeAudioData(data)).then(
      buffer => { if (live) setWave({ state: 'ready', bars: peaks(buffer.getChannelData(0), bars) }); },
      () => { if (live) setWave({ state: 'empty' }); },
    ).finally(() => { void ctx.close().catch(() => undefined); });
    return () => { live = false; };
  }, [src, bars]);
  return wave;
}

const BARS = 48;

/** The waveform of a music track on the canvas, drawn from the real audio file. */
export function Waveform({ src }: { readonly src?: string | undefined }) {
  useI18n();
  const wave = useWave(src, BARS);
  if (wave.state !== 'ready') {
    return <span className="oc-sv5-wave" data-studio="canvas-wave" data-state={wave.state}>
      {wave.state === 'empty' ? <small>{t('plugins-studio.v5NoWaveform')}</small> : null}
    </span>;
  }
  return <svg className="oc-sv5-wave" data-studio="canvas-wave" data-state="ready" viewBox={'0 0 ' + BARS * 3 + ' 24'} preserveAspectRatio="none" aria-hidden="true">
    {wave.bars.map((v, i) => { const h = Math.max(1, v * 22); return <rect key={i} x={i * 3} y={(24 - h) / 2} width={2} height={h} rx={1} />; })}
  </svg>;
}
