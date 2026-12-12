import { canonicalJson, hashFiles, verifyManifestSignature } from '@brnd-corp/altr-pack';
import { parseManifest } from './manifest-schema.ts';
import type { ComputeTrustInput, InstallPolicy, PluginManifest, TrustFailureReason, TrustLevel } from './types.ts';

export function hashPluginFiles(files: Record<string, Uint8Array>): Promise<Record<string, string>> {
  return hashFiles(files, async (bytes) => {
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
  });
}

export function missingSkill(manifest: PluginManifest, contents: Record<string, Uint8Array>): string | undefined {
  return manifest.contains.skills.find((path) => !Object.hasOwn(contents, path));
}

type TrustResult = { ok: true; trust: TrustLevel } | { ok: false; reason: TrustFailureReason };

export async function computeTrust({ origin, manifest: raw, files, keys, verify }: ComputeTrustInput): Promise<TrustResult> {
  const bad = { ok: false, reason: 'bad_signature' } as const;
  const parsed = parseManifest(raw, { origin });
  if (!parsed.ok) return bad;
  const manifest = parsed.manifest;
  const signature = manifest.signature;
  if (signature && !manifest.files) return bad;
  const contents = Object.fromEntries(files.map(({ path, bytes }) => [path, bytes]));
  if (Object.hasOwn(contents, 'plugin.json') || Object.keys(contents).length !== files.length || missingSkill(manifest, contents)) return bad;
  if (manifest.files) {
    const expected = canonicalJson(manifest.files);
    if (canonicalJson(await hashPluginFiles(contents)) !== expected) return bad;
  }
  if (!signature) {
    if (origin === 'market') return { ok: false, reason: 'missing_signature_for_market' };
    return { ok: true, trust: origin === 'bundled' ? 'builtin' : 'local-unsigned' };
  }
  const checked = await verifyManifestSignature(manifest, keys, verify);
  if (!checked.ok) return checked;
  return { ok: true, trust: origin === 'bundled' ? 'builtin' : 'verified' };
}

export function installPolicy(trust: TrustLevel, manifest: PluginManifest, settings: { developerMode: boolean }): InstallPolicy {
  const blocked: string[] = [];
  if (trust !== 'builtin' && !settings.developerMode) {
    if (manifest.contains.mcp.some((server) => server.transport === 'stdio')) blocked.push('local-mcp');
    if (manifest.permissions.fs.write.length > 0) blocked.push('fs.write');
  }
  if (trust === 'local-unsigned') {
    if (manifest.price.mode !== 'free') blocked.push('price');
    if (manifest.permissions.adult) blocked.push('adult');
    if (manifest.permissions.cost === 'credit') blocked.push('credit');
  }
  return { allow: blocked.length === 0, blocked };
}
