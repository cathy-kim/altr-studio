import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { changeValue, type ChangeRecord } from '../state/chat-turns.ts';
import type { ChatRequest, ChatResult, ChatRunIO, ChatRunner } from './chat-model.ts';
import { StudioChat, type StudioChatProps } from './StudioChat.tsx';

beforeEach(() => { setLocale('en'); });
afterEach(() => { setLocale('ko'); });

interface Call { req: ChatRequest; io: ChatRunIO; resolve: (r: ChatResult) => void; reject: (e: Error) => void }
function controlled() {
  const calls: Call[] = [];
  const run: ChatRunner = (req, io) => new Promise<ChatResult>((resolve, reject) => { calls.push({ req, io, resolve, reject }); });
  return { run, calls };
}

const sel = (c: HTMLElement, name: string) => c.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const all = (c: HTMLElement, name: string) => [...c.querySelectorAll<HTMLElement>('[data-studio="' + name + '"]')];

function setup(over: Partial<StudioChatProps> = {}) {
  const { run, calls } = controlled();
  const onApplyChanges = vi.fn();
  const props: StudioChatProps = {
    thread: 'Thread', run, onApplyChanges, providers: [{ id: 'claude', name: 'Claude' }], provider: 'claude', onProvider: vi.fn(),
    mentions: ['Hero', 'Episode 1'], history: [{ id: 'h1', title: 'Older talk', when: 'Yesterday' }], ...over,
  };
  const view = render(<StudioChat {...props} />);
  return { ...view, calls, onApplyChanges, props };
}

async function say(c: HTMLElement, text: string) {
  const box = sel(c, 'chat-input') as HTMLTextAreaElement;
  await userEvent.type(box, text);
  await userEvent.keyboard('{Enter}');
}

test('a finished turn folds to "worked for", and each click opens or closes its steps', async () => {
  const { container, calls } = setup();
  await say(container, 'make it darker');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.req.input).toEqual(['make it darker']);
  expect(calls[0]?.req.provider).toBe('claude');
  act(() => { calls[0]?.io.step('Read the script'); });
  expect(container).toHaveTextContent('Read the script');
  await act(async () => { calls[0]?.resolve({ answer: 'Done editing.' }); });
  const worked = sel(container, 'worked')!;
  expect(worked).toHaveTextContent(/worked/i);
  expect(sel(container, 'turn-steps')).toBeNull();
  await userEvent.click(worked);
  expect(sel(container, 'turn-steps')).toHaveTextContent('Read the script');
  await userEvent.click(worked);
  expect(sel(container, 'turn-steps')).toBeNull();
  expect(container).toHaveTextContent('Done editing.');
  assertNoHangul(container, 'en');
});

test('question cards page through, skip leads to the approval card, and allow always holds for the thread', async () => {
  const { container, calls } = setup();
  await say(container, 'redo episode 2');
  const q = [{ title: 'Which range?', options: [{ label: 'Only this', desc: 'Others stay' }, { label: 'And after' }] },
    { title: 'Redraw?', options: [{ label: 'Redraw' }, { label: 'Text only' }] }];
  let answers: readonly string[] | null | undefined;
  act(() => { void calls[0]?.io.ask(q).then(a => { answers = a; }); });
  expect(sel(container, 'qcard')).toHaveTextContent('Which range?');
  expect(sel(container, 'qcard')).toHaveTextContent('1 / 2');
  await userEvent.click(all(container, 'qcard-opt')[0]!);
  expect(sel(container, 'qcard')).toHaveTextContent('Redraw?');
  await userEvent.click(sel(container, 'qcard-skip')!);
  expect(answers).toBeNull();
  expect(sel(container, 'qcard')).toBeNull();

  let decision: string | undefined;
  act(() => { void calls[0]?.io.approve({ count: 1, credits: 10 }).then(d => { decision = d; }); });
  expect(sel(container, 'approve')).toHaveTextContent('10');
  await userEvent.click(sel(container, 'approve-always')!);
  expect(decision).toBe('always');
  expect(sel(container, 'approve')).toBeNull();
  let again: string | undefined;
  await act(async () => { again = await calls[0]?.io.approve({ count: 1, credits: 10 }); });
  expect(again).toBe('always');
  expect(sel(container, 'approve')).toBeNull();
});

test('messages sent while running queue; apply now carries one into the next turn and x drops another', async () => {
  const { container, calls } = setup();
  await say(container, 'first');
  await say(container, 'second');
  await say(container, 'third');
  expect(calls).toHaveLength(1);
  expect(all(container, 'queued').map(q => q.textContent)).toEqual([expect.stringContaining('second'), expect.stringContaining('third')]);
  await userEvent.click(all(container, 'queued-apply')[0]!);
  expect(all(container, 'queued')).toHaveLength(1);
  await userEvent.click(sel(container, 'queued-remove')!);
  expect(all(container, 'queued')).toHaveLength(0);
  await act(async () => { calls[0]?.resolve({ answer: 'ok' }); });
  expect(calls).toHaveLength(2);
  expect(calls[1]?.req.input).toEqual(['second']);
});

test('the next queued message starts by itself when a turn ends, and stop ends a turn', async () => {
  const { container, calls } = setup();
  await say(container, 'first');
  await say(container, 'later one');
  await act(async () => { calls[0]?.resolve({ answer: 'ok' }); });
  expect(calls[1]?.req.input).toEqual(['later one']);
  expect(sel(container, 'stop')).not.toBeNull();
  await userEvent.click(sel(container, 'stop')!);
  expect(calls[1]?.req.signal.aborted).toBe(true);
  expect(sel(container, 'turn-error')).toHaveTextContent(/stopped/i);
  expect(sel(container, 'stop')).toBeNull();
});

test('slash opens commands, /plan toggles plan mode, and @ adds a context chip sent with the turn', async () => {
  const { container, calls } = setup();
  const box = sel(container, 'chat-input') as HTMLTextAreaElement;
  await userEvent.type(box, '/');
  expect(all(container, 'slash-row').length).toBeGreaterThan(0);
  await userEvent.type(box, 'pl');
  expect(all(container, 'slash-row')).toHaveLength(1);
  await userEvent.keyboard('{Enter}');
  expect(sel(container, 'plan-chip')).not.toBeNull();
  expect(box.value).toBe('');

  await userEvent.type(box, 'fix @Her');
  await userEvent.click(all(container, 'mention-row')[0]!);
  expect(all(container, 'ctx-chip').map(c => c.textContent)).toEqual(['Hero']);
  expect(box.value).toBe('fix ');
  await userEvent.type(box, 'voice{Enter}');
  expect(calls[0]?.req).toMatchObject({ input: ['fix voice'], context: ['Hero'], plan: true });
  expect(all(container, 'ctx-chip')).toHaveLength(0);
});

test('pinned context from other panels shows as chips and is consumed on send', async () => {
  const onDropContext = vi.fn();
  const { container, calls } = setup({ context: [{ key: 'pick', label: 'Hero line' }], onDropContext });
  expect(sel(container, 'ctx-chip')).toHaveTextContent('Hero line');
  await say(container, 'softer');
  expect(calls[0]?.req.context).toEqual(['Hero line']);
  expect(onDropContext).toHaveBeenCalledWith('pick');
});

test('the model chip lists only the connected subscription', async () => {
  const onProvider = vi.fn();
  const { container } = setup({ onProvider });
  const chip = sel(container, 'model-chip')!;
  expect(chip).toHaveTextContent('Claude');
  await userEvent.click(chip);
  const rows = all(container, 'model-row');
  expect(rows.map(r => r.dataset.provider)).toEqual(['claude']);
  expect(rows[0]).not.toHaveAttribute('data-off');
  await userEvent.click(all(container, 'depth')[2]!);
  expect(all(container, 'depth')[2]).toHaveAttribute('aria-checked', 'true');
  await userEvent.click(rows[0]!);
  expect(onProvider).toHaveBeenCalledWith('claude');
  expect(sel(container, 'model-pop')).toBeNull();
});

test('undo writes the earlier values back and reapply writes the new ones', async () => {
  const change: ChangeRecord = { path: 'episodes/1.md', before: 'old', after: 'new', applied: true };
  const { container, calls, onApplyChanges } = setup();
  await say(container, 'rewrite');
  await act(async () => { calls[0]?.resolve({ answer: 'ok', changes: [change, { ...change, path: 'b' }] }); });
  const card = sel(container, 'changes')!;
  expect(card).toHaveTextContent('2');
  await userEvent.click(sel(container, 'changes-flip')!);
  expect((onApplyChanges.mock.calls[0]?.[0] as ChangeRecord[]).map(changeValue)).toEqual(['old', 'old']);
  expect(sel(container, 'changes')).toHaveAttribute('data-undone');
  await userEvent.click(sel(container, 'changes-flip')!);
  expect((onApplyChanges.mock.calls[1]?.[0] as ChangeRecord[]).map(changeValue)).toEqual(['new', 'new']);
  expect(sel(container, 'changes')).not.toHaveAttribute('data-undone');
});

test('undo keeps a change the writer edited since and the card says so', async () => {
  const change: ChangeRecord = { path: 'a', before: 'old', after: 'new', applied: true };
  // The owner leaves record b alone (edited by hand since) and answers with it stale and still applied.
  const onApplyChanges = vi.fn((next: readonly ChangeRecord[]) => next.map(r => (r.path === 'b' ? { ...r, applied: true, stale: true } : r)));
  const { container, calls } = setup({ onApplyChanges });
  await say(container, 'rewrite');
  await act(async () => { calls[0]?.resolve({ answer: 'ok', changes: [change, { ...change, path: 'b' }] }); });
  expect(sel(container, 'changes-stale')).toBeNull();
  await userEvent.click(sel(container, 'changes-flip')!);
  expect(sel(container, 'changes')).toHaveAttribute('data-undone');
  expect(sel(container, 'changes-stale')).toHaveTextContent('1');
});

test('history lists earlier talks, and new chat empties the log', async () => {
  const onOpenThread = vi.fn();
  const onNewChat = vi.fn();
  const seed = [{ id: 's1', input: ['make a story'], steps: ['Planned 4 episodes'], startedAt: 0, endedAt: 72_000, answer: 'Placed on the flow tab.' }];
  const { container } = setup({ seed, onOpenThread, onNewChat });
  expect(sel(container, 'worked')).toHaveTextContent('1');
  expect(sel(container, 'worked')).toHaveTextContent('12');
  await userEvent.click(sel(container, 'history')!);
  const pop = sel(container, 'history-pop')!;
  expect(pop).toHaveTextContent('Older talk');
  await userEvent.click(sel(container, 'history-row')!);
  expect(onOpenThread).toHaveBeenCalledWith('h1');
  expect(sel(container, 'history-pop')).toBeNull();
  await userEvent.click(sel(container, 'new-chat')!);
  expect(onNewChat).toHaveBeenCalled();
  expect(sel(container, 'chat-log')!.children).toHaveLength(0);
});

test('a failed turn shows its error, and edit puts the last message back in the box', async () => {
  const { container, calls } = setup();
  await say(container, 'broken ask');
  await act(async () => { calls[0]?.reject(new Error('Provider offline')); });
  expect(sel(container, 'turn-error')).toHaveTextContent('Provider offline');
  fireEvent.click(sel(container, 'edit-resend')!);
  expect((sel(container, 'chat-input') as HTMLTextAreaElement).value).toBe('broken ask');
});

test('Korean copy renders for the chat card', async () => {
  setLocale('ko');
  const { container } = setup();
  expect(screen.getByPlaceholderText('고칠 점을 말하거나 노드를 눌러 보세요')).toBeInTheDocument();
  await userEvent.click(sel(container, 'model-chip')!);
  expect(sel(container, 'model-pop')).toHaveTextContent('내 구독');
});


test('notes show after the turns, an outbox text goes out once, commands go to the owner, and finished turns are kept', async () => {
  const onCommand = vi.fn((cmd: string) => cmd === '/publish');
  const onSnapshot = vi.fn();
  const { container, calls, rerender, props } = setup({ notes: ['Episode 2 detail: warmer'], onCommand, onSnapshot,
    outbox: { id: 'o1', text: 'Redraw the rain', context: ['Episode 2'] } });
  expect(sel(container, 'chat-note')).toHaveTextContent('Episode 2 detail: warmer');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.req.input).toEqual(['Redraw the rain']);
  expect(calls[0]?.req.context).toContain('Episode 2');
  await act(async () => { calls[0]?.resolve({ answer: 'Redrawn.' }); });
  expect(onSnapshot).toHaveBeenLastCalledWith([expect.objectContaining({ input: ['Redraw the rain'], answer: 'Redrawn.', context: ['Episode 2'] })]);
  rerender(<StudioChat {...props} onCommand={onCommand} onSnapshot={onSnapshot} outbox={{ id: 'o1', text: 'Redraw the rain' }} />);
  expect(calls).toHaveLength(1);
  // Enter picks the command from the list, the next Enter sends it.
  await say(container, '/publish');
  await userEvent.keyboard('{Enter}');
  expect(onCommand).toHaveBeenCalledWith('/publish', '');
  expect(calls).toHaveLength(1);
  await say(container, '/later tomorrow');
  expect(onCommand).toHaveBeenCalledWith('/later', 'tomorrow');
  expect(calls).toHaveLength(2);
});

test('a seeded record turn shows its change count without an undo', () => {
  const change: ChangeRecord = { path: 'episodes/e1/goal', before: '', after: 'Meet.', applied: true };
  const { container } = setup({ seed: [{ id: 's1', input: ['A bookshop'], steps: ['Made the flow'], startedAt: 0, endedAt: 72_000,
    answer: 'Put it on the flow tab.', changes: [change], images: ['a.png'], fixed: true }] });
  expect(sel(container, 'changes')).toBeInTheDocument();
  expect(sel(container, 'changes-flip')).toBeNull();
  expect(sel(container, 'worked')).toHaveTextContent('1');
});

test('the plan progress card lists the steps the runner announces and marks the current one', async () => {
  setLocale('en');
  let io: ChatRunIO | undefined;
  let finish: (r: ChatResult) => void = () => undefined;
  const run: ChatRunner = (_req, given) => { io = given; return new Promise(resolve => { finish = resolve; }); };
  const { container } = setup({ run });
  await userEvent.type(sel(container, 'chat-input')!, 'fix it{Enter}');
  await vi.waitFor(() => expect(io).toBeDefined());
  act(() => io!.progress(2, 3, 'Edit', ['Read', 'Edit', 'Draw']));
  const steps = all(container, 'plan-step');
  expect(steps.map(s => s.textContent)).toEqual(['Read', 'Edit', 'Draw']);
  expect(steps[0]).toHaveAttribute('data-done');
  expect(steps[1]).toHaveAttribute('aria-current', 'step');
  expect(steps[2]).not.toHaveAttribute('data-done');
  await act(async () => { finish({ answer: 'done', images: ['img://new.png'] }); });
  expect(sel(container, 'plan-progress')).toBeNull();
  expect(container.querySelector('img[src="img://new.png"]')).not.toBeNull();
});

test('the context ring says when its value is an estimate, and the /later row is listed but cannot be picked', async () => {
  setLocale('en');
  const { container } = setup({ usage: { used: 1000, limit: 200_000, estimated: true } });
  expect(sel(container, 'context-ring')?.getAttribute('title')).toContain('Estimated from the conversation length');
  await userEvent.type(sel(container, 'chat-input')!, '/la');
  const row = all(container, 'slash-row').find(r => r.textContent?.includes('/later'))!;
  expect(row).toBeDisabled();
  expect(row).toHaveTextContent('Coming soon');
});
