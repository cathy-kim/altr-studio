import { expect, test } from 'vitest';
import { applyChange, askQuestions, chatReducer, EMPTY_CHAT, mentionQuery, slashQuery, workedSeconds, type ChatState } from './chat-turns.ts';

const run = (state: ChatState, ...actions: Parameters<typeof chatReducer>[1][]) => actions.reduce(chatReducer, state);

test('sending while idle starts a running turn', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'make a story', now: 1000 });
  expect(s.turns).toHaveLength(1);
  expect(s.turns[0]).toMatchObject({ id: 't1', input: ['make a story'], status: 'running' });
  expect(s.queue).toEqual([]);
});

test('sending while a turn runs queues the text', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 0 }, { type: 'send', id: 'q1', text: 'b', now: 1 });
  expect(s.turns).toHaveLength(1);
  expect(s.queue).toEqual([{ id: 'q1', text: 'b' }]);
});

test('finished turn folds its steps and reports worked seconds', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 1000 }, { type: 'step', label: 'read pack' }, { type: 'finish', now: 13400 });
  const turn = s.turns[0];
  if (!turn) throw new Error('no turn');
  expect(turn.status).toBe('done');
  expect(turn.expanded).toBe(false);
  expect(turn.steps).toEqual(['read pack']);
  expect(workedSeconds(turn)).toBe(12);
});

test('toggling a finished turn opens and closes its steps', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 0 }, { type: 'finish', now: 1 }, { type: 'toggle', id: 't1' });
  expect(s.turns[0]?.expanded).toBe(true);
  expect(chatReducer(s, { type: 'toggle', id: 't1' }).turns[0]?.expanded).toBe(false);
});

test('when a turn finishes the next queued text starts the next turn', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 0 }, { type: 'send', id: 'q1', text: 'b', now: 1 }, { type: 'finish', now: 2 });
  expect(s.turns.map(t => t.status)).toEqual(['done', 'running']);
  expect(s.turns[1]).toMatchObject({ id: 'q1', input: ['b'] });
  expect(s.queue).toEqual([]);
});

test('apply now leaves the queue and joins the next turn input', () => {
  const s = run(EMPTY_CHAT,
    { type: 'send', id: 't1', text: 'a', now: 0 },
    { type: 'send', id: 'q1', text: 'b', now: 1 },
    { type: 'send', id: 'q2', text: 'c', now: 1 },
    { type: 'applyNow', id: 'q2' });
  expect(s.queue.map(q => q.id)).toEqual(['q1']);
  expect(s.carry).toEqual(['c']);
  const next = chatReducer(s, { type: 'finish', now: 3 });
  expect(next.turns[1]?.input).toEqual(['c', 'b']);
  expect(next.carry).toEqual([]);
});

test('removing a queued text drops it', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 0 }, { type: 'send', id: 'q1', text: 'b', now: 1 }, { type: 'removeQueued', id: 'q1' });
  expect(s.queue).toEqual([]);
});

test('a failed turn keeps the error and lets the queue continue', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 0 }, { type: 'send', id: 'q1', text: 'b', now: 0 }, { type: 'fail', message: 'boom', now: 5 });
  expect(s.turns[0]).toMatchObject({ status: 'error', error: 'boom' });
  expect(s.turns[1]?.status).toBe('running');
});

test('new conversation empties turns, queue and carry', () => {
  const s = run(EMPTY_CHAT, { type: 'send', id: 't1', text: 'a', now: 0 }, { type: 'send', id: 'q1', text: 'b', now: 0 }, { type: 'reset' });
  expect(s).toEqual(EMPTY_CHAT);
});

test('question cards advance one by one, skip goes straight to approval', () => {
  const deck = askQuestions(['genre?', 'length?']);
  expect(deck.phase).toBe('asking');
  const answered = deck.answer('romance');
  expect(answered.index).toBe(1);
  expect(answered.answers).toEqual(['romance']);
  expect(answered.answer('short').phase).toBe('approve');
  expect(deck.skip().phase).toBe('approve');
});

test('a change card can be undone and reapplied', () => {
  const change = { path: 'story.episodes.0.body', before: 'old', after: 'new', applied: true };
  const undone = applyChange(change, false);
  expect(undone).toEqual({ ...change, applied: false });
  expect(applyChange(undone, true).applied).toBe(true);
});

test('slash and mention queries read the word being typed', () => {
  expect(slashQuery('/cha')).toBe('cha');
  expect(slashQuery('/')).toBe('');
  expect(slashQuery('hello /x')).toBeNull();
  expect(mentionQuery('fix @ep')).toBe('ep');
  expect(mentionQuery('mail a@b')).toBeNull();
  expect(mentionQuery('no mention')).toBeNull();
});
