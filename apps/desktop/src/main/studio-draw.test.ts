import type { InstalledPlugin, Plan, RunEvent } from '@opencharacter/core/studio';
import { expect, test, vi } from 'vitest';
import { createStudioDraw, drawPrompt, type DrawPlugins } from './studio-draw.ts';

const plan: Plan = { runId: 'p1', goal: 'draw', steps: [{ stepId: 's1' } as Plan['steps'][number]], estimateTotalKrw: 0 };
function plugins(events: RunEvent[], installed: Partial<InstalledPlugin>[] = [{ id: 'scene-image', command: '/scene', enabled: true }]) {
  let listener: ((event: RunEvent & { runId: string }) => void) | undefined;
  const api: DrawPlugins = {
    list: async () => installed as InstalledPlugin[],
    plan: vi.fn(async () => plan),
    run: vi.fn(async () => { for (const e of events) listener?.({ ...e, runId: 'p1' }); return { runId: 'p1' }; }),
    cancel: vi.fn(async () => undefined),
    onEvent: fn => { listener = fn; return () => { listener = undefined; }; },
  };
  return api;
}
const record = { runId: 'p1', steps: [], budgetBefore: { steps: 0, inputTokens: 0, repeats: 0, milliwon: 0 }, budgetAfter: { steps: 0, inputTokens: 0, repeats: 0, milliwon: 0 }, approvals: [], skipped: [] };
const input = { runId: 'd1', packId: 'shop', provider: 'chatgpt' as const, prompt: 'rain at the door' };

test('draws through the installed picture plugin and returns the path its gallery save step wrote', async () => {
  const api = plugins([
    { type: 'tool', call: { id: 'c1', name: 'studio.save_image', input: {} }, result: { toolCallId: 'c1', name: 'studio.save_image', content: 'assets/generated-1.png', isError: false, status: 'ok' } },
    { type: 'done', stop: 'completed', record },
  ]);
  const draw = createStudioDraw({ plugins: api, importImage: vi.fn() });
  await expect(draw.run(input)).resolves.toBe('assets/generated-1.png');
  expect(api.plan).toHaveBeenCalledWith(expect.objectContaining({ text: '/scene rain at the door', projectId: 'shop', connection: 'chatgpt' }));
  expect(api.run).toHaveBeenCalledWith(plan, ['s1']);
});

test('a provider that cannot draw fails with its own reason, and no picture plugin fails before planning', async () => {
  const refused = plugins([
    { type: 'tool', call: { id: 'c1', name: 'create_image', input: {} }, result: { toolCallId: 'c1', name: 'create_image', content: 'This connection cannot make images.', isError: true, status: 'error' } },
    { type: 'done', stop: 'error', record },
  ]);
  await expect(createStudioDraw({ plugins: refused, importImage: vi.fn() }).run(input)).rejects.toThrow('This connection cannot make images.');
  const stopped = plugins([{ type: 'done', stop: 'error', record: { ...record, connectorError: { kind: 'rate_limit' } } }]);
  await expect(createStudioDraw({ plugins: stopped, importImage: vi.fn() }).run(input)).rejects.toThrow('rate_limit');
  const none = plugins([], []);
  await expect(createStudioDraw({ plugins: none, importImage: vi.fn() }).run(input)).rejects.toThrow();
  expect(none.plan).not.toHaveBeenCalled();
});

test('the e2e fake imports a small picture, and a prompt with ! fails', async () => {
  const importImage = vi.fn(async () => 'assets/imported.png');
  const draw = createStudioDraw({ importImage }, { fake: { ms: 0 } });
  await expect(draw.run(input)).resolves.toBe('assets/imported.png');
  expect(importImage).toHaveBeenCalledWith('shop', expect.stringMatching(/^data:image\/png;base64,/));
  await expect(draw.run({ ...input, prompt: 'no!' })).rejects.toThrow();
});

test('the art style, aspect ratio and target reach the drawing input, and a targeted picture is kept as a new version', async () => {
  const api = plugins([
    { type: 'tool', call: { id: 'c1', name: 'studio.save_image', input: {} }, result: { toolCallId: 'c1', name: 'studio.save_image', content: 'assets/generated-2.png', isError: false, status: 'ok' } },
    { type: 'done', stop: 'completed', record },
  ]);
  const recordImage = vi.fn(async () => undefined);
  const draw = createStudioDraw({ plugins: api, importImage: vi.fn(), recordImage });
  const target = { kind: 'character' as const, id: 'seoha', expression: 'smile' };
  await expect(draw.run({ ...input, target, style: 'soft watercolor', aspect: '3:4' })).resolves.toBe('assets/generated-2.png');
  expect(api.plan).toHaveBeenCalledWith(expect.objectContaining({
    text: '/scene rain at the door\nPurpose: character portrait (smile)\nArt style: soft watercolor\nAspect ratio: 3:4' }));
  expect(recordImage).toHaveBeenCalledWith('shop', target, 'assets/generated-2.png');
  // 대상이 없으면 버전 목록에 쌓지 않는다.
  await draw.run(input);
  expect(recordImage).toHaveBeenCalledTimes(1);
  expect(drawPrompt({ ...input, target: { kind: 'cover' } })).toBe('rain at the door\nPurpose: cover image');
});

test('cancelling while planning never starts the drawing, and a refused run leaves no event listener behind', async () => {
  let release!: () => void;
  const api = plugins([]);
  api.plan = vi.fn(() => new Promise<Plan>(resolve => { release = () => resolve(plan); }));
  const draw = createStudioDraw({ plugins: api, importImage: vi.fn() });
  const running = draw.run(input);
  await new Promise(resolve => setTimeout(resolve, 0));
  await draw.cancel('d1');
  release();
  await expect(running).rejects.toThrow();
  expect(api.run).not.toHaveBeenCalled();
  expect(api.cancel).toHaveBeenCalledWith('p1');

  let listeners = 0;
  const refusing: DrawPlugins = { ...plugins([]), run: vi.fn(async () => { throw new Error('not enough credits'); }),
    onEvent: () => { listeners += 1; return () => { listeners -= 1; }; } };
  const refused = createStudioDraw({ plugins: refusing, importImage: vi.fn() });
  for (let i = 0; i < 3; i++) await expect(refused.run({ ...input, runId: 'r' + i })).rejects.toThrow('not enough credits');
  expect(listeners).toBe(0);
});
