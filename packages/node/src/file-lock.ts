import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { ConnectorError } from '@opencharacter/core/studio';

export interface RefreshLock {
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export function createRefreshLock(home: string): RefreshLock {
  return {
    async withLock(key, fn) {
      if (!/^[a-z0-9-]+$/.test(key)) throw new Error(nodeMessages('invalidLockName'));
      const dir = join(home, 'locks');
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(join(dir, key + '.lock'));
      const deadline = performance.now() + 30_000;
      try {
        for (;;) {
          try {
            db.exec('BEGIN IMMEDIATE');
            break;
          } catch (error) {
            if (!(error instanceof Error && 'errcode' in error && error.errcode === 5)) throw error;
            if (performance.now() >= deadline) throw new ConnectorError('network', nodeMessages('anotherProcessIsRefreshingTheConnection'));
            await delay(25);
          }
        }
        return await fn();
      } finally {
        db.close();
      }
    },
  };
}
