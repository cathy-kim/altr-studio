import type { FirstUseChoice, PluginManagement } from '@opencharacter/core/studio';

export type ManagementCommand =
  | { op: 'devices'; month: string }
  | { op: 'device-card'; month: string; recipient: string }
  | { op: 'address' }
  | { op: 'pair'; card: string; sender: string }
  | { op: 'forget'; id: string }
  | { op: 'desktop' | 'watch' | 'pending' }
  | { op: 'unwatch'; path: string }
  | { op: 'answer'; id: string; choice: FirstUseChoice };

export function managementClient(call: <T>(cmd: ManagementCommand) => Promise<T>, listen: (fn: () => void) => () => void): PluginManagement {
  return {
    devices: month => call({ op: 'devices', month }), pairingAddress: () => call({ op: 'address' }),
    deviceCard: (month, recipient) => call({ op: 'device-card', month, recipient }),
    pair: (card, sender) => call({ op: 'pair', card, sender }), forget: id => call({ op: 'forget', id }),
    desktop: () => call({ op: 'desktop' }), watchFolder: () => call({ op: 'watch' }), unwatch: path => call({ op: 'unwatch', path }),
    pendingConsent: () => call({ op: 'pending' }), answerConsent: (id, choice) => call({ op: 'answer', id, choice }), onConsent: listen,
  };
}
