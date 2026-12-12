import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import type { PluginOrigin, PluginPermissions, PluginPrice, RunsOn } from '@brnd-corp/altr-plugin-api';
import type { MediaKind } from './api.ts';

export interface PluginUsage { texts: number; images: number; credits: number; songs: number }
export interface PluginInstallation { source: PluginOrigin; author: string; price: PluginPrice; paid?: import('../market/currency.ts').Money; paidKrw?: number }
export interface RunAllowance {
  model: string; quantity: string; capKrw: number; capCredits?: number;
  operation?: MediaKind;
  billing?: 'personal-api' | 'subscription';
}

export interface DeviceReport {
  id: string;
  label: string;
  platform: RunsOn;
  month: string;
  at: number;
  plugins: { id: string; version: string; enabled: boolean; runs: number; milliwon: number; credits?: number }[];
  runs: number;
  milliwon: number;
  usage?: PluginUsage;
}
export interface FirstUseRequest {
  id: string;
  pluginId: string;
  version: string;
  granted: PluginPermissions;
  installation?: PluginInstallation;
  run: RunAllowance;
}
export interface DesktopStatus {
  processes: { pluginId: string; runId?: string; pid?: number; ports: number[] }[];
  logs: { at: number; pluginId: string; text: string }[];
  folders: { path: string; skills: string[]; updatedAt: number; issue?: string }[];
}
export type FirstUseChoice = 'deny' | 'once' | 'always';
export interface PluginManagement {
  devices(month: string): Promise<DeviceReport[]>;
  pairingAddress(): Promise<string>;
  deviceCard(month: string, recipient: string): Promise<string>;
  pair(card: string, sender: string): Promise<void>;
  forget(id: string): Promise<void>;
  desktop(): Promise<DesktopStatus>;
  watchFolder(): Promise<void>;
  unwatch(path: string): Promise<void>;
  pendingConsent(): Promise<FirstUseRequest | null>;
  onConsent?(listener: () => void): () => void;
  answerConsent(id: string, choice: FirstUseChoice): Promise<void>;
}

export function comparePluginVersions(a: string, b: string): number {
  const split = (v: string) => /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v);
  const left = split(a), right = split(b);
  if (!left || !right) throw new EngineMessageError('invalidVersion');
  const numeric = (x: string, y: string) => BigInt(x) < BigInt(y) ? -1 : BigInt(x) > BigInt(y) ? 1 : 0;
  for (const i of [1, 2, 3]) {
    const comparison = numeric(left[i]!, right[i]!);
    if (comparison) return comparison;
  }
  if (!left[4] || !right[4]) return Number(!left[4]) - Number(!right[4]);
  const lhs = left[4].split('.'), rhs = right[4].split('.');
  for (let i = 0; i < Math.min(lhs.length, rhs.length); i++) {
    const x = lhs[i]!, y = rhs[i]!;
    if (x === y) continue;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) { const cmp = numeric(x, y); if (cmp) return cmp; continue; }
    return xn !== yn ? (xn ? -1 : 1) : x < y ? -1 : 1;
  }
  return lhs.length - rhs.length;
}
