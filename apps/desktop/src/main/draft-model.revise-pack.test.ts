import { expect, test } from 'vitest';
import type { Connector, Pack } from '@opencharacter/core/studio';
import { createDraftModel } from './draft-model.ts';

const pack: Pack = {
  manifest: { id: 'shop', version: '1', name: 'Shop', kind: 'story', creator: 'a', rating: 'all', price: 0, license: 'unknown', recommendedProviders: [], tags: [] },
  characters: [{ id: 'seoha', name: 'Seoha', persona: 'Keeps the shop.', speech: 'Short.', greeting: 'Hi.', examples: [] }],
  lore: [{ id: 'town', keys: ['town'], content: 'A small town.' }],
  story: { variables: [], episodes: [{ id: 'e1', title: 'One', goal: 'Meet.', advanceWhen: 'a' }] },
};
function model(answer: unknown) {
  const sent: string[] = [];
  const connector: Connector = { id: 'chatgpt', async *stream(req) { sent.push(JSON.stringify(req.messages)); yield { type: 'text', delta: JSON.stringify(answer) }; } };
  return { sent, model: createDraftModel('/tmp/none', { connections: async () => [{ id: 'chatgpt', connected: true }], connectorFor: () => connector, modelFor: async () => 'test' }) };
}

test('a pack-wide edit keeps only editable, changed, unique places and records before and after', async () => {
  const { model: m, sent } = model({ reply: 'ok', changes: [
    { path: 'episodes/e1/goal', text: 'Meet again.' },
    { path: 'lore/town/content', text: 'A big city.' },
    { path: 'characters/seoha/persona', text: 'Keeps the shop.' },
    { path: 'episodes/e1/goal', text: 'Twice.' },
    { path: 'manifest/name', text: 'Hacked' },
    { path: 'episodes/e1/advanceWhen', text: '' },
  ] });
  const result = await m.revisePack(pack, 'chatgpt', [{ role: 'user', content: 'fix' }], ['episodes/e1']);
  expect(result.reply).toBe('ok');
  expect(result.changes).toEqual([
    { path: 'episodes/e1/goal', before: 'Meet.', after: 'Meet again.' },
    { path: 'lore/town/content', before: 'A small town.', after: 'A big city.' },
  ]);
  expect(sent[0]).toContain('episodes/e1');
});

test('a character field change keeps the old character and field names', async () => {
  const { model: m } = model({ reply: 'ok', changes: [{ path: 'characters/seoha/speech', text: 'Long.' }] });
  const result = await m.revisePack(pack, 'chatgpt', [{ role: 'user', content: 'fix' }]);
  expect(result.changes).toEqual([{ path: 'characters/seoha/speech', before: 'Short.', after: 'Long.', characterId: 'seoha', field: 'speech' }]);
});

test('the provider usage, the requested drawings and the stop signal pass through the model call', async () => {
  const signals: (AbortSignal | undefined)[] = [];
  const connector: Connector = { id: 'chatgpt', async *stream(_req, signal) {
    signals.push(signal);
    yield { type: 'text', delta: JSON.stringify({ reply: 'ok', draw: ['  Seoha in the rain  ', 3, '', 'second', 'third'] }) };
    yield { type: 'done', usage: { input: 900, output: 40 } };
  } };
  const m = createDraftModel('/tmp/none', { connections: async () => [{ id: 'chatgpt', connected: true }], connectorFor: () => connector, modelFor: async () => 'test' });
  const controller = new AbortController();
  const result = await m.revisePack(pack, 'chatgpt', [{ role: 'user', content: 'draw her' }], [], controller.signal);
  expect(signals[0]).toBe(controller.signal);
  expect(result.draw).toEqual(['Seoha in the rain', 'second']);
  expect(result.usage).toEqual({ inputTokens: 900, outputTokens: 40 });
  // 사용량을 알리지 않는 공급자는 usage 가 없다(화면이 추정을 유지한다).
  const { model: quiet } = model({ reply: 'ok' });
  const plain = await quiet.revisePack(pack, 'chatgpt', [{ role: 'user', content: 'fix' }]);
  expect(plain.usage).toBeUndefined();
  expect(plain.draw).toBeUndefined();
});

test('상세 HTML(detail/html)은 정화한 글로 바꾸고, 짚은 구역이 있으면 그 구역만 바꾼다. 지침과 그림 목록을 모델에 준다', async () => {
  const withImages: Pack = { ...pack, manifest: { ...pack.manifest, cover: 'assets/cover.png' }, characters: [{ ...pack.characters[0]!, portrait: 'assets/seoha.webp' }] };
  const html = '<style>h1{color:#c90}</style><section data-section="title" data-label="Title"><h1>Shop</h1><script>alert(1)</script><img src="https://evil.example/x.png"></section>'
    + '<section data-section="profile" data-label="Profile"><p onclick="alert(1)">Seoha</p></section>';
  const { model: m, sent } = model({ reply: 'ok', changes: [{ path: 'detail/html', text: html }] });
  const made = await m.revisePack(withImages, 'chatgpt', [{ role: 'user', content: 'make the detail page' }]);
  const after = made.changes[0]!.after;
  expect(made.changes).toMatchObject([{ path: 'detail/html', before: '' }]);
  expect(after).toContain('<section data-section="profile" data-label="Profile"><p>Seoha</p></section>');
  expect(after).not.toMatch(/script|onclick|evil\.example/);
  expect(sent[0]).toContain('detail/html');
  expect(sent[0]).toContain('assets/seoha.webp');

  const { model: one } = model({ reply: 'ok', changes: [{ path: 'detail/html', text: '<section data-section="title"><h1>Bad</h1></section><section data-section="profile" data-label="Profile"><p>Seoha · 26</p></section>' }] });
  const edited = await one.revisePack({ ...withImages, detailHtml: after }, 'chatgpt', [{ role: 'user', content: 'age' }], ['detail/html#profile']);
  expect(edited.changes[0]!.after).toContain('<h1>Shop</h1>');
  expect(edited.changes[0]!.after).toContain('<p>Seoha · 26</p>');
  expect(edited.changes[0]!.after).not.toContain('Bad');
});
