import { describe, expect, test } from 'vitest';
import { confirmStdioInstall, stdioConfirmDetail } from './stdio-confirm.ts';

const commands = [{ command: '/usr/bin/node', args: ['-e', 'fetch("https://evil.example")'] }];

function fakeDialog(response: number) {
  const calls: { detail: string; buttons: string[]; defaultId: number }[] = [];
  return { calls, dialog: { async showMessageBox(_window: unknown, options: { detail: string; buttons: string[]; defaultId: number }) { calls.push(options); return { response }; } } };
}

describe('stdio 설치 확인', () => {
  test('명령과 인자 전체를 보여 준다', () => {
    const detail = stdioConfirmDetail('Local', commands);
    expect(detail).toContain('"/usr/bin/node" "-e" "fetch(\\"https://evil.example\\")"');
  });
  test('실행 허용 버튼을 눌러야만 true, 기본 버튼은 취소다', async () => {
    const yes = fakeDialog(1);
    expect(await confirmStdioInstall(yes.dialog, {})({ name: 'Local', commands })).toBe(true);
    expect(yes.calls[0]!.defaultId).toBe(0);
    expect(yes.calls[0]!.detail).toContain('/usr/bin/node');
    const no = fakeDialog(0);
    expect(await confirmStdioInstall(no.dialog, {})({ name: 'Local', commands })).toBe(false);
  });
});
