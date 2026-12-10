import { expect, test, vi } from 'vitest';
import { createPackModel } from './pack-model.ts';

test('개인 구독 없이도 승인한 크레딧 턴만 로컬 모델을 쓰고 구독 연결 상태를 바꾸지 않는다', async () => {
  const local = createPackModel({ OC_PACK_CREDIT_BASE_URL: 'http://127.0.0.1:4000/v1', OC_PACK_CREDIT_MODEL: 'local-pack' });
  const personal = { connections: async () => [], connectorFor: vi.fn(() => { throw new Error('personal connection'); }) };
  const engine = local.engineOptions(personal);
  expect(await engine.connections()).toEqual([]);
  await local.run(async () => {
    expect(await engine.connections()).toEqual([{ id: 'openai-compatible', connected: true }]);
    expect(engine.connectorFor('openai-compatible', 'local-pack').id).toBe('openai-compatible');
  });
  expect(personal.connectorFor).not.toHaveBeenCalled();
  expect(await engine.connections()).toEqual([]);
  expect(() => createPackModel({ OC_PACK_CREDIT_BASE_URL: 'https://example.org', OC_PACK_CREDIT_MODEL: 'remote' })).toThrow();
});
