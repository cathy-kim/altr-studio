import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { fileSecretStore, fileTokenStore, removeToken, useSecretCipher, type SecretCipher } from './token-store.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;

async function tempPath(): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), 'occ-token-')), 'nested', 'auth.json');
}

describe('fileTokenStore', () => {
  test('load returns what save stored', async () => {
    const store = fileTokenStore(await tempPath());
    await store.save('chatgpt', { accessToken: 'A', refreshToken: 'R', expiresAt: 5, accountId: 'acc' });
    expect(await store.load('chatgpt')).toEqual({ accessToken: 'A', refreshToken: 'R', expiresAt: 5, accountId: 'acc' });
  });
  test('an agent sign-in client id survives a save and load', async () => {
    const path = await tempPath();
    await fileTokenStore(path).save('chatgpt', { accessToken: 'A', refreshToken: 'R', expiresAt: 5, clientId: 'issued-1' });
    expect(await fileTokenStore(path).load('chatgpt')).toEqual({ accessToken: 'A', refreshToken: 'R', expiresAt: 5, clientId: 'issued-1' });
  });
  test('a blank client id is stored and loaded as absent', async () => {
    const path = await tempPath();
    await fileTokenStore(path).save('chatgpt', { accessToken: 'A', clientId: '  ' });
    expect(JSON.parse(await readFile(path, 'utf8')).chatgpt).toEqual({ accessToken: 'A' });
    await writeFile(path, JSON.stringify({ chatgpt: { accessToken: 'A', clientId: ' ' } }));
    expect(await fileTokenStore(path).load('chatgpt')).toEqual({ accessToken: 'A' });
    await fileTokenStore(path).save('chatgpt', { accessToken: 'A', clientId: ' issued-1 ' });
    expect(await fileTokenStore(path).load('chatgpt')).toEqual({ accessToken: 'A', clientId: 'issued-1' });
  });
  test('the file is readable only by its owner', async () => {
    const path = await tempPath();
    await fileTokenStore(path).save('grok', { accessToken: 'A' });
    expect((await stat(path)).mode & 0o777).toBe(OWNER_ONLY);
  });
  test('saving one provider keeps the others', async () => {
    const store = fileTokenStore(await tempPath());
    await store.save('chatgpt', { accessToken: 'A' });
    await store.save('grok', { accessToken: 'B' });
    expect((await store.load('chatgpt'))?.accessToken).toBe('A');
    expect((await store.load('grok'))?.accessToken).toBe('B');
  });
  test('a missing file loads as null', async () => {
    expect(await fileTokenStore(await tempPath()).load('chatgpt')).toBeNull();
  });
  test('a corrupt file loads as null and can be saved over', async () => {
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('chatgpt', { accessToken: 'A' });
    await writeFile(path, '{broken');
    expect(await store.load('chatgpt')).toBeNull();
    await store.save('chatgpt', { accessToken: 'B' });
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ chatgpt: { accessToken: 'B' } });
  });
  test('an entry without an access token loads as null', async () => {
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('grok', { accessToken: 'A' });
    await writeFile(path, JSON.stringify({ grok: { refreshToken: 'only' } }));
    expect(await store.load('grok')).toBeNull();
  });
});

describe('removeToken', () => {
  test('removes one provider and keeps the others, still owner-only', async () => {
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('chatgpt', { accessToken: 'A' });
    await store.save('grok', { accessToken: 'B' });
    await removeToken(path, 'chatgpt');
    expect(await store.load('chatgpt')).toBeNull();
    expect(await store.load('grok')).toEqual({ accessToken: 'B' });
    expect((await stat(path)).mode & 0o777).toBe(OWNER_ONLY);
  });
  test('removing from a missing file does nothing', async () => {
    await expect(removeToken(await tempPath(), 'grok')).resolves.toBeUndefined();
  });
});

/** 평문이 그대로 보이지 않게 뒤집는 가짜 암호기. */
function fakeCipher(available = true): SecretCipher {
  return {
    isAvailable: () => available,
    encrypt: text => Buffer.from(`enc:${Buffer.from(text).toString('base64')}`),
    decrypt: data => Buffer.from(data.toString().replace(/^enc:/, ''), 'base64').toString(),
  };
}

describe('encrypted storage', () => {
  afterEach(() => useSecretCipher(null));

  test('saves to auth.enc without leaving a plaintext auth.json', async () => {
    useSecretCipher(fakeCipher());
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('chatgpt', { accessToken: 'SECRET-A', refreshToken: 'SECRET-R' });
    expect(await store.load('chatgpt')).toEqual({ accessToken: 'SECRET-A', refreshToken: 'SECRET-R' });
    await expect(stat(path)).rejects.toThrow();
    const raw = await readFile(path.replace('auth.json', 'auth.enc'), 'utf8');
    expect(raw).not.toContain('SECRET-A');
    expect((await stat(path.replace('auth.json', 'auth.enc'))).mode & 0o777).toBe(OWNER_ONLY);
  });
  test('migrates an existing plaintext file on first load and deletes it', async () => {
    const path = await tempPath();
    await fileTokenStore(path).save('grok', { accessToken: 'OLD' });
    useSecretCipher(fakeCipher());
    const store = fileTokenStore(path);
    expect(await store.load('grok')).toEqual({ accessToken: 'OLD' });
    await expect(stat(path)).rejects.toThrow();
    expect((await store.load('grok'))?.accessToken).toBe('OLD');
  });
  test('a plaintext file written later by the CLI wins over the encrypted copy and is moved again', async () => {
    useSecretCipher(fakeCipher());
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('chatgpt', { accessToken: 'A' });
    await writeFile(path, JSON.stringify({ chatgpt: { accessToken: 'NEWER' }, grok: { accessToken: 'G' } }));
    expect((await store.load('chatgpt'))?.accessToken).toBe('NEWER');
    expect((await store.load('grok'))?.accessToken).toBe('G');
    await expect(stat(path)).rejects.toThrow();
  });
  test('keeps the plaintext file when encryption fails, so nothing is lost', async () => {
    const path = await tempPath();
    await fileTokenStore(path).save('grok', { accessToken: 'KEEP' });
    useSecretCipher({ ...fakeCipher(), encrypt: () => { throw new Error('keychain locked'); } });
    expect((await fileTokenStore(path).load('grok'))?.accessToken).toBe('KEEP');
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ grok: { accessToken: 'KEEP' } });
  });
  test('falls back to the 0600 plaintext file when encryption is unavailable', async () => {
    useSecretCipher(fakeCipher(false));
    const path = await tempPath();
    await fileTokenStore(path).save('grok', { accessToken: 'A' });
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ grok: { accessToken: 'A' } });
    expect((await stat(path)).mode & 0o777).toBe(OWNER_ONLY);
    await expect(stat(path.replace('auth.json', 'auth.enc'))).rejects.toThrow();
  });
  test('removeToken works on the encrypted file', async () => {
    useSecretCipher(fakeCipher());
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('chatgpt', { accessToken: 'A' });
    await store.save('grok', { accessToken: 'B' });
    await removeToken(path, 'chatgpt');
    expect(await store.load('chatgpt')).toBeNull();
    expect((await store.load('grok'))?.accessToken).toBe('B');
  });
  test('an undecryptable auth.enc is never overwritten by load, remove or migrate', async () => {
    useSecretCipher(fakeCipher());
    const path = await tempPath();
    const store = fileTokenStore(path);
    await store.save('chatgpt', { accessToken: 'KEEP' });
    const encPath = path.replace('auth.json', 'auth.enc');
    const before = await readFile(encPath);
    useSecretCipher({ ...fakeCipher(), decrypt: () => { throw new Error('keychain locked'); } });
    await expect(store.load('chatgpt')).rejects.toThrow();
    await expect(removeToken(path, 'chatgpt')).rejects.toThrow();
    await writeFile(path, JSON.stringify({ grok: { accessToken: 'PLAIN' } }));
    await expect(store.load('grok')).rejects.toThrow();
    expect(Buffer.compare(await readFile(encPath), before)).toBe(0);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ grok: { accessToken: 'PLAIN' } });
    useSecretCipher(fakeCipher());
    expect((await store.load('chatgpt'))?.accessToken).toBe('KEEP');
  });
});

describe('mcp key removal', () => {
  afterEach(() => useSecretCipher(null));
  const key = 'mcp:mcp-abc:remote' as const;
  for (const encrypted of [false, true]) {
    test(`removes an mcp: key and keeps the others (${encrypted ? 'auth.enc' : 'plaintext'})`, async () => {
      if (encrypted) useSecretCipher(fakeCipher());
      const path = await tempPath();
      const store = fileSecretStore(path);
      await store.save(key, { accessToken: 'MCP-A', refreshToken: 'MCP-R' });
      await store.save('chatgpt', { accessToken: 'KEEP' });
      await store.remove(key);
      expect(await fileSecretStore(path).load(key)).toBeNull();
      expect(await fileSecretStore(path).load('chatgpt')).toEqual({ accessToken: 'KEEP' });
      const raw = await readFile(encrypted ? path.replace('auth.json', 'auth.enc') : path, 'utf8');
      expect(encrypted ? fakeCipher().decrypt(Buffer.from(raw)) : raw).not.toContain('MCP-');
    });
  }
});
