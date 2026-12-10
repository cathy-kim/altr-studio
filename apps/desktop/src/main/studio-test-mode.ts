import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConnectionStatus } from '@opencharacter/core/studio';
import type { BuiltinPorts } from '@opencharacter/node/studio';

// 검사(e2e) 모드의 공용 부분: 격리 저장소 위치·가짜 그림 생성·Studio 단독 빌드의 가짜 연결 상태.
// 배포 빌드(app.isPackaged)는 이 모드를 켜지 않는다.

/**
 * e2e 의 Electron 저장소(localStorage·쿠키·캐시) 위치. 테스트 모드가 켜지는 조건과 같을 때만
 * 임시 home 아래로 옮겨, 검사가 실제 설치 앱의 저장소(테마·프로필·모델 학습 기록)를 건드리지 않게 한다.
 * 평소 실행과 OPENCHARACTER_HOME 만 준 실행은 그대로 둔다(옮기면 기존 브라우저 저장값이 사라진다).
 */
export function testUserDataDir(env: Record<string, string | undefined>): string | undefined {
  if (env.OPENCHARACTER_E2E !== '1' || !env.OPENCHARACTER_HOME) return undefined;
  return join(env.OPENCHARACTER_HOME, 'electron-user-data');
}

export function fixtureImageExec(home: string): NonNullable<NonNullable<BuiltinPorts['image']>['exec']> {
  return async (_bin, _args, prompt, signal, references = []) => {
    signal.throwIfAborted();
    const hash = createHash('sha256').update(prompt);
    for (const reference of references) hash.update(reference.bytes);
    const dir = join(home, 'fixture-images');
    await mkdir(dir, { recursive: true });
    const path = join(dir, `cover-${references.length}ref-${hash.digest('hex').slice(0, 12)}.png`);
    const nightPlatformPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAMAAAD04JH5AAAACVBMVEUVJDvpzJdDaoH4JOZ1AAAC40lEQVR42u3a63LrIAwEYMT7P/Q5M/UNI7ErYcDTmn9tEvazkLEzcUrf+MY3vvGNtw7p+vD/sdK+Pn5ifhUlkwFs/jRSbwF6oasXYDlAfjsAzvyWCqwTvAawTLAcsF4gUhPmXhnkTphdDKnHXEBanV8JpucnvRPXEFbFe7HLAS+5gg5U5JxJwBBE3gYLeFiRr4MHMIh2YZV4ZxGAAs1Zx+Nq8QhmYnTw5tFhRa4Gf/A/ExGLbCKyMYgKnZPwra4ockaGRnoJkEQ0hspoGZT0qowngOlNi5HBMD4WBygTIoDVSDdAmAEqYJ9PBeAol2PH2BCgABggOuDST00AagECkBBAPaOo/NzaWM9NwAO4/CsOqI8iBCAGeaMxCdDqox7APvX+h7YC4EzqARzT/0QrAOJU7gCch7dFFwK8iWyfDwMuB7gCIGX+DhAecKxBCFB015F7A1BNGAOUE18Bcr5zDKCOtwEjlkDLPwEhgQuwZVT5CsBD8ACUZbUAtMAD0LrqmhoS8AC9q20AQ/BsxXZ+AXAIzs5mAMZZXUZWt6oongaYu0oNkEwQLq9TAHtTgwD0zZUBtDbVW6ImyI14CoDyISCb6RSgeVFRAZYgawMBwDWtytMB+4XMBcCH7wGYwwRQ+VkHeAQtAL6zVtIeBBC3NBbAITAB1BeLgQAqP5sAXmAAuC9WatYTAC6+CaAFGoDNHwWg841qdwKEzk/GOe8rwR3Axxsr0Anw5FsAn6AAOMpvt0AU4M6HAE6wA9zxDYCrBMfNuTs/CQJQgsDZVxbgGYD481sAjyBd3++Ib7WAGxDKT/IUIFJ+sAIeQfjRo6cBzngWgAXhhzDBbuMExPMRAP+6F8t/FBCIxwBaEH2wDV5waEAwfzkAT08K/gIA/sbd0wKtyYcCmMm5EvxmACcY1wKvAhDP3gxYgfUAag36VoAGyB8FMIK+FlgDcNxvCRaMBRAlmAeQ5wB0C4wB0LcanGA54B9nyjC6V6c2zgAAAABJRU5ErkJggg==',
      'base64');
    await writeFile(path, nightPlatformPng, { signal });
    return path;
  };
}

/**
 * Studio 단독 빌드의 검사 모드. OPENCHARACTER_E2E=1 이고 OPENCHARACTER_HOME 도 주어졌을 때만 켜진다(본 앱 test-mode 와 같은 조건).
 * 연결은 ChatGPT 하나로 보인다. Studio 대화·그림은 각자의 가짜(OPENCHARACTER_E2E_STUDIO_CHAT·_DRAW)로 돌아 연결부를 부르지 않는다.
 */
export function studioTestConnections(env: Record<string, string | undefined>): (() => Promise<ConnectionStatus[]>) | undefined {
  if (testUserDataDir(env) === undefined) return undefined;
  return async () => env.OPENCHARACTER_E2E_DISCONNECTED === '1' ? [] : [
    { id: 'chatgpt', connected: true },
    { id: 'grok', connected: false },
    { id: 'claude', connected: false },
    { id: 'openai-compatible', connected: false },
  ];
}
