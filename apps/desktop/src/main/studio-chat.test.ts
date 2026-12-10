import { expect, test } from 'vitest';
import type { DraftMessage, Pack, StudioChatInput } from '@opencharacter/core/studio';
import { createStudioChat, focusOf } from './studio-chat.ts';

const pack: Pack = {
  manifest: { id: 'shop', version: '1', name: 'Shop', kind: 'story', creator: 'a', rating: 'all', price: 0, license: 'unknown', recommendedProviders: [], tags: [] },
  characters: [{ id: 'seoha', name: 'Seoha', persona: 'Keeps the shop.', speech: 'Short.', greeting: 'Hi.', examples: [] }],
  lore: [],
  story: { variables: [], episodes: [
    { id: 'e1', title: 'Shop', goal: 'Meet.', advanceWhen: 'a' },
    { id: 'e2', title: 'Shop at night', goal: 'Talk.', advanceWhen: 'b' },
  ] },
};
const input: StudioChatInput = { runId: 'r1', packId: 'shop', provider: 'chatgpt', input: ['fix it'], context: [], plan: false };

test('a context chip points at the episode or person it names, longest name first', () => {
  expect(focusOf(pack, ['2화 · Shop at night'])).toEqual(['episodes/e2']);
  expect(focusOf(pack, ['1화 · Shop', 'Seoha'])).toEqual(['episodes/e1', 'characters/seoha']);
  expect(focusOf(pack, ['nothing'])).toEqual([]);
});

test('a turn edits the whole pack through revisePack with the focused places, and plan mode changes nothing', async () => {
  const seen: { messages: DraftMessage[]; focus?: string[] }[] = [];
  const chat = createStudioChat({ getPack: async () => pack, revisePack: async (_id, _p, messages, focus) => {
    seen.push({ messages, focus });
    return { reply: 'done', changes: [{ path: 'episodes/e2/goal', before: 'Talk.', after: 'Talk late.' }] };
  } });
  const reply = await chat.run({ ...input, context: ['Shop at night'] });
  expect(seen[0]?.focus).toEqual(['episodes/e2']);
  expect(seen[0]?.messages[0]?.content).toContain('(Shop at night)');
  expect(reply).toMatchObject({ answer: 'done', steps: ['read', 'edit'], changes: [{ path: 'episodes/e2/goal', after: 'Talk late.' }] });
  const plan = await chat.run({ ...input, runId: 'r2', plan: true });
  expect(plan.changes).toBeUndefined();
  expect(plan.questions).toEqual(['scope']);
});

test('a turn announces its planned steps and the current one for the plan progress card', async () => {
  const chat = createStudioChat({ getPack: async () => pack, revisePack: async () => ({ reply: 'ok', changes: [] }) });
  const seen: { steps: string[]; current: number }[] = [];
  const off = chat.onStep(event => seen.push({ steps: event.steps, current: event.current }));
  await chat.run(input);
  expect(seen).toEqual([{ steps: ['read', 'edit'], current: 0 }, { steps: ['read', 'edit'], current: 1 }]);
  off();
  await chat.run({ ...input, runId: 'r9' });
  expect(seen).toHaveLength(2);
  const fake = createStudioChat({ getPack: async () => pack }, { fake: { ms: 0 } });
  const fakeSeen: number[] = [];
  fake.onStep(event => { if (event.runId === 'r1') fakeSeen.push(event.current); });
  await fake.run(input);
  expect(fakeSeen).toEqual([0, 1]);
});

test('the e2e fake asks two questions, asks for approval and changes the focused episode', async () => {
  const chat = createStudioChat({ getPack: async () => pack }, { fake: { ms: 0 } });
  const reply = await chat.run({ ...input, input: ['why?$+'], context: ['Shop at night'] });
  expect(reply.questions).toHaveLength(2);
  expect(reply.approve).toEqual({ count: 1, credits: 0 });
  expect(reply.changes).toEqual([{ path: 'episodes/e2/goal', before: 'Talk.', after: 'Talk.\nwhy?$+' }]);
  expect((await chat.run({ ...input, runId: 'r3', input: ['plan it'], plan: true })).questions).toEqual(['scope']);
  const person = await chat.run({ ...input, runId: 'r3', input: ['+'] });
  expect(person.changes?.[0]).toMatchObject({ path: 'characters/seoha/persona', characterId: 'seoha', field: 'persona' });
});


test('the real turn returns the provider token usage and draws the pictures the model asked for', async () => {
  const drawn: { runId: string; prompt: string }[] = [];
  const chat = createStudioChat({
    getPack: async () => pack,
    revisePack: async () => ({ reply: 'drawn', changes: [], draw: ['Seoha at the door', 'rainy shop'], usage: { inputTokens: 1200, outputTokens: 80 } }),
    draw: async ({ runId, prompt }) => { drawn.push({ runId, prompt }); return 'assets/generated-' + drawn.length + '.png'; },
  });
  const steps: number[] = [];
  chat.onStep(event => steps.push(event.current));
  const reply = await chat.run(input);
  expect(drawn).toEqual([{ runId: 'r1-draw-0', prompt: 'Seoha at the door' }, { runId: 'r1-draw-1', prompt: 'rainy shop' }]);
  expect(reply).toEqual({ steps: ['read', 'draw'], answer: 'drawn', images: ['assets/generated-1.png', 'assets/generated-2.png'], usage: { inputTokens: 1200, outputTokens: 80 } });
  expect(steps).toEqual([0, 1, 2]);
  // 그리지 못하면 그때까지 그린 그림과 다시 그리기 질문을 돌려준다.
  const failing = createStudioChat({ getPack: async () => pack, revisePack: async () => ({ reply: 'x', changes: [], draw: ['a'] }),
    draw: async () => { throw new Error('This connection cannot make images.'); } });
  expect(await failing.run(input)).toEqual({ steps: ['read', 'draw'], answer: 'x', questions: ['redraw'] });
  // 공급자가 사용량을 주지 않으면 usage 를 싣지 않는다(화면이 추정한다).
  const plain = createStudioChat({ getPack: async () => pack, revisePack: async () => ({ reply: 'ok', changes: [] }) });
  expect((await plain.run(input)).usage).toBeUndefined();
});

test('stopping a turn aborts the model request itself and ends with an empty answer', async () => {
  let seen: AbortSignal | undefined;
  const chat = createStudioChat({ getPack: async () => pack, revisePack: (_id, _p, _m, _f, signal) => new Promise((_resolve, reject) => {
    seen = signal;
    signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }) });
  const running = chat.run(input);
  await new Promise(resolve => setTimeout(resolve, 0));
  await chat.cancel('r1');
  expect(seen?.aborted).toBe(true);
  expect(await running).toEqual({ steps: ['read'], answer: '' });
});

test('the e2e fake draws one picture through the drawing tool when the request has "#", as a model asking to draw would', async () => {
  const drawn: string[] = [];
  const chat = createStudioChat({ getPack: async () => pack, draw: async ({ prompt }) => { drawn.push(prompt); return 'assets/generated-1.png'; } }, { fake: { ms: 0 } });
  const reply = await chat.run({ ...input, input: ['cover #'] });
  expect(drawn).toEqual(['cover #']);
  expect(reply.images).toEqual(['assets/generated-1.png']);
  expect(reply.steps).toContain('draw');
  expect((await chat.run(input)).images).toBeUndefined();
});

test('미리보기에서 짚은 상세 설명 구역 칩은 그 구역(detail/html#id)을 가리키고, e2e 가짜는 상세 설명을 만들거나 그 구역만 고친다', async () => {
  const detailHtml = '<section data-section="profile" data-label="Seoha card"><p>old</p></section><section data-section="tags" data-label="Tags"><p>#rain</p></section>';
  expect(focusOf({ ...pack, detailHtml }, ['Seoha card', 'Shop'])).toEqual(['detail/html#profile', 'episodes/e1']);
  // 같은 이름의 구역이 둘이면 칩 이름에 id 가 붙고, 그 id 의 구역을 가리킨다.
  const twins = '<section data-section="card-a" data-label="Card"><p>a</p></section><section data-section="card-b" data-label="Card"><p>b</p></section>';
  expect(focusOf({ ...pack, detailHtml: twins }, ['Card (card-b)'])).toEqual(['detail/html#card-b']);
  const chat = createStudioChat({ getPack: async () => pack }, { fake: { ms: 0 } });
  const made = await chat.run({ ...input, input: ['상세 설명 만들어 줘'] });
  const html = made.changes?.[0]?.after ?? '';
  expect(made.changes?.[0]).toMatchObject({ path: 'detail/html', before: '' });
  expect(html.match(/<section data-section=/g)).toHaveLength(6);
  expect(html).not.toMatch(/<script|onerror|onclick|javascript:|evil\.example/);
  const focused = createStudioChat({ getPack: async () => ({ ...pack, detailHtml: html }) }, { fake: { ms: 0 } });
  const one = await focused.run({ ...input, input: ['상세 설명 성격에 비 오는 날을 좋아함 넣어 줘'], context: ['인물 프로필 카드'] });
  const next = one.changes?.[0]?.after ?? '';
  expect(next).toContain('비 오는 날을 좋아함');
  expect(next.match(/<section data-section=/g)).toHaveLength(6);
  expect(next.replace(/<section data-section="profile"[\s\S]*?<\/section>/, '')).toBe(html.replace(/<section data-section="profile"[\s\S]*?<\/section>/, ''));
});
