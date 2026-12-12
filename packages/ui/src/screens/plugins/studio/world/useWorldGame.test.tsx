import { setLocale } from '@opencharacter/core/locale';
import type { Pack, StudioWorldDraftSave } from '@opencharacter/core/studio';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { editWorld } from './game/game-model.ts';
import { WORLD_DRAFT_SAVE_DELAY, useWorldGame, worldPublishLink } from './useWorldGame.ts';
import { WorldPanel, type WorldGameLink } from './WorldPanel.tsx';

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const pack = (rating: '15' | '19' = '15'): Pack => ({
  manifest: { id: 'rain', version: '1.0.0', name: 'Rain shop', kind: 'story', creator: 'Studio', rating, price: 0, license: 'private', recommendedProviders: [], tags: [] },
  characters: [{ id: 'seoha', name: 'Seoha', persona: 'Runs the bookshop and keeps guests when it rains.', speech: 'Short and polite.', greeting: 'Come in.', examples: [] }],
  lore: [],
  story: { variables: [], episodes: [{ id: 'rain', title: 'Rainy night', goal: 'Stay dry.', advanceWhen: 'The rain stops.' }] },
});
const draftWorld = {
  format: 'segye.world/1', name: 'Saved shop', tagline: '', lang: 'en', lore: '', tier: 'general',
  npcs: [{ id: 'seoha', name: 'Seoha', age: 30, persona: 'Bookshop owner who keeps guests late.', speech: 'Polite.' }],
  episodes: [{ id: 'rain', name: 'Rainy night', cast: ['seoha'], premise: 'A guest shelters from the rain.', opening: 'Rain taps the eaves.' }],
};
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

function editorWith(draft: { world?: unknown } | Error, save: StudioWorldDraftSave = { ok: true, world: draftWorld }) {
  return {
    worldDraft: vi.fn(async () => { if (draft instanceof Error) throw draft; return draft; }),
    saveWorldDraft: vi.fn(async () => save),
  };
}

test('편집기를 열면 작품에 저장된 초안(에이전트가 쓴 것 포함)으로 시작하고 그 초안을 prev 로 잇는다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  expect(editor.worldDraft).toHaveBeenCalledWith('rain');
  expect(result.current.source).toBe('draft');
  expect(result.current.state?.doc.name).toBe('Saved shop');
  expect(result.current.state?.doc.tier).toBe('general');
  expect(result.current.state?.prev).toEqual(draftWorld);
  expect(result.current.report).toBeUndefined();
});

test('초안이 없으면 팩을 변환해 시작하고 변환 보고를 남긴다(등급은 비워 작가가 고르게 한다)', async () => {
  const editor = editorWith({});
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  expect(result.current.source).toBe('pack');
  expect(result.current.state?.doc.tier).toBeUndefined();
  expect(result.current.report?.filled.length).toBeGreaterThan(0);
});

test('초안을 읽지 못하면 팩으로 시작하고 그 이유를 남긴다', async () => {
  const editor = editorWith(new Error('bad_json'));
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  expect(result.current.source).toBe('pack');
  expect(result.current.loadError).toContain('bad_json');
});

test('고친 문서는 검사를 통과하면 잠시 뒤 초안으로 저장하고, 오류가 있으면 저장하지 않는다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  const renamed = editWorld(result.current.state!, doc => { doc.name = 'Renamed shop'; });
  act(() => result.current.onState(renamed));
  expect(editor.saveWorldDraft).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(editor.saveWorldDraft).toHaveBeenCalledWith('rain', expect.objectContaining({ name: 'Renamed shop' }));
  expect(result.current.saved).toEqual({ kind: 'saved' });
  const broken = editWorld(result.current.state!, doc => { doc.name = ''; });
  act(() => result.current.onState(broken));
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(editor.saveWorldDraft).toHaveBeenCalledTimes(1);
  expect(result.current.saved).toEqual({ kind: 'unsaved' });
});

test('빠르게 여러 번 고치면 마지막 문서 한 번만 저장한다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  for (const name of ['A shop', 'B shop', 'C shop']) {
    const next = editWorld(result.current.state!, doc => { doc.name = name; });
    act(() => result.current.onState(next));
  }
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(editor.saveWorldDraft).toHaveBeenCalledTimes(1);
  expect(editor.saveWorldDraft).toHaveBeenCalledWith('rain', expect.objectContaining({ name: 'C shop' }));
});

test('main 이 저장을 거절하면 그 칸을 보인다', async () => {
  const editor = editorWith({ world: draftWorld }, { ok: false, errors: [{ path: 'flow.keys.ep.rain', code: 'key_changed', message: '' }] });
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  act(() => result.current.onState(editWorld(result.current.state!, doc => { doc.name = 'X shop'; })));
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(result.current.saved).toEqual({ kind: 'rejected', detail: 'flow.keys.ep.rain: key_changed' });
});

test('작품에서 다시 가져오면 팩 변환본으로 바꾸되 고른 등급과 엔진 키(prev)는 두고, 편집기를 새로 시작한다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  const before = result.current.generation;
  act(() => result.current.onReimport());
  expect(result.current.state?.doc.name).toBe('Rain shop');
  expect(result.current.state?.doc.tier).toBe('general');
  expect(result.current.state?.prev).toEqual(draftWorld);
  expect(result.current.generation).toBe(before + 1);
  expect(result.current.source).toBe('pack');
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(editor.saveWorldDraft).toHaveBeenCalledWith('rain', expect.objectContaining({ name: 'Rain shop', tier: 'general' }));
});

test('다른 작품으로 바꾸면 늦게 온 초안 응답을 버린다', async () => {
  let resolve!: (value: { world?: unknown }) => void;
  const editor = { worldDraft: vi.fn(() => new Promise<{ world?: unknown }>(r => { resolve = r; })), saveWorldDraft: vi.fn() };
  const { result, rerender } = renderHook(({ id }) => useWorldGame(id, pack(), editor), { initialProps: { id: 'rain' } });
  act(() => result.current.onOpen(true));
  rerender({ id: 'other' });
  resolve({ world: draftWorld });
  await flush();
  expect(result.current.open).toBe(false);
  expect(result.current.state).toBeUndefined();
});

test('공유받은 작품에는 World 올리기 연결을 넘기지 않는다(내보내기는 그대로)', () => {
  const api = {} as never;
  expect(worldPublishLink(api, 'rain', undefined)).toEqual({ api, workId: 'rain' });
  expect(worldPublishLink(api, 'rain', 'edit')).toBeUndefined();
  expect(worldPublishLink(api, 'rain', 'view')).toBeUndefined();
  expect(worldPublishLink(undefined, 'rain', undefined)).toBeUndefined();
});

function link(extra: Partial<WorldGameLink>): WorldGameLink {
  return { open: true, onOpen: vi.fn(), onState: vi.fn(), onExport: vi.fn(async () => undefined), ...extra };
}

test('편집기 위에 초안 출처·저장 상태·변환 보고가 보인다', async () => {
  const editor = editorWith({});
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  const { container } = render(<WorldPanel pack={pack()} assetUrl={() => undefined} game={link({ ...result.current, saved: { kind: 'unsaved' } })} />);
  const status = container.querySelector('[data-studio="world-draft-status"]')!;
  expect(status).toHaveTextContent('Started from this work, converted to the World game format.');
  expect(status).toHaveTextContent('Not saved yet because of errors.');
  const report = container.querySelector('[data-studio="world-convert-report"]')!;
  expect(report.querySelector('summary')).toHaveTextContent(/fields changed while converting the work/);
  // 사유 글은 한국어로만 있으니 다른 언어 화면에는 칸 경로만 보인다.
  expect(report.textContent).not.toMatch(/[가-힣]/);
});

test('읽는 중에는 편집기를 그리지 않는다', () => {
  const { container } = render(<WorldPanel pack={pack()} assetUrl={() => undefined} game={link({ loading: true })} />);
  expect(container.querySelector('[data-studio="world-draft-status"]')).toHaveTextContent('Loading the World game saved in this work.');
  expect(screen.queryByRole('tab', { name: /Rating & check/ })).toBeNull();
});

test('다시 가져오기는 확인을 거친다', () => {
  const onReimport = vi.fn();
  const editor = editorWith({});
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  const state = result.current.state;
  const { container } = render(<WorldPanel pack={pack()} assetUrl={() => undefined} game={link({ ...(state ? { state } : {}), onReimport })} />);
  fireEvent.click(screen.getByRole('button', { name: 'Re-import from the work' }));
  expect(onReimport).not.toHaveBeenCalled();
  expect(container.querySelector('[data-studio="world-reimport-confirm"]')).toHaveTextContent('Replace this World game');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onReimport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Re-import from the work' }));
  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
  expect(onReimport).toHaveBeenCalledOnce();
});

test('작품 등급이 19 인데 성인이 아닌 등급을 고르면 경고만 하고 내보내기는 막지 않는다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result } = renderHook(() => useWorldGame('rain', pack('19'), editor));
  act(() => result.current.onOpen(true));
  await flush();
  const { container } = render(<WorldPanel pack={pack('19')} assetUrl={() => undefined} game={link({ ...result.current })} />);
  expect(container.querySelector('[data-studio="world-rating-warn"]')).toHaveTextContent('This work is rated 19+.');
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  expect(screen.getByRole('button', { name: 'Export world.json' })).toBeEnabled();
});

test('저장 응답을 기다리는 사이 오류 나는 수정을 하면 앞선 응답이 저장됨으로 덮지 않는다', async () => {
  let resolve!: (value: StudioWorldDraftSave) => void;
  const editor = { worldDraft: vi.fn(async () => ({ world: draftWorld })), saveWorldDraft: vi.fn(() => new Promise<StudioWorldDraftSave>(r => { resolve = r; })) };
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  act(() => result.current.onState(editWorld(result.current.state!, doc => { doc.name = 'Good shop'; })));
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(result.current.saved).toEqual({ kind: 'saving' });
  act(() => result.current.onState(editWorld(result.current.state!, doc => { doc.name = ''; })));
  resolve({ ok: true, world: draftWorld });
  await flush();
  expect(result.current.saved).toEqual({ kind: 'unsaved' });
});

test('화면이 내려가면 기다리던 저장을 바로 보낸다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result, unmount } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  act(() => result.current.onState(editWorld(result.current.state!, doc => { doc.name = 'Closing shop'; })));
  unmount();
  expect(editor.saveWorldDraft).toHaveBeenCalledWith('rain', expect.objectContaining({ name: 'Closing shop' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(WORLD_DRAFT_SAVE_DELAY + 10); });
  expect(editor.saveWorldDraft).toHaveBeenCalledTimes(1);
});

test('구역을 주고 열면(내보내기 메뉴) 편집기를 새로 그리지 않고 그 구역을 한 번 요청하며, 고친 문서는 그대로 둔다', async () => {
  const editor = editorWith({ world: draftWorld });
  const { result } = renderHook(() => useWorldGame('rain', pack(), editor));
  act(() => result.current.onOpen(true));
  await flush();
  act(() => result.current.onState(editWorld(result.current.state!, doc => { doc.name = 'Kept shop'; })));
  const before = result.current.generation;
  act(() => result.current.onOpen(true, 'check'));
  expect(result.current.sectionAsk?.section).toBe('check');
  expect(result.current.generation).toBe(before);
  expect(result.current.state?.doc.name).toBe('Kept shop');
  expect(editor.worldDraft).toHaveBeenCalledOnce();
  // 편집기가 보이면 요청을 지워, 탭을 오가 다시 그려도 그 구역으로 돌아가지 않는다.
  act(() => result.current.onSectionShown());
  expect(result.current.sectionAsk).toBeUndefined();
});
