import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { publicAddress } from '../net/public-address.ts';
import type { FetchInit, FetchLike } from '../connectors/types.ts';
import type { McpTransport, UrlPolicy } from './types.ts';

export interface HttpOptions {
  url: string;
  fetch: FetchLike;
  policy?: UrlPolicy;
  auth?: () => Promise<string | undefined>;
  refreshAuth?: (rejected: string) => Promise<string | undefined>;
  maxBytes?: number;
}

export const legacyMode = Symbol('legacy MCP SSE');
export type RemoteTransport = McpTransport & { readonly [legacyMode]: boolean };
export const maxResponseBytes = 5 * 1024 * 1024;

type ResolveHost = (host: string) => Promise<readonly string[]>;
async function publicDestination(raw: string, resolve?: ResolveHost) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) return;
  const host = url.hostname;
  if (host.startsWith('[') || /^[\d.]+$/.test(host)) {
    const address = host.replace(/^\[|\]$/g, '');
    return publicAddress(address) ? address : undefined;
  }
  if (!host.includes('.') || /(?:^|\.)(?:localhost|local)\.?$/i.test(host)) return;
  const addresses = await resolve?.(host);
  return addresses?.every(publicAddress) ? addresses[0] : undefined;
}

export function createMcpUrlPolicy(resolve?: ResolveHost): UrlPolicy {
  return { allow: async raw => !!await publicDestination(raw, resolve).catch(() => undefined) };
}

export const defaultPolicy = createMcpUrlPolicy();
const pinnedPolicies = new WeakMap<FetchLike, UrlPolicy>();
export const policyFor = (o: HttpOptions) => o.policy ?? pinnedPolicies.get(o.fetch) ?? defaultPolicy;

export function abortable<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => {
      signal.throwIfAborted();
      return action();
    }).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function createPinnedMcpNetwork(resolve: ResolveHost,
  connect: (url: string, init: FetchInit, address: string) => Promise<Response>) {
  const policy = createMcpUrlPolicy(resolve);
  const fetch: FetchLike = async (raw, init) => {
    const signal = init.signal ?? deadline();
    const address = await abortable(signal, () => publicDestination(raw, resolve));
    if (!address) throw new EngineMessageError('mcpAddressRejectedByPolicy');
    return abortable(signal, () => connect(raw, { ...init, signal }, address));
  };
  pinnedPolicies.set(fetch, policy);
  return { policy, fetch };
}

export async function checkedUrl(raw: string, policy: UrlPolicy, signal = deadline()): Promise<URL> {
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash ||
      !await abortable(signal, async () => policy.allow(url.href))) {
    throw new EngineMessageError('mcpUrlRejectedByPolicy');
  }
  return url;
}

export class McpHttpError extends Error {
  readonly status: number;
  readonly wwwAuthenticate: string;
  constructor(response: Response) {
    super('MCP HTTP ' + response.status);
    this.status = response.status;
    this.wwwAuthenticate = response.headers.get('www-authenticate') ?? '';
  }
}

export const deadline = (...signals: (AbortSignal | undefined)[]) =>
  AbortSignal.any([AbortSignal.timeout(30_000), ...signals.filter((s): s is AbortSignal => !!s)]);

export async function remoteFetch(fetch: FetchLike, raw: string, init: FetchInit, policy: UrlPolicy) {
  const options = { ...init, redirect: 'manual' as const, credentials: 'omit' as const, signal: init.signal ?? deadline() };
  let url = await checkedUrl(raw, policy, options.signal);
  for (let i = 0; i <= 5; i++) {
    options.signal.throwIfAborted();
    if (!url.hostname.startsWith('[') && !/^[\d.]+$/.test(url.hostname) && !pinnedPolicies.has(fetch)) {
      throw new EngineMessageError('mcpHostnameRequiresAPinnedConnection');
    }
    const response = await abortable(options.signal, () => fetch(url.href, options));
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) break;
    const next = await checkedUrl(new URL(location, url).href, policy, options.signal);
    if (next.origin !== url.origin || (init.method !== 'GET' && ![307, 308].includes(response.status))) {
      throw new EngineMessageError('mcpRedirectOriginOrMethodRejected');
    }
    url = next;
  }
  throw new EngineMessageError('mcpRedirectLimitExceeded');
}

export function boundedBody(response: Response, limit = maxResponseBytes) {
  if (!response.body) throw new EngineMessageError('missingMcpResponseBody');
  let size = 0;
  return response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) throw new EngineMessageError('mcpResponseByteLimitExceeded');
      controller.enqueue(chunk);
    },
  }));
}

export async function requireOk(response: Response) {
  if (response.ok) return;
  await response.body?.cancel();
  throw new McpHttpError(response);
}

export async function sendHttp(o: HttpOptions, url: string, init: FetchInit) {
  const policy = policyFor(o);
  const signal = init.signal ?? deadline();
  const send = (authorization?: string) => remoteFetch(o.fetch, url, { ...init, signal, headers: {
    ...init.headers, ...(authorization ? { Authorization: authorization } : {}),
  } }, policy);
  const auth = o.auth && await abortable(signal, o.auth);
  const response = await send(auth);
  if (response.status !== 401 || !auth || !o.refreshAuth) return response;
  await response.body?.cancel();
  return send(await abortable(signal, () => o.refreshAuth!(auth)));
}
