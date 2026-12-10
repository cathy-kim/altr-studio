import { desktopMessages } from './locale/messages/desktopMessages.ts';

export interface StdioCommand {
  command: string;
  args: string[];
}

interface MessageBoxLike<W> {
  showMessageBox(window: W, options: {
    type: 'warning'; message: string; detail: string; buttons: string[]; cancelId: number; defaultId: number; noLink: boolean;
  }): Promise<{ response: number }>;
}

/** 실행될 명령 전체(명령 + 인자)를 한 줄씩 보여 준다. 렌더러가 준 값이라 줄여 보이거나 가리지 않는다. */
export function stdioConfirmDetail(pluginName: string, commands: StdioCommand[]): string {
  const lines = commands.map(({ command, args }) => [command, ...args].map(part => JSON.stringify(part)).join(' '));
  return [pluginName, '', ...lines].join('\n');
}

/**
 * 메인 프로세스가 직접 묻는다. 렌더러의 consent 는 이 확인을 대신하지 못한다.
 * 취소(기본 버튼)가 아니면 설치하지 않는다.
 */
export function confirmStdioInstall<W>(dialog: MessageBoxLike<W>, window: W) {
  return async ({ name, commands }: { name: string; commands: StdioCommand[] }): Promise<boolean> => {
    const result = await dialog.showMessageBox(window, {
      type: 'warning', message: desktopMessages('installPluginThatRunsCommand'), detail: stdioConfirmDetail(name, commands),
      buttons: [desktopMessages('cancel'), desktopMessages('installAndAllowCommand')], cancelId: 0, defaultId: 0, noLink: true,
    });
    return result.response === 1;
  };
}
