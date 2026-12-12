import type { PluginManifest } from './manifest-schema.ts';

export type { CostClass, License, ManifestParseContext, McpServerDecl, PluginAvailability, PluginKind, PluginManifest, PluginOrigin, PluginPermissions, PluginPrice, PluginSettings, RunsOn, ToolEffect } from './manifest-schema.ts';

import type { TrustedKey, VerifyEd25519 } from '@brnd-corp/altr-pack';
export type { TrustedKey, VerifyEd25519 } from '@brnd-corp/altr-pack';

export type TrustLevel = 'builtin' | 'verified' | 'local-unsigned';

export interface DangerFinding {
  code: string;
  message: string;
  severity: 'low' | 'medium' | 'high';
}

export interface ComputeTrustInput {
  origin: 'bundled' | 'file' | 'market';
  manifest: PluginManifest;
  files: readonly PluginFile[];
  keys: TrustedKey[];
  verify: VerifyEd25519;
}

export interface PluginFile { path: string; bytes: Uint8Array }
export type TrustFailureReason = 'bad_signature' | 'revoked_key' | 'unknown_key' | 'missing_signature_for_market';
export type InstallPolicy = { allow: boolean; blocked: string[] };
export { computeTrust, installPolicy } from './trust.ts';
