import { engineMessages } from '../locale/messages/engineMessages.ts';
import { publicAddress } from '../net/public-address.ts';
import type { FsVerdict, NetVerdict } from '../agent/types.ts';
import type { PluginPermissions } from '@brnd-corp/altr-plugin-api';

export interface FsPermissionOptions {
  roots?: Partial<Record<'pack' | 'refs' | 'plugin', string>>;
  root?: string;
  realpath?: (path: string) => string;
  /** 심볼릭 링크를 따라가지 않는 존재 확인. 끊어진 링크도 존재하는 항목이다. */
  lstat?: (path: string) => boolean | { exists: boolean };
  platform?: string;
  /** 호스트가 대소문자가 달라도 같은 디렉터리임을 확인한 실제 루트 경로. */
  caseInsensitiveRoots?: readonly string[];
}

export interface NetPermissionOptions {
  resolveHost?: (hostname: string) => Promise<readonly string[]>;
}

type FsArea = 'pack' | 'refs' | 'plugin';
type FsAccess = 'read' | 'write';

function rejectFs(reason: string): FsVerdict {
  return { ok: false, reason };
}

function parseFsScope(scope: string): { access: FsAccess; area?: FsArea } {
  const lower = scope.toLowerCase();
  const access: FsAccess = lower.startsWith('write') || lower.startsWith('fs.write') ? 'write' : 'read';
  const candidate = lower.replace(/^fs\.(?:read|write):?/, '').replace(/^(?:read|write):?/, '').split(':', 1)[0];
  return { access, area: candidate === 'pack' || candidate === 'refs' || candidate === 'plugin' ? candidate : undefined };
}

function normalizeVirtualPath(path: string): { ok: true; path: string } | { ok: false; reason: string } {
  const slashPath = path.replaceAll('\\', '/');
  if (slashPath.includes('\0')) return { ok: false, reason: engineMessages('nulBytesAreNotAllowed') };
  if (slashPath.startsWith('/') || /^[A-Za-z]:\//u.test(slashPath) || slashPath.startsWith('//')) return { ok: false, reason: engineMessages('absolutePathsAreNotAllowed') };
  const segments = slashPath.split('/');
  if (segments.some((segment) => segment === '..')) return { ok: false, reason: engineMessages('parentPathsAreNotAllowed') };
  const normalized = segments.filter((segment) => segment.length > 0 && segment !== '.').join('/');
  if (normalized.length === 0) return { ok: false, reason: engineMessages('emptyPathsAreNotAllowed') };
  return { ok: true, path: normalized };
}

function matchesScope(scope: string, path: string): boolean {
  const slashScope = scope.replace(/^([^:]+):/u, '$1/');
  const prefix = slashScope.endsWith('/**') ? slashScope.slice(0, -3) : slashScope;
  if (slashScope.endsWith('/**')) return path === prefix || path.startsWith(`${prefix}/`);
  return path === slashScope;
}

function relativeDestination(root: string, target: string, options: FsPermissionOptions): string | undefined {
  if (!root || !target) return;
  const windows = options.platform === 'win32' || (options.platform === undefined && /^(?:[A-Za-z]:[\\/]|\\\\)/u.test(root));
  const clean = (path: string) => (windows ? path.replaceAll('\\', '/') : path).replace(/\/+$/u, '');
  const base = clean(root);
  const actual = clean(target);
  const insensitive = (options.platform === 'win32' || options.platform === 'darwin') && options.caseInsensitiveRoots?.includes(root);
  const fold = (part: string) => insensitive ? part.toLowerCase() : part;
  const baseParts = base.split('/');
  const parts = actual.split('/');
  if (!baseParts.every((part, index) => parts[index] !== undefined && fold(part) === fold(parts[index]!))) return;
  return parts.slice(baseParts.length).join('/');
}

function declaredFsTarget(granted: PluginPermissions, scope: string, path: string) {
  const normalized = normalizeVirtualPath(path);
  if (!normalized.ok) return;
  const parsedScope = parseFsScope(scope);
  const firstSegment = normalized.path.split('/')[0];
  const area = parsedScope.area ?? (firstSegment as FsArea | undefined);
  if (area !== 'pack' && area !== 'refs' && area !== 'plugin') return;
  const virtualPath = normalized.path === area || normalized.path.startsWith(`${area}/`) ? normalized.path : `${area}/${normalized.path}`;
  const scopes = granted.fs[parsedScope.access];
  if (scopes.some((declared) => matchesScope(declared, virtualPath))) return { area, virtualPath, scopes, access: parsedScope.access };
}

export function hasDeclaredFsAccess(granted: PluginPermissions, scope: string, path: string): boolean {
  return !!declaredFsTarget(granted, scope, path);
}

export function checkFs(granted: PluginPermissions, scope: string, path: string, options: FsPermissionOptions = {}): FsVerdict {
  const target = declaredFsTarget(granted, scope, path);
  if (!target) return rejectFs(engineMessages('invalidPathOrUndeclaredFilePermission'));
  const { area, virtualPath, scopes, access } = target;
  const root = options.roots === undefined ? options.root : options.roots[area];
  if (!root || !options.realpath) return rejectFs(engineMessages('aRealRootDirectoryAndPathResolverAreRequired'));
  const relative = virtualPath.slice(area.length + 1);
  const candidate = relative ? `${root.replace(/\/+$/u, '')}/${relative}` : root;
  let realRoot: string;
  try {
    realRoot = options.realpath(root);
  } catch {
    return rejectFs(engineMessages('couldNotVerifyThePath'));
  }
  let real: string;
  try {
    real = options.realpath(candidate);
  } catch {
    if (access !== 'write') return rejectFs(engineMessages('couldNotVerifyThePath'));
    if (options.lstat === undefined) return rejectFs(engineMessages('aNewFileVerifierIsRequired'));
    let entry: boolean | { exists: boolean };
    try {
      entry = options.lstat(candidate);
    } catch {
      return rejectFs(engineMessages('couldNotVerifyTheTargetFile'));
    }
    const exists = typeof entry === 'boolean' ? entry : entry.exists;
    if (exists) return rejectFs(engineMessages('cannotWriteToAnUnverifiedExistingEntry'));
    const separator = candidate.lastIndexOf('/');
    const parent = separator > 0 ? candidate.slice(0, separator) : root;
    const basename = candidate.slice(separator + 1);
    try {
      real = `${options.realpath(parent).replace(/\/+$/u, '')}/${basename}`;
    } catch {
      return rejectFs(engineMessages('couldNotVerifyTheParentPath'));
    }
  }
  const resolved = relativeDestination(realRoot, real, options);
  if (resolved === undefined || !scopes.some(declared => matchesScope(declared, resolved ? `${area}/${resolved}` : area))) {
    return rejectFs(engineMessages('theResolvedPathIsOutsideTheDeclaredScope'));
  }
  return { ok: true, path: real };
}

function hostMatches(hostname: string, declared: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  const rule = declared.toLowerCase().replace(/\.$/u, '');
  return rule.startsWith('*.') ? host.endsWith(rule.slice(1)) && host.length > rule.length - 1 : host === rule;
}

function declaredHost(granted: PluginPermissions, raw: string): string | undefined {
  let url: URL;
  try { url = new URL(raw); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password) return;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/gu, '').replace(/\.$/u, '');
  if (/(?:^|\.)(?:localhost|local)$/u.test(host)) return;
  if (granted.net.some(declared => hostMatches(host, declared))) return host;
}

export function hasDeclaredNetAccess(granted: PluginPermissions, url: string): boolean {
  return !!declaredHost(granted, url);
}

export async function checkNet(granted: PluginPermissions, url: string, options: NetPermissionOptions = {}): Promise<NetVerdict> {
  const host = declaredHost(granted, url);
  if (!host) return { ok: false, url, reason: engineMessages('urlIsNotAllowed') };
  try {
    const literal = host.includes(':') || /^[\d.]+$/u.test(host);
    const addresses = literal ? [host] : await options.resolveHost?.(host);
    const address = addresses?.[0];
    if (address && addresses?.every(publicAddress)) return { ok: true, url, address };
  } catch {
    return { ok: false, url, reason: engineMessages('couldNotResolveTheDomain') };
  }
  return { ok: false, url, reason: engineMessages('couldNotVerifyAPublicAddress') };
}
