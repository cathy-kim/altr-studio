import { access, chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { chatgptAgentClientId, type McpStoredToken, type SecretKey, type SecretStore, type StoredToken, type TokenStore } from '@opencharacter/core/studio';
import { createRefreshLock } from './file-lock.ts';

export function defaultHome(): string {
  return join(homedir(), '.opencharacter');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toStoredToken(value: unknown): StoredToken | null {
  if (!isRecord(value) || typeof value.accessToken !== 'string' || value.accessToken === '') return null;
  const clientId = chatgptAgentClientId({ clientId: typeof value.clientId === 'string' ? value.clientId : undefined });
  return {
    accessToken: value.accessToken,
    ...(typeof value.refreshToken === 'string' ? { refreshToken: value.refreshToken } : {}),
    ...(typeof value.expiresAt === 'number' ? { expiresAt: value.expiresAt } : {}),
    ...(typeof value.accountId === 'string' ? { accountId: value.accountId } : {}),
    ...(clientId !== undefined ? { clientId } : {}),
  };
}

/** 토큰 파일을 암호화하는 백엔드. 데스크톱은 Electron safeStorage 를 끼운다. */
export interface SecretCipher {
  isAvailable(): boolean;
  encrypt(plainText: string): Buffer;
  decrypt(encrypted: Buffer): string;
}

/** auth.enc 가 있는데 풀 수 없다(키체인 잠김·키 변경). 원본은 건드리지 않는다. */
export class UnreadableSecretsError extends Error {
  constructor(options?: ErrorOptions) { super('auth.enc could not be decrypted; leaving it untouched', options); this.name = 'UnreadableSecretsError'; }
}

let cipher: SecretCipher | null = null;

/**
 * 암호화 백엔드를 프로세스 전체에 끼운다(null 이면 뗀다).
 * 끼우지 않으면(CLI) 예전처럼 평문 0600 파일 하나를 쓴다.
 * 끼우면 `auth.json` 옆의 `auth.enc` 에 암호화해 저장하고, 평문 `auth.json` 은 첫 접근 때 옮기고 지운다.
 */
export function useSecretCipher(next: SecretCipher | null): void {
  cipher = next;
}

/** 암호화 저장(키체인)을 지금 쓸 수 있는지. 없으면 저장은 평문 0600 파일로 내려간다. */
export function secretCipherAvailable(): boolean {
  return cipher !== null && cipher.isAvailable();
}

function encryptedPath(path: string): string {
  return join(dirname(path), `${basename(path, '.json')}.enc`);
}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function readPlain(path: string): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function readEncrypted(path: string): Promise<Record<string, unknown>> {
  if (cipher === null || !cipher.isAvailable()) return {};
  let encrypted: Buffer;
  try { encrypted = await readFile(encryptedPath(path)); } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
    throw error;
  }
  // 파일이 있는데 풀리지 않으면(키체인 잠김·키 변경) 빈 값으로 넘기지 않는다. 그러면 저장이 원본을 덮어쓴다.
  let parsed: unknown;
  try { parsed = JSON.parse(cipher.decrypt(encrypted)); } catch (cause) {
    throw new UnreadableSecretsError({ cause });
  }
  if (!isRecord(parsed)) throw new UnreadableSecretsError();
  return parsed;
}

/** 암호화본과 평문을 합친다. 평문이 남아 있다면 CLI 가 나중에 쓴 것이므로 평문이 이긴다. */
async function readAll(path: string): Promise<Record<string, unknown>> {
  return { ...await readEncrypted(path), ...await readPlain(path) };
}

async function atomicWrite(path: string, data: string | Buffer): Promise<void> {
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, data, { mode: 0o600 });
  await chmod(temp, 0o600);
  await rename(temp, path);
}

async function writeAll(path: string, next: Record<string, unknown>): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const body = `${JSON.stringify(next, null, 2)}\n`;
  if (cipher !== null && cipher.isAvailable()) {
    const encrypted = cipher.encrypt(body);
    // 되읽어 풀리는 것을 확인한 뒤에만 평문을 지운다. 실패하면 평문이 그대로 남는다.
    if (cipher.decrypt(encrypted) !== body) throw new Error('secret cipher round trip failed');
    await atomicWrite(encryptedPath(path), encrypted);
    await rm(path, { force: true });
    return;
  }
  await atomicWrite(path, body);
}

/** 평문 파일이 남아 있으면 암호화본으로 옮긴다. 실패해도 평문은 그대로라 데이터를 잃지 않는다. */
async function migrate(path: string): Promise<void> {
  if (cipher === null || !cipher.isAvailable() || !await exists(path)) return;
  await createRefreshLock(dirname(path)).withLock('auth-store', async () => {
    if (!await exists(path)) return;
    await writeAll(path, await readAll(path));
  });
}

/** 한 연결(공급자 또는 mcp: 키)의 토큰을 지운다. 파일이 없거나 항목이 없으면 아무것도 하지 않는다. */
export async function removeToken(path: string, provider: SecretKey): Promise<void> {
  if (!await exists(path) && !await exists(encryptedPath(path))) return;
  await createRefreshLock(dirname(path)).withLock('auth-store', async () => {
    const all = await readAll(path);
    if (!(provider in all)) return;
    const { [provider]: _removed, ...rest } = all;
    await writeAll(path, rest);
  });
}

/** 구독 토큰을 이 기기의 파일 하나에 둔다. 소유자만 읽을 수 있고, 쓰기는 임시 파일을 거쳐 바꿔치기한다. */
export function fileSecretStore(path: string = join(defaultHome(), 'auth.json')): SecretStore {
  return {
    async load(key) {
      await migrate(path).catch(() => undefined);
      const value = (await readAll(path))[key];
      const token = toStoredToken(value);
      if (!token || !key.startsWith('mcp:')) return token;
      return { ...value as McpStoredToken, ...token };
    },
    async save(provider, token) {
      await createRefreshLock(dirname(path)).withLock('auth-store', async () => {
        let current: Record<string, unknown>;
        try { current = await readAll(path); } catch (error) {
          if (!(error instanceof UnreadableSecretsError)) throw error;
          // 사용자가 다시 로그인하는 길이다. 풀 수 없는 원본은 지우지 않고 옆으로 옮겨 보존한 뒤 새로 쓴다.
          const backup = `${encryptedPath(path)}.unreadable-${Date.now()}`;
          await rename(encryptedPath(path), backup);
          console.warn(`[token-store] auth.enc could not be decrypted; moved it to ${basename(backup)}`);
          current = await readAll(path);
        }
        // 빈 clientId 는 없는 것(예전 토큰)으로 저장한다.
        const { clientId: _raw, ...rest } = token;
        const clientId = chatgptAgentClientId(token);
        await writeAll(path, { ...current, [provider]: clientId === undefined ? rest : { ...rest, clientId } });
      });
    },
    remove: key => removeToken(path, key),
  };
}

export function fileTokenStore(path: string = join(defaultHome(), 'auth.json')): TokenStore {
  return fileSecretStore(path);
}
