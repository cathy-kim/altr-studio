// 플러그인 IPC 채널 이름. preload 가 값으로 가져가는 유일한 공유 모듈이라 다른 모듈을 값으로 import 하지 않는다.
import type { PLUGIN_IPC_CHANNEL } from '@opencharacter/core/studio';

export const PLUGINS = 'opencharacter:plugins' satisfies typeof PLUGIN_IPC_CHANNEL;
export const PLUGIN_EVENTS = PLUGINS + ':event';
