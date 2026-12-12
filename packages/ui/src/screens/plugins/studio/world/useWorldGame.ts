/**
 * 작품 화면이 쥐는 World 게임 편집 상태. 탭을 옮겨도 남고, 다른 작품으로 바꾸면 새로 시작한다.
 * 편집기를 열면 작품에 저장된 초안(world/world.json: 에이전트 write_world 나 이 편집기가 저장한 것)을 먼저 읽고,
 * 없을 때만 팩을 변환해 시작한다. 고친 문서는 검사를 통과하면 잠시 뒤 초안으로 저장한다(앱을 다시 켜도 남는다).
 */
import { useEffect, useRef, useState } from 'react';
import type { ConvertReport } from '@brnd-corp/altr-world-format';
import type { Pack, StudioEditor, StudioShareState } from '@opencharacter/core/studio';
import type { WorldPublishApi } from '../../../../studio-context.ts';
import { errorText } from '../../../../labels.ts';
import { createWorldGame, type WorldGameState, type WorldSection } from './game/game-model.ts';
import { worldGameFromPack, type WorldDraftStatus } from './WorldPanel.tsx';

/** 마지막으로 고친 뒤 저장까지 기다리는 시간(ms). */
export const WORLD_DRAFT_SAVE_DELAY = 700;

interface WorldGameSlot {
  readonly id: string;
  readonly open: boolean;
  readonly state?: WorldGameState | undefined;
  readonly loading?: boolean | undefined;
  readonly source?: 'draft' | 'pack' | undefined;
  readonly loadError?: string | undefined;
  readonly report?: ConvertReport | undefined;
  readonly saved?: WorldDraftStatus | undefined;
  readonly generation: number;
  readonly sectionAsk?: WorldSectionAsk | undefined;
}

/** 편집기에 '이 구역을 보여 달라' 는 한 번짜리 요청(at 이 바뀔 때만 따른다). */
export interface WorldSectionAsk { readonly section: WorldSection; readonly at: number }

export interface WorldGameHandle {
  readonly open: boolean;
  readonly state?: WorldGameState | undefined;
  readonly loading?: boolean | undefined;
  readonly source?: 'draft' | 'pack' | undefined;
  readonly loadError?: string | undefined;
  readonly report?: ConvertReport | undefined;
  readonly saved?: WorldDraftStatus | undefined;
  readonly generation: number;
  readonly sectionAsk?: WorldSectionAsk | undefined;
  readonly onOpen: (open: boolean, section?: WorldSection) => void;
  /** 편집기가 요청한 구역을 보였다. 요청을 지워 다시 그려도 그 구역으로 돌아가지 않게 한다. */
  readonly onSectionShown: () => void;
  readonly onState: (state: WorldGameState) => void;
  readonly onReimport: () => void;
}

type DraftEditor = Pick<StudioEditor, 'worldDraft' | 'saveWorldDraft'>;

const fresh = (id: string): WorldGameSlot => ({ id, open: false, generation: 0 });
const detailOf = (errors: readonly { readonly path: string; readonly code: string }[]) =>
  errors.slice(0, 3).map(error => error.path ? `${error.path}: ${error.code}` : error.code).join(', ');

export function useWorldGame(packId: string, pack: Pack, editor: DraftEditor | undefined): WorldGameHandle {
  const [slot, setSlot] = useState<WorldGameSlot>(() => fresh(packId));
  const current = slot.id === packId ? slot : fresh(packId);
  const packRef = useRef(pack);
  packRef.current = pack;
  const idRef = useRef(packId);
  idRef.current = packId;
  // 응답이 늦게 와도 그 사이 다른 작품으로 바꿨으면 버린다.
  const update = (id: string, next: Partial<WorldGameSlot>) => setSlot(prev => {
    if (id !== idRef.current) return prev;
    return { ...(prev.id === id ? prev : fresh(id)), ...next };
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ticket = useRef(0);
  const asks = useRef(0);
  /** 기다리는 중인 저장. 화면이 내려가면(작품을 바꾸거나 창을 닫으면) 기다리지 않고 바로 보낸다. */
  const pending = useRef<{ readonly id: string; readonly doc: unknown } | undefined>(undefined);
  const editorRef = useRef(editor);
  editorRef.current = editor;
  useEffect(() => () => {
    clearTimeout(timer.current);
    const last = pending.current;
    pending.current = undefined;
    if (last) void editorRef.current?.saveWorldDraft?.(last.id, last.doc).catch(() => undefined);
  }, []);

  // 열었는데 아직 문서가 없으면 초안을 읽거나 팩을 변환한다.
  useEffect(() => {
    if (!current.open || current.state || current.loading) return;
    const id = packId;
    const fromPack = (prev?: unknown, loadError?: string) => {
      const { state, report } = worldGameFromPack(packRef.current, prev);
      update(id, { loading: false, state, report, source: 'pack', loadError });
    };
    if (!editor?.worldDraft) { fromPack(); return; }
    update(id, { loading: true });
    editor.worldDraft(id).then(draft => {
      if (draft.world === undefined) fromPack();
      else update(id, { loading: false, state: createWorldGame(draft.world, { prev: draft.world }), source: 'draft', report: undefined });
    }, (error: unknown) => fromPack(undefined, errorText(error)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 열림·문서 유무가 바뀔 때만 다시 본다
  }, [packId, current.open, current.state === undefined, current.loading]);

  const save = (id: string, state: WorldGameState) => {
    if (!editor?.saveWorldDraft) return;
    clearTimeout(timer.current);
    // 검사를 통과하지 못한 문서는 저장하지 않는다(초안은 언제나 내보낼 수 있는 모양이어야 엔진 키가 이어진다).
    // 저장하지 않는 수정도 차례를 올린다: 앞서 나간 저장의 응답이 '저장됨' 으로 덮지 않게 한다.
    const mine = ++ticket.current;
    pending.current = undefined;
    if (state.world === null) { update(id, { saved: { kind: 'unsaved' } }); return; }
    pending.current = { id, doc: state.doc };
    timer.current = setTimeout(() => {
      pending.current = undefined;
      update(id, { saved: { kind: 'saving' } });
      editor.saveWorldDraft!(id, state.doc).then(result => {
        if (mine !== ticket.current) return;
        update(id, { saved: result.ok ? { kind: 'saved' } : { kind: 'rejected', detail: detailOf(result.errors) } });
      }, (error: unknown) => {
        if (mine === ticket.current) update(id, { saved: { kind: 'failed', detail: errorText(error) } });
      });
    }, WORLD_DRAFT_SAVE_DELAY);
  };

  return {
    open: current.open, state: current.state, loading: current.loading, source: current.source, loadError: current.loadError,
    report: current.report, saved: current.saved, generation: current.generation, sectionAsk: current.sectionAsk,
    // 구역을 주면(내보내기 메뉴) 편집기에 그 구역을 보이라고 한 번 알린다. 편집기를 새로 그리지 않아
    // 올리기 줄·내보내기 잠금 같은 편집기 안 상태가 남는다.
    onOpen: (open, section) => update(packId, section ? { open, sectionAsk: { section, at: ++asks.current } } : { open }),
    onSectionShown: () => update(packId, { sectionAsk: undefined }),
    onState: state => { update(packId, { state }); save(packId, state); },
    // 지금 문서를 팩 변환본으로 바꾼다. 고른 등급과 지금까지의 엔진 키(prev)는 그대로 둔다.
    onReimport: () => {
      const tier = current.state?.doc.tier;
      const { state: converted, report } = worldGameFromPack(packRef.current, current.state?.prev);
      const state = tier === undefined ? converted : createWorldGame({ ...converted.doc, tier }, { prev: converted.prev });
      update(packId, { state, report, source: 'pack', loadError: undefined, generation: current.generation + 1 });
      save(packId, state);
    },
  };
}

/**
 * World 올리기 연결. 앱이 연결을 넣었을 때만 있고, 공유받은 작품(편집·보기 권한)에서는 넘기지 않는다:
 * 작품 공개처럼 World 공개 신청·시험 플레이도 소유자만 한다. world.json 내보내기는 그대로 된다.
 */
export function worldPublishLink(api: WorldPublishApi | undefined, workId: string, access: StudioShareState['access'] | undefined) {
  if (!api || access === 'edit' || access === 'view') return undefined;
  return { api, workId };
}
