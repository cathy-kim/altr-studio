import { setLocale } from '@opencharacter/core/locale';
import type { Character, Pack } from '@opencharacter/core/studio';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createWorldGame, type WorldGameState } from './game/game-model.ts';
import { WorldPanel, hasWorld, worldGameSeed } from './WorldPanel.tsx';

beforeEach(() => { vi.useFakeTimers(); setLocale('en'); });
afterEach(() => { vi.useRealTimers(); setLocale('ko'); });

const person = (id: string, name: string, tags?: string[]): Character => ({ id, name, persona: 'p', speech: 's', greeting: 'g', examples: [], ...(tags ? { tags } : {}) });
const pack: Pack = {
  manifest: { id: 'rune', version: '1.0.0', name: 'Rune', kind: 'story', creator: 'Studio', rating: '15', price: 0, license: 'private', recommendedProviders: [], tags: [] },
  characters: [person('rowan', 'Rowan', ['Tide']), person('mira', 'Mira', ['Tide']), person('tamsin', 'Tamsin', ['Ember'])],
  lore: [{ id: 'nation-a', keys: ['Calvessa'], content: 'A western kingdom.', extensions: { category: 'Nation' } }],
  story: {
    variables: [], episodes: [{ id: 'free', title: 'Free talk', goal: 'g', advanceWhen: 'w' }],
    bonds: [{ a: 'rowan', b: 'mira', label: 'teacher' }],
    factions: [{ id: 'z', name: 'Thornwell', members: ['rowan'] }],
    places: [{ id: 'moon', name: 'Glass Bay', x: 80, y: 10, members: ['mira'] }],
    timeline: [{ id: 't1', date: '975', title: 'Republic' }],
  },
};
const panel = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-studio="world"]')!;

test('the tab opens with the work only when the pack has world data', () => {
  expect(hasWorld(pack)).toBe(true);
  expect(hasWorld({ ...pack, story: { variables: [], episodes: pack.story!.episodes } })).toBe(false);
});

test('the graph and the lists show together, with the series filter from the cast tags', () => {
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} onSave={vi.fn(async () => true)} />);
  expect(container.querySelectorAll('[data-studio="world-group"]')).toHaveLength(3);
  expect(screen.getByRole('tab', { name: /Lore\s*1/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ember' }));
  expect(container.querySelector('[data-person="rowan"]')).toHaveAttribute('data-dim');
  expect(container.querySelector('[data-person="tamsin"]')).not.toHaveAttribute('data-dim');
  expect(panel(container)).not.toHaveAttribute('data-view-only');
});

test('choosing a person lights their ties; a tie edit saves the story bonds through onSave', async () => {
  const onSave = vi.fn(async () => true);
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} onSave={onSave} />);
  fireEvent.click(container.querySelector('[data-person="rowan"]')!);
  expect(container.querySelector('[data-person="tamsin"]')).toHaveAttribute('data-dim');
  const card = screen.getByRole('complementary', { name: 'Rowan' });
  fireEvent.click(within(card).getByRole('button', { name: 'Remove the tie with Mira' }));
  await act(async () => { await Promise.resolve(); });
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ story: expect.objectContaining({ bonds: [] }) }));
});

test('editing a lore entry saves the pack with the new content', async () => {
  const onSave = vi.fn(async () => true);
  render(<WorldPanel pack={pack} assetUrl={() => undefined} onSave={onSave} delay={200} />);
  fireEvent.click(screen.getByText('Calvessa'));
  fireEvent.change(screen.getByRole('textbox', { name: 'Content' }), { target: { value: 'A western kingdom with a great bay.' } });
  await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ lore: [{ ...pack.lore[0], content: 'A western kingdom with a great bay.' }] }));
});

test('view only: no edit controls anywhere, and the share note when asked', () => {
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} viewOnlyNote />);
  expect(screen.getByRole('note')).toHaveTextContent('View only · Opened from a share link');
  expect(panel(container)).toHaveAttribute('data-view-only');
  expect(screen.queryByRole('button', { name: /^Character$|Add entry|Add a tie|Delete|Remove/ })).toBeNull();
  fireEvent.click(container.querySelector('[data-person="rowan"]')!);
  expect(screen.queryByRole('textbox', { name: /Tie with/ })).toBeNull();
  expect(screen.getByText('teacher')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Calvessa'));
  expect(screen.queryByRole('textbox', { name: 'Content' })).toBeNull();
});

test('a work with no characters shows the empty state', () => {
  render(<WorldPanel pack={{ ...pack, characters: [], lore: [] }} assetUrl={() => undefined} onSave={vi.fn(async () => true)} />);
  expect(screen.getByText('No characters yet')).toBeInTheDocument();
  expect(screen.getByText('No lore entries')).toBeInTheDocument();
});

// World 게임(segye.world/1) 연결: 세계관 탭 안에서 편집기로 바꾸고, 검사 칸의 내보내기가 화면 밖(main)으로 문서를 보낸다.
const ready = (): WorldGameState => createWorldGame({
  format: 'segye.world/1', name: 'Rune', tagline: '', lang: 'en', lore: '',
  npcs: [{ id: 'rowan', name: 'Rowan', age: 30, persona: 'A tired knight who keeps the gate.', speech: 'Short.' }],
  episodes: [{ id: 'gate', name: 'At the gate', cast: ['rowan'], premise: 'A traveller arrives.', opening: 'Snow falls on the gate.' }],
});
const mode = (c: HTMLElement) => within(c.querySelector<HTMLElement>('[data-studio="world-mode"]')!);
function game(extra: Partial<Parameters<typeof WorldPanel>[0]['game'] & object> = {}) {
  return { open: true, state: ready(), onOpen: vi.fn(), onState: vi.fn(), onExport: vi.fn(async () => 'rune.world.json'), ...extra };
}

test('World 게임 연결이 없으면 세계관 탭은 예전처럼 관계도와 목록만 보인다', () => {
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} />);
  expect(container.querySelector('[data-studio="world-mode"]')).toBeNull();
});

test('세계관·World 게임 두 보기 사이를 고르면 onOpen 으로 알린다', () => {
  const link = game({ open: false });
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} game={link} />);
  expect(container.querySelector('[data-studio="world-group"]')).not.toBeNull();
  expect(screen.getByRole('tablist', { name: 'World' })).toHaveAttribute('data-studio', 'world-mode');
  fireEvent.click(mode(container).getByRole('tab', { name: 'World game' }));
  expect(link.onOpen).toHaveBeenCalledWith(true);
});

test('열려 있으면 관계도 대신 World 게임 편집기가 보이고, 고칠 때마다 onState 로 넘긴다', () => {
  const link = game();
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} game={link} />);
  expect(container.querySelector('[data-studio="world-group"]')).toBeNull();
  expect(container.querySelector('[data-studio="world-game"]')).not.toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  fireEvent.click(screen.getByRole('radio', { name: /Teen/ }));
  expect(link.onState).toHaveBeenLastCalledWith(expect.objectContaining({ tierChosen: true }));
  fireEvent.click(mode(container).getByRole('tab', { name: 'World' }));
  expect(link.onOpen).toHaveBeenCalledWith(false);
});

test('등급을 고른 뒤 내보내기는 그 상태를 onExport 로 보내고 저장한 파일 이름을 알린다', async () => {
  vi.useRealTimers();
  const link = game();
  const { container } = render(<WorldPanel pack={pack} assetUrl={() => undefined} game={link} />);
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  const button = screen.getByRole('button', { name: 'Export world.json' });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole('radio', { name: /Teen/ }));
  expect(button).toBeEnabled();
  await act(async () => { fireEvent.click(button); });
  expect(link.onExport).toHaveBeenCalledWith(expect.objectContaining({ doc: expect.objectContaining({ tier: 'teen' }) }));
  expect(within(container.querySelector<HTMLElement>('[data-studio="world-export-note"]')!).getByText('Exported as rune.world.json')).toBeInTheDocument();
});

test('내보내기가 실패하면 그 사유를 같은 자리에 보이고, 취소하면 아무것도 알리지 않는다', async () => {
  vi.useRealTimers();
  const failing = game({ state: { ...ready() }, onExport: vi.fn(async () => { throw new Error("Error invoking remote method 'plugins': WorldExportError: tier: tier_required [world_tier_required]"); }) });
  const first = render(<WorldPanel pack={pack} assetUrl={() => undefined} game={failing} />);
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  fireEvent.click(screen.getByRole('radio', { name: /Teen/ }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export world.json' })); });
  // IPC 를 지난 main 거절도 코드가 아니라 이 화면 언어(en)의 문구로 보인다.
  expect(first.container.querySelector('[data-studio="world-export-note"]')).toHaveTextContent('Choose a rating to export.');
  expect(first.container.querySelector('[data-studio="world-export-note"]')).not.toHaveTextContent('tier_required');
  first.unmount();
  const invalid = game({ state: { ...ready() }, onExport: vi.fn(async () => { throw new Error('name: required [world_invalid]'); }) });
  const broken = render(<WorldPanel pack={pack} assetUrl={() => undefined} game={invalid} />);
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  fireEvent.click(screen.getByRole('radio', { name: /Teen/ }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export world.json' })); });
  // main 의 검사 거절은 main 이 본 칸을 함께 보인다(편집기 검사와 판정이 갈려도 고칠 칸을 안다). 꼬리 코드는 보이지 않는다.
  expect(broken.container.querySelector('[data-studio="world-export-note"]')).toHaveTextContent('Could not export. Fields to fix: name: required');
  expect(broken.container.querySelector('[data-studio="world-export-note"]')).not.toHaveTextContent('world_invalid');
  broken.unmount();
  const cancelled = game({ onExport: vi.fn(async () => undefined) });
  const second = render(<WorldPanel pack={pack} assetUrl={() => undefined} game={cancelled} />);
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  fireEvent.click(screen.getByRole('radio', { name: /Teen/ }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Export world.json' })); });
  expect(cancelled.onExport).toHaveBeenCalledOnce();
  expect(second.container.querySelector('[data-studio="world-export-note"]')).toBeNull();
});

test('World 올리기 연결(publish)을 넘기면 편집기 검사 칸의 내보내기 아래에 올리기 줄이 보인다', async () => {
  vi.useRealTimers();
  const api = {
    status: vi.fn(async () => ({ configured: true, signedIn: false })), signIn: vi.fn(), cancelSignIn: vi.fn(), signOut: vi.fn(),
    preview: vi.fn(), submit: vi.fn(), submissions: vi.fn(), unpublish: vi.fn(),
  };
  render(<WorldPanel pack={pack} assetUrl={() => undefined} game={game({ publish: { api, workId: 'rune' } })} />);
  fireEvent.click(screen.getByRole('tab', { name: /Rating & check/ }));
  expect(await screen.findByRole('button', { name: 'Sign in to World' })).toBeInTheDocument();
  expect(screen.getByText('Publish to World')).toBeInTheDocument();
  expect(api.status).toHaveBeenCalled();
});

test('처음 여는 World 게임은 팩을 변환한 문서로 시작하되 등급은 작가가 고르게 비워 둔다', () => {
  const state = worldGameSeed({ ...pack, manifest: { ...pack.manifest, rating: '19' } });
  expect(state.doc.name).toBe('Rune');
  expect(state.doc.npcs.map(npc => npc.name)).toEqual(['Rowan', 'Mira', 'Tamsin']);
  expect(state.doc.tier).toBeUndefined();
  expect(state.tierChosen).toBe(false);
  expect(state.exportDisabled).toBe(true);
});
