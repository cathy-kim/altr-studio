// Studio 채팅의 실제 모델 길을 끝까지 잇는다: studio-chat → 실제 편집기(studio-editor)의 revisePack → draft-model → 연결부,
// 모델이 draw 를 요청하면 studio-draw 의 실제 플러그인 길 → 가짜 그림 호스트가 팩 assets 에 그림을 넣고 그 경로가 reply.images 로 돌아온다.
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { loadPack, type ChatRequest, type Connector, type InstalledPlugin, type Plan, type RunEvent, type StudioChatInput } from '@opencharacter/core/studio';
import { nodePackFs, scaffoldPack } from '@opencharacter/node/studio';
import { createStudioChat } from './studio-chat.ts';
import { createStudioDraw, type DrawPlugins } from './studio-draw.ts';
import { studioEditor } from './studio-editor.ts';
import { CHAT_DEPTH } from './draft-model.ts';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const record = { runId: 'p1', steps: [], budgetBefore: { steps: 0, inputTokens: 0, repeats: 0, milliwon: 0 }, budgetAfter: { steps: 0, inputTokens: 0, repeats: 0, milliwon: 0 }, approvals: [], skipped: [] };
const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });

async function desktop(answer: object) {
  const home = await mkdtemp(join(tmpdir(), 'oc-chat-model-'));
  dirs.push(home);
  await scaffoldPack(join(home, 'packs', 'pack-a'), { id: 'pack-a', name: 'Model path', kind: 'story' });
  const requests: ChatRequest[] = [];
  const connector: Connector = { id: 'chatgpt', async *stream(req) {
    requests.push(req);
    yield { type: 'text', delta: JSON.stringify(answer) };
    yield { type: 'done', usage: { input: 500, output: 20 } };
  } };
  const editor = studioEditor(home, { connections: async () => [{ id: 'chatgpt', connected: true }], connectorFor: () => connector, modelFor: async () => 'test' });
  const request = { packId: 'pack-a' };
  // 가짜 그림 호스트: 설치된 장면 그림 플러그인처럼 계획·실행하고, 갤러리 저장 단계가 실제 편집기로 팩 assets 에 PNG 를 넣는다.
  const prompts: string[] = [];
  let listener: ((event: RunEvent & { runId: string }) => void) | undefined;
  let n = 0;
  const plugins: DrawPlugins = {
    list: async () => [{ id: 'scene-image', command: '/scene', enabled: true }] as InstalledPlugin[],
    async plan(request) {
      prompts.push(request.text);
      return { runId: 'p' + ++n, goal: 'draw', steps: [{ stepId: 's1' } as Plan['steps'][number]], estimateTotalKrw: 0 };
    },
    async run(plan) {
      const path = await editor.importImage!(request.packId, PNG);
      listener?.({ type: 'tool', runId: plan.runId, call: { id: 'c1', name: 'studio.save_image', input: {} },
        result: { toolCallId: 'c1', name: 'studio.save_image', content: path, isError: false, status: 'ok' } });
      listener?.({ type: 'done', runId: plan.runId, stop: 'completed', record: { ...record, runId: plan.runId } });
      return { runId: plan.runId };
    },
    cancel: async () => undefined,
    onEvent: fn => { listener = fn; return () => { listener = undefined; }; },
  };
  const draw = createStudioDraw({ plugins, importImage: (id, dataUrl) => editor.importImage!(id, dataUrl) });
  const chat = createStudioChat({
    getPack: async id => { const loaded = await loadPack(nodePackFs(), join(home, 'packs', id)); return loaded.ok ? loaded.pack : null; },
    revisePack: editor.revisePack!.bind(editor), draw: input => draw.run(input), cancelDraw: runId => draw.cancel(runId),
  });
  return { home, chat, requests, prompts };
}

const input: StudioChatInput = { runId: 'turn-1', packId: 'pack-a', provider: 'chatgpt', input: ['draw her at the door'], context: [], plan: false };

test('모델이 그림을 요청한 턴은 실제 그림 길로 그려 팩 assets 에 넣고 그 경로를 reply.images 로 돌려준다', async () => {
  const { home, chat, prompts } = await desktop({ reply: 'Here she is.', draw: ['Seoha at the shop door'] });
  const reply = await chat.run(input);
  expect(reply.answer).toBe('Here she is.');
  expect(reply.steps).toContain('draw');
  expect(reply.questions).toBeUndefined();
  expect(reply.images).toHaveLength(1);
  const path = reply.images![0]!;
  expect(path).toMatch(/^assets\/generated-[\w-]+\.png$/);
  expect((await stat(join(home, 'packs', 'pack-a', path))).isFile()).toBe(true);
  expect(prompts).toEqual(['/scene Seoha at the shop door']);
  expect(reply.usage).toEqual({ inputTokens: 500, outputTokens: 20 });
});

test('채팅의 생각 깊이가 실제 모델 요청의 생각 강도와 지시에 실린다', async () => {
  const { chat, requests } = await desktop({ reply: 'ok' });
  await chat.run({ ...input, runId: 't-fast', depth: 'fast' });
  await chat.run({ ...input, runId: 't-normal' });
  await chat.run({ ...input, runId: 't-deep', depth: 'deep' });
  expect(requests.map(r => r.reasoningEffort)).toEqual(['low', undefined, 'high']);
  expect(requests[0]!.system).toContain(CHAT_DEPTH.fast.hint.trim());
  expect(requests[2]!.system).toContain(CHAT_DEPTH.deep.hint.trim());
  expect(requests[1]!.system).not.toContain(CHAT_DEPTH.deep.hint.trim());
  expect(requests[1]!.system).not.toContain(CHAT_DEPTH.fast.hint.trim());
});
