import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { base64UrlEncode, isRecord, tokenFromResponse } from '../auth/oauth.ts';
import { createPkce } from '../auth/pkce.ts';
import type { StoredToken } from '../auth/token-source.ts';
import type { FetchInit, FetchLike } from '../connectors/types.ts';
import { boundedBody, checkedUrl, defaultPolicy, McpHttpError, remoteFetch, requireOk } from './remote-http.ts';
import type { ClientRegistration, McpAuthDiscovery, McpStoredToken, SecretKey, SecretStore, UrlPolicy } from './types.ts';

const policies = new WeakMap<McpAuthDiscovery, UrlPolicy>();
const getJson = { method: 'GET', headers: { Accept: 'application/json' } };

async function requestJson(fetch: FetchLike, url: string, policy: UrlPolicy, init: FetchInit = getJson) {
  const res = await remoteFetch(fetch, url, init, policy);
  await requireOk(res);
  const json: unknown = await new Response(boundedBody(res)).json().catch(() => { throw new EngineMessageError('invalidOauthJsonResponse'); });
  if (!isRecord(json)) throw new EngineMessageError('invalidOauthResponse');
  return json;
}

function field(record: Record<string, unknown>, name: string): string {
  const value = record[name];
  if (typeof value !== 'string' || !value) throw new EngineMessageError('missingOAuthField', { name });
  return value;
}

function checkRedirect(uri: string) {
  const url = new URL(uri);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.username || url.password || url.hash) {
    throw new EngineMessageError('expectedLoopbackOauthRedirectUri');
  }
}

function challengeMetadata(header: string) {
  let bearer = false;
  for (const part of header.match(/(?:[^,",]|"(?:\\.|[^"\\])*")+/g) ?? []) {
    let param = part.trim();
    const scheme = /^(\w+)\s+(?!\s*=)/.exec(param);
    if (scheme) {
      bearer = scheme[1]!.toLowerCase() === 'bearer';
      param = param.slice(scheme[0].length);
    }
    const value = /^resource_metadata\s*=\s*"([^"]+)"$/i.exec(param);
    if (bearer && value) return value[1]!;
  }
  throw new EngineMessageError('missingBearerResourceMetadataChallenge');
}

export async function discoverMcpAuth(fetch: FetchLike, wwwAuthenticate: string, policy: UrlPolicy, expectedResource: string): Promise<McpAuthDiscovery> {
  if (!expectedResource) throw new EngineMessageError('originalResourceRequiredForOauthDiscovery');
  const resourceMetadataUrl = challengeMetadata(wwwAuthenticate);
  const prm = await requestJson(fetch, resourceMetadataUrl, policy);
  const resource = field(prm, 'resource');
  await checkedUrl(resource, policy);
  if (resource !== expectedResource) {
    throw new EngineMessageError('oauthResourceMismatch');
  }
  const issuer: unknown = Array.isArray(prm.authorization_servers) ? prm.authorization_servers[0] : undefined;
  if (typeof issuer !== 'string') throw new EngineMessageError('missingOauthIssuer');
  const as = await checkedUrl(issuer, policy);
  if (as.search) throw new EngineMessageError('invalidOauthIssuer');
  const path = as.pathname.replace(/\/$/, '');
  const metadata = await requestJson(fetch, as.origin + '/.well-known/oauth-authorization-server' + path, policy);
  if (metadata.issuer !== issuer) throw new EngineMessageError('oauthIssuerMismatch');
  if (!(Array.isArray(metadata.code_challenge_methods_supported) && metadata.code_challenge_methods_supported.includes('S256'))) {
    throw new EngineMessageError('oauthServerDoesNotSupportS256');
  }
  for (const key of ['authorization_endpoint', 'token_endpoint', ...(metadata.registration_endpoint === undefined ? [] : ['registration_endpoint'])]) {
    await checkedUrl(field(metadata, key), policy);
  }
  const discovery = Object.freeze({ resource, resourceMetadataUrl, authorizationServer: issuer, asMetadata: Object.freeze(metadata) });
  policies.set(discovery, policy);
  return discovery;
}

export async function registerClient(fetch: FetchLike, d: McpAuthDiscovery, cfg: {
  cimdUrl?: string; preregisteredClientId?: string; redirectUri: string;
}): Promise<ClientRegistration> {
  checkRedirect(cfg.redirectUri);
  const as = d.asMetadata;
  if (as.registration_endpoint) {
    try {
      const json = await requestJson(fetch, field(as, 'registration_endpoint'), policies.get(d) ?? defaultPolicy, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ client_name: 'ALTR Studio', redirect_uris: [cfg.redirectUri], response_types: ['code'],
          grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none' }),
      });
      return { method: 'dcr', clientId: field(json, 'client_id'), ...(typeof json.client_secret === 'string' ? { clientSecret: json.client_secret } : {}) };
    } catch (error) {
      if (!(error instanceof McpHttpError) || ![401, 403, 404, 405].includes(error.status)) throw error;
    }
  }
  if (cfg.cimdUrl && as.client_id_metadata_document_supported === true) {
    const url = new URL(cfg.cimdUrl);
    if (url.protocol !== 'https:' || url.pathname === '/' || url.username || url.password || url.hash) throw new EngineMessageError('invalidOauthCimdUrl');
    return { method: 'cimd', clientId: cfg.cimdUrl };
  }
  return cfg.preregisteredClientId ? { method: 'preregistered', clientId: cfg.preregisteredClientId } : { method: 'api-key' };
}

function clientId(reg: ClientRegistration) {
  if (reg.method === 'api-key') throw new EngineMessageError('apiKeyConnectionRequiresAConfiguredKey');
  return reg.clientId;
}

export function mcpAuthorizeUrl(d: McpAuthDiscovery, reg: ClientRegistration, p: { challenge: string; state: string; redirectUri: string; scope?: string }): string {
  checkRedirect(p.redirectUri);
  if (!policies.has(d)) throw new EngineMessageError('oauthDiscoveryRequired');
  const url = new URL(field(d.asMetadata, 'authorization_endpoint'));
  const params = { response_type: 'code', client_id: clientId(reg), redirect_uri: p.redirectUri, state: p.state,
    code_challenge: p.challenge, code_challenge_method: 'S256', resource: d.resource, ...(p.scope ? { scope: p.scope } : {}) };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.href;
}

async function grant(fetch: FetchLike, d: McpAuthDiscovery, reg: ClientRegistration, fields: Record<string, string>, now: () => number, previous?: StoredToken) {
  const body = new URLSearchParams({ ...fields, client_id: clientId(reg), resource: d.resource });
  if (reg.method === 'dcr' && reg.clientSecret) body.set('client_secret', reg.clientSecret);
  const json = await requestJson(fetch, field(d.asMetadata, 'token_endpoint'), policies.get(d) ?? defaultPolicy, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString(),
  });
  return { ...tokenFromResponse(json, now, previous),
    mcpBinding: { resource: d.resource, issuer: d.authorizationServer, clientId: clientId(reg) } };
}

export function mcpExchangeCode(fetch: FetchLike, d: McpAuthDiscovery, reg: ClientRegistration, p: { code: string; verifier: string; redirectUri: string }, now: () => number) {
  checkRedirect(p.redirectUri);
  return grant(fetch, d, reg, { grant_type: 'authorization_code', code: p.code, code_verifier: p.verifier, redirect_uri: p.redirectUri }, now);
}

function requireBinding(token: McpStoredToken | null, d: McpAuthDiscovery, reg: ClientRegistration) {
  const binding = token?.mcpBinding;
  if (!token || !binding || binding.resource !== d.resource || binding.issuer !== d.authorizationServer || binding.clientId !== clientId(reg)) {
    throw new EngineMessageError('mcpOauthLoginRequired');
  }
  return token;
}

export async function mcpRefresh(fetch: FetchLike, d: McpAuthDiscovery, reg: ClientRegistration, token: McpStoredToken, now: () => number) {
  requireBinding(token, d, reg);
  if (!token.refreshToken) throw new EngineMessageError('mcpOauthLoginRequired');
  return grant(fetch, d, reg, { grant_type: 'refresh_token', refresh_token: token.refreshToken }, now, token);
}

/** RFC 7009 토큰 해지. 서버가 revocation_endpoint 를 알리지 않았거나 해지가 거절되면 false. */
export async function mcpRevoke(fetch: FetchLike, d: McpAuthDiscovery, reg: ClientRegistration, token: StoredToken): Promise<boolean> {
  const endpoint = d.asMetadata.revocation_endpoint;
  if (typeof endpoint !== 'string' || !endpoint) return false;
  const body = new URLSearchParams(token.refreshToken
    ? { token: token.refreshToken, token_type_hint: 'refresh_token' } : { token: token.accessToken, token_type_hint: 'access_token' });
  body.set('client_id', clientId(reg));
  if (reg.method === 'dcr' && reg.clientSecret) body.set('client_secret', reg.clientSecret);
  const res = await remoteFetch(fetch, endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString(),
  }, policies.get(d) ?? defaultPolicy);
  await res.body?.cancel();
  return res.ok;
}

export function createMcpOAuthSession(o: {
  fetch: FetchLike; discovery: McpAuthDiscovery; registration: ClientRegistration; store: SecretStore;
  pluginId: string; serverId: string; redirectUri: string; now?: () => number;
  lock: { withLock<T>(key: string, fn: () => Promise<T>): Promise<T> };
}) {
  if (![o.pluginId, o.serverId].every(id => !!id && !id.includes(':'))) throw new EngineMessageError('invalidMcpTokenStoreKey');
  const key: SecretKey = `mcp:${o.pluginId}:${o.serverId}`;
  const now = o.now ?? Date.now;
  const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
  const lockKey = crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)).then(bytes =>
    'mcp-' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join(''));
  const load = async () => requireBinding(await o.store.load(key), o.discovery, o.registration);
  const fresh = (token: StoredToken) => token.expiresAt === undefined || token.expiresAt > now() + 120_000;
  async function authorization(rejected?: string) {
    const token = await load();
    const current = 'Bearer ' + token.accessToken;
    if (rejected ? rejected !== current : fresh(token)) return current;
    const refreshed = await o.lock.withLock(await lockKey, async () => {
      const latest = await load();
      if (latest.accessToken !== token.accessToken || (!rejected && fresh(latest))) return latest;
      const next = await mcpRefresh(o.fetch, o.discovery, o.registration, latest, now);
      await o.store.save(key, next);
      return next;
    });
    return 'Bearer ' + refreshed.accessToken;
  }
  return {
    auth: authorization, refreshAuth: authorization,
    async begin(scope?: string) {
      const pkce = await createPkce(random);
      const state = base64UrlEncode(random(32));
      let used = false;
      return {
        url: mcpAuthorizeUrl(o.discovery, o.registration, { challenge: pkce.challenge, state, redirectUri: o.redirectUri, scope }),
        async finish(code: string, returnedState: string) {
          if (used || state !== returnedState) throw new EngineMessageError('invalidMcpOauthState');
          used = true;
          await o.lock.withLock(await lockKey, async () => {
            const token = await mcpExchangeCode(o.fetch, o.discovery, o.registration, { code, verifier: pkce.verifier, redirectUri: o.redirectUri }, now);
            await o.store.save(key, token);
          });
        },
      };
    },
  };
}
