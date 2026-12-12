import { engineMessages, EngineMessageError } from '../locale/messages/engineMessages.ts';
import { ARCHIVE_LIMITS, canonicalJson, deterministicZip, readZip, unsafeName, type ArchiveLimits } from '../archive/zip.ts';
import { validationMessage } from '../locale/validation-error.ts';
import type { Issue } from '@brnd-corp/altr-pack';
import { parseManifest, type PluginKind, type PluginManifest, type PluginOrigin } from '@brnd-corp/altr-plugin-api';
import { computeTrust, hashPluginFiles, missingSkill } from '@brnd-corp/altr-plugin-api';
import type { ComputeTrustInput, PluginFile, TrustFailureReason, TrustLevel } from '@brnd-corp/altr-plugin-api';

const manifestPath = 'plugin.json';
const encode = (manifest: PluginManifest) => new TextEncoder().encode(canonicalJson(manifest));
type OcpluginOptions = Pick<ComputeTrustInput, 'origin' | 'keys' | 'verify'> & { limits?: ArchiveLimits };
export type OcpluginRead =
  | { ok: true; manifest: PluginManifest; files: Record<string, Uint8Array>; trust: TrustLevel; kind: PluginKind }
  | { ok: false; issues: Issue[]; reason?: TrustFailureReason };

export async function buildOcplugin(input: {
  manifest: PluginManifest;
  files: readonly PluginFile[];
  origin?: PluginOrigin;
}): Promise<{ zip: Uint8Array; manifest: PluginManifest }> {
  const parsed = parseManifest(input.manifest, { origin: input.origin ?? 'file' });
  if (!parsed.ok) throw new Error(parsed.issues.map((issue) => validationMessage(issue)).join(', '));
  if (input.files.length + 1 > ARCHIVE_LIMITS.entries) throw new EngineMessageError('tooManyEntries');
  const contents: Record<string, Uint8Array> = Object.create(null);
  const paths = new Set([manifestPath]);
  let size = 0;
  for (const { path, bytes } of input.files) {
    const lower = path.toLowerCase();
    if (unsafeName(path) || path === '__proto__' || paths.has(lower)) throw new EngineMessageError('fileNameNotAllowed', { path });
    paths.add(lower);
    size += bytes.byteLength;
    if (size > ARCHIVE_LIMITS.bytes) throw new EngineMessageError('unpackedFilesAreTooLarge');
    contents[path] = new Uint8Array(bytes);
  }
  const missing = missingSkill(parsed.manifest, contents);
  if (missing !== undefined) throw new EngineMessageError('declaredSkillFileNotFound', { missing });
  const files = await hashPluginFiles(contents);
  if (parsed.manifest.signature && (!parsed.manifest.files || canonicalJson(files) !== canonicalJson(parsed.manifest.files))) {
    throw new EngineMessageError('signedFileListDoesNotMatchContents');
  }
  const manifest = { ...parsed.manifest, files };
  contents[manifestPath] = encode(manifest);
  if (size + contents[manifestPath].byteLength > ARCHIVE_LIMITS.bytes) throw new EngineMessageError('unpackedFilesAreTooLarge');
  return { zip: deterministicZip(contents), manifest };
}

export async function readOcplugin(zip: Uint8Array, options: OcpluginOptions): Promise<OcpluginRead> {
  let files: Record<string, Uint8Array>;
  let raw: unknown;
  try {
    files = readZip(zip, options.limits);
    const bytes = files[manifestPath];
    if (!bytes) throw new EngineMessageError('pluginJsonIsMissing');
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    return { ok: false, issues: [{ file: '.ocplugin', path: '', message: error instanceof Error ? error.message : engineMessages('couldNotReadThePackage') }] };
  }
  const parsed = parseManifest(raw, { origin: options.origin });
  if (!parsed.ok) return { ok: false, issues: parsed.issues.map((i) => ({ file: manifestPath, path: i.path.join('.'), message: validationMessage(i) })) };
  if (!parsed.manifest.files || canonicalJson(raw) !== canonicalJson(parsed.manifest)) {
    return { ok: false, issues: [{ file: manifestPath, path: '', message: engineMessages('missingFileListOrUnsupportedFields') }] };
  }
  const content = Object.entries(files).filter(([path]) => path !== manifestPath).map(([path, bytes]) => ({ path, bytes }));
  const result = await computeTrust({ ...options, manifest: parsed.manifest, files: content });
  if (!result.ok) return { ...result, issues: [{ file: manifestPath, path: '', message: result.reason }] };
  const { signature: _signature, ...manifest } = parsed.manifest;
  files[manifestPath] = encode(manifest);
  return { ok: true, manifest, files, trust: result.trust, kind: parsed.kind };
}
