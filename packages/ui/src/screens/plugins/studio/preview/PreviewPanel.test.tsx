import type { StudioPlayInput, StudioPlayTurn } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { packToPreview } from './preview-model.ts';
import { chatPack, storyPack } from './preview.fixture.ts';
import { PreviewPanel } from './PreviewPanel.tsx';
import { PreviewTools } from './PreviewTools.tsx';
import { usePreview, type UsePreviewOptions } from './usePreview.ts';

afterEach(() => { setLocale('ko'); });

function Harness(props: Omit<UsePreviewOptions, 'packId' | 'provider'>) {
  const preview = usePreview({ packId: 'fixture', provider: 'claude', ...props });
  return <div><PreviewTools preview={preview} /><PreviewPanel preview={preview} />
    <output data-testid="played">{String(preview.played)}</output></div>;
}

const sel = (c: HTMLElement, name: string) => c.querySelector<HTMLElement>('[data-studio="' + name + '"]');

test('story preview: choices move the episode and the meter, phone size narrows the stage, restart goes back', async () => {
  setLocale('en');
  const { container } = render(<Harness script={packToPreview(storyPack())} />);
  expect(sel(container, 'vn')).toHaveAttribute('data-episode', 'e1');
  expect(sel(container, 'meter')).toHaveTextContent('Trust 30');
  expect(sel(container, 'ai-play')).toBeDisabled();
  expect(screen.getByTestId('played')).toHaveTextContent('false');

  await userEvent.click(screen.getByRole('button', { name: 'a1' }));
  expect(sel(container, 'vn')).toHaveAttribute('data-episode', 'e2');
  expect(sel(container, 'meter')).toHaveTextContent('Trust 45');
  await userEvent.click(screen.getByRole('button', { name: 'trust < 60' }));
  expect(sel(container, 'vn')).toHaveAttribute('data-episode', 'endB');
  expect(sel(container, 'meter')).toHaveTextContent('Trust 50');
  expect(screen.getByTestId('played')).toHaveTextContent('true');

  await userEvent.click(sel(container, 'phone-size')!);
  expect(sel(container, 'phone-size')).toHaveAttribute('aria-pressed', 'true');
  expect(sel(container, 'vn')).toHaveAttribute('data-phone');

  await userEvent.click(sel(container, 'restart')!);
  expect(sel(container, 'vn')).toHaveAttribute('data-episode', 'e1');
  expect(sel(container, 'meter')).toHaveTextContent('Trust 30');
  assertNoHangul(container, 'en');
});

test('element pick sends the picked line and scene art to the chat as chips', async () => {
  setLocale('en');
  const onPick = vi.fn();
  const { container } = render(<Harness script={packToPreview(storyPack())} onPick={onPick} />);
  const line = container.querySelector<HTMLElement>('.oc-sv5p-vn__line')!;
  await userEvent.click(line);
  expect(onPick).not.toHaveBeenCalled();

  await userEvent.click(sel(container, 'pick')!);
  expect(sel(container, 'pick')).toHaveAttribute('aria-pressed', 'true');
  expect(sel(container, 'preview')).toHaveAttribute('data-picking');
  await userEvent.click(line);
  expect(onPick).toHaveBeenLastCalledWith({ label: 'Episode 1 · Hero: line', target: { type: 'episode', id: 'e1' } });
  await userEvent.click(screen.getByRole('button', { name: 'Episode 1 · Scene art' }));
  expect(onPick).toHaveBeenLastCalledWith({ label: 'Episode 1 · Scene art', target: { type: 'episode', id: 'e1' } });
});

test('AI play runs the connected model, shows it is playing, and can be stopped', async () => {
  setLocale('en');
  let finish: (turns: StudioPlayTurn[]) => void = () => {};
  const play = vi.fn((_input: StudioPlayInput) => new Promise<StudioPlayTurn[]>(resolve => { finish = resolve; }));
  const cancelPlay = vi.fn(async () => {});
  const { container } = render(<Harness script={packToPreview(storyPack())} play={play} cancelPlay={cancelPlay} />);
  await userEvent.click(sel(container, 'ai-play')!);
  expect(play).toHaveBeenCalledWith(expect.objectContaining({ packId: 'fixture', provider: 'claude', characterId: 'hero', maxTurns: 12 }));
  expect(sel(container, 'ai-playing')).not.toBeNull();
  expect(sel(container, 'ai-play')).toHaveAttribute('aria-pressed', 'true');

  await userEvent.click(sel(container, 'ai-play')!);
  const runId = play.mock.calls[0]![0].runId;
  expect(cancelPlay).toHaveBeenCalledWith(runId);
  await act(async () => { finish([{ reader: 'go', reply: 'ok', episodeId: 'e2', variables: { trust: 70 } }]); });
  await waitFor(() => expect(sel(container, 'ai-playing')).toBeNull());
  expect(sel(container, 'vn')).toHaveAttribute('data-episode', 'e2');
  expect(sel(container, 'meter')).toHaveTextContent('Trust 70');
});

test('character chat preview: the reply changes the expression and the closeness stage', async () => {
  setLocale('en');
  const talk = vi.fn(async () => ({ reply: 'Nice to meet you', face: 'shy' as const, value: 45 }));
  const onPick = vi.fn();
  const { container } = render(<Harness script={packToPreview(chatPack())} talk={talk} onPick={onPick} />);
  expect(sel(container, 'ai-play')).toBeNull();
  expect(sel(container, 'phone-size')).toBeNull();
  expect(sel(container, 'expr')).toHaveAttribute('data-expr', 'calm');
  expect(sel(container, 'expr')).toHaveTextContent('Calm');
  expect(sel(container, 'meter')).toHaveTextContent('Closeness 20');
  expect(sel(container, 'preview-where')).toHaveTextContent('Stranger');

  await userEvent.type(screen.getByRole('textbox', { name: 'Say something to Hero' }), 'hi{Enter}');
  expect(talk).toHaveBeenCalledWith('hi', [expect.objectContaining({ from: 'me', text: 'hi' })]);
  await waitFor(() => expect(screen.getByText('Nice to meet you')).toBeInTheDocument());
  expect(sel(container, 'expr')).toHaveAttribute('data-expr', 'shy');
  expect(sel(container, 'meter')).toHaveTextContent('Closeness 45');
  expect(sel(container, 'preview-where')).toHaveTextContent('Friend');

  await userEvent.click(sel(container, 'pick')!);
  await userEvent.click(screen.getByText('Nice to meet you'));
  expect(onPick).toHaveBeenLastCalledWith({ label: expect.stringContaining('Hero'), target: { type: 'character', id: 'hero' } });

  await userEvent.click(sel(container, 'restart')!);
  expect(screen.queryByText('Nice to meet you')).toBeNull();
  expect(sel(container, 'expr')).toHaveAttribute('data-expr', 'calm');
  assertNoHangul(container, 'en');
});

test('nothing to preview shows the empty line', () => {
  setLocale('en');
  const { container } = render(<Harness script={null} />);
  expect(sel(container, 'preview-empty')).toHaveTextContent('Nothing to preview yet');
});
