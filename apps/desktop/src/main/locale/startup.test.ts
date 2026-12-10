import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localeSettings } from '@opencharacter/node/studio';
import { app, dialog } from 'electron';
import { expect, test, vi } from 'vitest';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { initializeLocale } from './startup.ts';

vi.mock('electron', () => ({
  app: { getLocale: vi.fn() },
  dialog: { showMessageBox: vi.fn(async () => ({ response: 1 })) },
}));

test.each([
  ['ko-KR', '원본', '백업', '다시 시도', 'ko'],
  ['en-US', 'original', 'backup', 'Try again', 'en'],
  ['ja-JP', '元のファイル', 'バックアップ', '再試行', 'ja'],
  ['zh-CN', '原始文件', '备份', '重试', 'zh-CN'],
  ['zh-Hans-SG', '原始文件', '备份', '重试', 'zh-CN'],
  ['zh-TW', '原始檔案', '備份', '重試', 'zh-TW'],
  ['zh-Hant-HK', '原始檔案', '備份', '重試', 'zh-TW'],
  ['zh-MO', '原始檔案', '備份', '重試', 'zh-TW'],
  ['zh-SG', '原始文件', '备份', '重试', 'zh-CN'],
  ['zh-Hant-CN', '原始檔案', '備份', '重試', 'zh-TW'],
  ['zh-Hans-TW', '原始文件', '备份', '重试', 'zh-CN'],
  ['zh-XX', 'original', 'backup', 'Try again', 'en'],
] as const)('shows the settings path and recovery steps in %s while preserving the original', async (language, original, backup, retry, locale) => {
  const home = await mkdtemp(join(tmpdir(), 'oc-settings-recovery-'));
  const path = join(home, 'settings.json');
  const damaged = '{"private-setting":';
  try {
    await writeFile(path, damaged);
    vi.mocked(app.getLocale).mockReturnValue(language);
    await expect(initializeLocale(localeSettings(home))).resolves.toBe(false);
    const [options] = vi.mocked(dialog.showMessageBox).mock.lastCall!;
    for (const fragment of [path, original, backup, retry]) expect(options.detail).toContain(fragment);
    assertNoHangul([options.message!, options.detail!, ...options.buttons!], locale);
    expect(JSON.stringify(options)).not.toContain('private-setting');
    expect(await readFile(path, 'utf8')).toBe(damaged);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
