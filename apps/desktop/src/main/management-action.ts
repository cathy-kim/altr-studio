// 렌더러가 보낸 관리 요청을 PluginManagement 호출로 바꾼다(메인 쪽). 렌더러 쪽 클라이언트는 ../management-wire.ts 에 있다.
import type { PluginManagement } from '@opencharacter/core/studio';
import type { ManagementCommand } from '../management-wire.ts';
import { desktopMessages } from './locale/messages/desktopMessages.ts';

export function managementAction(api: PluginManagement, cmd: ManagementCommand) {
  switch (cmd.op) {
    case 'devices': return api.devices(cmd.month);
    case 'device-card': return api.deviceCard(cmd.month, cmd.recipient);
    case 'address': return api.pairingAddress();
    case 'pair': return api.pair(cmd.card, cmd.sender);
    case 'forget': return api.forget(cmd.id);
    case 'desktop': return api.desktop();
    case 'watch': return api.watchFolder();
    case 'unwatch': return api.unwatch(cmd.path);
    case 'pending': return api.pendingConsent();
    case 'answer': return api.answerConsent(cmd.id, cmd.choice);
    default: throw new Error(desktopMessages('unknownManagementRequest'));
  }
}
