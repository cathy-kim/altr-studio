import type { ChatProviderId, StudioPlayInput, StudioPlayTurn } from '@opencharacter/core/studio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { afterPlay, clampMeter, type Expression, type PreviewScript, type VnChoice } from './preview-model.ts';

/** What a picked element points at, so the chat chip can name the node it belongs to. */
export type PickTarget = { readonly type: 'episode'; readonly id: string } | { readonly type: 'character'; readonly id: string };
export interface PreviewPick { readonly label: string; readonly target: PickTarget }

export interface ChatLine { readonly id: number; readonly from: 'me' | 'them'; readonly text: string }
export interface TalkReply { readonly reply: string; readonly face?: Expression; readonly value?: number }

export interface UsePreviewOptions {
  readonly script: PreviewScript | null;
  readonly packId: string;
  readonly provider: ChatProviderId;
  /** AI play: the desktop editor's play and cancelPlay. Without them the AI play button is off. */
  readonly play?: (input: StudioPlayInput) => Promise<StudioPlayTurn[]>;
  readonly cancelPlay?: (runId: string) => Promise<void>;
  /** One reader message to the character chat preview. Without it the chat input is off. */
  readonly talk?: (text: string, history: readonly ChatLine[]) => Promise<TalkReply>;
  /** Element picking: the picked element goes to the chat as a context chip. */
  readonly onPick?: (pick: PreviewPick) => void;
  readonly maxTurns?: number;
}

const newRunId = () => 'play-' + globalThis.crypto.randomUUID();

/** State and actions of the preview tab, shared by its tab-strip tools and its body. */
export function usePreview({ script, packId, provider, play, cancelPlay, talk, onPick, maxTurns = 12 }: UsePreviewOptions) {
  const initial = script?.meter?.initial ?? 0;
  const [pos, setPos] = useState({ index: 0, value: initial });
  const [lines, setLines] = useState<readonly ChatLine[]>([]);
  const [face, setFace] = useState<Expression>('calm');
  const [picking, setPicking] = useState(false);
  const [phone, setPhone] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [talking, setTalking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);
  const lineId = useRef(0);

  useEffect(() => () => {
    const run = runRef.current;
    runRef.current = null;
    if (run) void cancelPlay?.(run);
  }, [cancelPlay]);

  const stopPlay = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    void cancelPlay?.(run);
  }, [cancelPlay]);

  const startPlay = useCallback(async () => {
    if (!play || !script || script.kind !== 'story' || runRef.current) return;
    const runId = newRunId();
    runRef.current = runId;
    setPlaying(true);
    setError(null);
    try {
      const turns = await play({ runId, packId, provider, characterId: script.characterId, maxTurns });
      if (runRef.current !== runId) return;
      setPos(at => afterPlay(script, turns, at));
    } catch (e) {
      if (runRef.current === runId) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (runRef.current === runId) { runRef.current = null; setPlaying(false); }
    }
  }, [play, script, packId, provider, maxTurns]);

  const toggleAiPlay = useCallback(() => { if (runRef.current) stopPlay(); else void startPlay(); }, [startPlay, stopPlay]);

  const choose = useCallback((choice: VnChoice) => {
    const to = choice.to;
    if (to === null) { setPos({ index: 0, value: initial }); return; }
    setPos(at => ({ index: to, value: clampMeter(script?.meter ?? null, at.value + choice.delta) }));
  }, [initial, script]);

  const restart = useCallback(() => {
    const run = runRef.current;
    runRef.current = null;
    if (run) void cancelPlay?.(run);
    setPlaying(false);
    setPos({ index: 0, value: initial });
    setLines([]);
    setFace('calm');
    setError(null);
  }, [cancelPlay, initial]);

  const say = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || !talk || talking) return;
    const mine: ChatLine = { id: ++lineId.current, from: 'me', text: q };
    const history = [...lines, mine];
    setLines(history);
    setTalking(true);
    setError(null);
    try {
      const r = await talk(q, history);
      setLines(ls => [...ls, { id: ++lineId.current, from: 'them', text: r.reply }]);
      if (r.face) setFace(r.face);
      const v = r.value;
      if (v !== undefined) setPos(at => ({ ...at, value: clampMeter(script?.meter ?? null, v) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTalking(false);
    }
  }, [talk, talking, lines, script]);

  const pick = useCallback((p: PreviewPick) => { if (picking) onPick?.(p); }, [picking, onPick]);

  return {
    script, index: pos.index, value: pos.value, lines, face, picking, phone, playing, talking, error,
    canPlay: Boolean(play && script?.kind === 'story'), canTalk: Boolean(talk),
    /** True once the reader moved past the first scene or said something: the publish check reads it. */
    played: pos.index > 0 || lines.length > 0,
    togglePick: () => setPicking(p => !p), togglePhone: () => setPhone(p => !p),
    toggleAiPlay, choose, restart, say, pick,
  };
}

export type PreviewState = ReturnType<typeof usePreview>;
