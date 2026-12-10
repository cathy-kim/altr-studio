import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { createConnectionRegistry } from './connections/registry.ts';
import { fileTokenStore, useSecretCipher, type SecretCipher } from './token-store.ts';

const good: SecretCipher = {
  isAvailable: () => true,
  encrypt: text => Buffer.from(`enc:${Buffer.from(text).toString('base64')}`),
  decrypt: data => Buffer.from(data.toString().replace(/^enc:/, ''), 'base64').toString(),
};
/** 키가 바뀐 상태: 예전에 암호화한 파일만 풀리지 않고 새로 쓴 것은 풀린다. */
function rekeyed(oldFile: Buffer): SecretCipher {
  return { ...good, decrypt: data => { if (Buffer.compare(data, oldFile) === 0) throw new Error('key changed'); return good.decrypt(data); } };
}
afterEach(() => useSecretCipher(null));

test('풀 수 없는 auth.enc: connections() 는 던지지 않고 unreadable 로 알리며, 다시 로그인하면 원본을 보존한 채 복구된다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-recover-'));
  const path = join(home, 'auth.json');
  useSecretCipher(good);
  await fileTokenStore(path).save('chatgpt', { accessToken: 'OLD' });
  const original = await readFile(join(home, 'auth.enc'));

  const locked = rekeyed(original);
  useSecretCipher(locked);
  const registry = createConnectionRegistry({ home, spawn: () => { throw new Error('no spawn'); }, fetch: async () => { throw new Error('no http'); }, now: Date.now });
  const rows = await registry.connections();
  expect(rows.find(row => row.id === 'chatgpt')).toMatchObject({ connected: false, unreadable: true });

  await fileTokenStore(path).save('chatgpt', { accessToken: 'NEW' });
  const backups = (await readdir(home)).filter(name => name.startsWith('auth.enc.unreadable-'));
  expect(backups).toHaveLength(1);
  expect(Buffer.compare(await readFile(join(home, backups[0]!)), original)).toBe(0);

  expect((await fileTokenStore(path).load('chatgpt'))?.accessToken).toBe('NEW');
});
