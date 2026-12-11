/// <reference types="node" />
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, test } from 'vitest';
import type { StoredToken } from '../auth/token-source.ts';
import * as mcp from './index.ts';

const stops: (() => void)[] = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });
const redirectUri = 'http://127.0.0.1:51821/oauth/callback';

async function fixture(mode: string) {
  let origin = '';
  const paths: string[] = [];
  const forms: URLSearchParams[] = [];
  const registrations: unknown[] = [];
  const server = createServer(async (req, res) => {
    paths.push(req.url ?? '');
    let body = '';
    for await (const chunk of req) body += chunk;
    res.setHeader('Content-Type', 'application/json');
    switch (req.url) {
      case '/mcp': return res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="mcp", resource_metadata="' + origin + '/prm"' }).end();
      case '/prm': return res.end(JSON.stringify({ resource: origin + '/mcp', authorization_servers: [origin + '/tenant'] }));
      case '/.well-known/oauth-authorization-server/tenant': return res.end(JSON.stringify({
        issuer: origin + '/tenant', authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token',
        ...(mode !== 'no-pkce' ? { code_challenge_methods_supported: ['S256'] } : {}),
        ...(mode === 'dcr' ? { registration_endpoint: origin + '/register' } : {}),
        client_id_metadata_document_supported: mode !== 'plain',
      }));
      case '/register':
        registrations.push(JSON.parse(body));
        return res.end(JSON.stringify({ client_id: 'fixture-client' }));
      case '/token':
        forms.push(new URLSearchParams(body));
        return res.end(JSON.stringify({ access_token: 'fixture-' + forms.length, expires_in: 10,
          ...(forms.length === 1 ? { refresh_token: 'fixture-refresh' } : {}) }));
      default: return res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  stops.push(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture address');
  origin = 'http://127.0.0.1:' + address.port;
  const policy = { allow: (url: string) => new URL(url).origin === origin };
  const transport = mcp.createHttpTransport({ url: origin + '/mcp', fetch, policy });
  const error: unknown = await transport.send(mcp.request(1, 'initialize')).catch((err: unknown) => err);
  if (!(error instanceof mcp.McpHttpError) || error.status !== 401) throw new Error('missing challenge');
  const discovery = await mcp.discoverMcpAuth(fetch, error.wwwAuthenticate, policy, origin + '/mcp');
  return { origin, paths, forms, discovery, registrations };
}

describe('MCP OAuth', () => {
  test.each([
    ['dcr', 'configured-client', 'dcr'], ['cimd', 'configured-client', 'cimd'],
    ['plain', 'configured-client', 'preregistered'], ['plain', undefined, 'api-key'],
  ])('discovers metadata and selects %s / %s as %s', async (mode, preregisteredClientId, method) => {
    const f = await fixture(mode!);
    const reg = await mcp.registerClient(fetch, f.discovery, {
      cimdUrl: 'https://client.example/metadata.json', preregisteredClientId, redirectUri,
    });
    expect(reg.method).toBe(method);
    expect(f.paths.slice(0, 3)).toEqual(['/mcp', '/prm', '/.well-known/oauth-authorization-server/tenant']);
    if (method === 'dcr') expect(f.registrations).toEqual([expect.objectContaining({ redirect_uris: [redirectUri], token_endpoint_auth_method: 'none' })]);
  });

  test('binds callback state and S256 verifier, sends resource on both grants, and persists a single concurrent refresh', async () => {
    const f = await fixture('dcr');
    const registration = await mcp.registerClient(fetch, f.discovery, { redirectUri });
    const saved = new Map<string, StoredToken>();
    let previous = Promise.resolve();
    const lockKeys = new Set<string>();
    const options: Parameters<typeof mcp.createMcpOAuthSession>[0] = { fetch, discovery: f.discovery, registration, redirectUri,
      lock: { withLock(key, fn) {
        lockKeys.add(key);
        const result = previous.then(fn);
        previous = result.then(() => {}, () => {});
        return result;
      } },
      pluginId: 'music', serverId: 'remote', now: () => 1000,
      store: { async load(key) { return saved.get(key) ?? null; }, async save(key, token) { saved.set(key, token); },
        async remove(key) { saved.delete(key); } },
    };
    const session = mcp.createMcpOAuthSession(options);
    const flow = await session.begin();
    const query = new URL(flow.url).searchParams;
    expect(query.get('resource')).toBe(f.origin + '/mcp');
    expect(query.get('code_challenge_method')).toBe('S256');
    await expect(flow.finish('fixture-code', 'wrong')).rejects.toThrow(/state/i);
    expect(f.forms).toHaveLength(0);
    await flow.finish('fixture-code', query.get('state')!);
    const form = f.forms[0]!;
    expect(createHash('sha256').update(form.get('code_verifier')!).digest('base64url')).toBe(query.get('code_challenge'));
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('resource')).toBe(f.origin + '/mcp');
    await expect(Promise.all([session.auth(), mcp.createMcpOAuthSession(options).auth()])).resolves.toEqual(['Bearer fixture-2', 'Bearer fixture-2']);
    expect(f.forms).toHaveLength(2);
    expect([...lockKeys]).toEqual([expect.stringMatching(/^mcp-[0-9a-f]{64}$/)]);
    expect(Object.fromEntries(f.forms[1]!)).toMatchObject({ grant_type: 'refresh_token', resource: f.origin + '/mcp', refresh_token: 'fixture-refresh' });
    expect(saved.get('mcp:music:remote')).toMatchObject({ accessToken: 'fixture-2', refreshToken: 'fixture-refresh', expiresAt: 11000 });
    const changed = await fixture('plain');
    await expect(mcp.createMcpOAuthSession({ ...options, discovery: changed.discovery }).auth()).rejects.toThrow(/login required/i);
    await expect(mcp.createMcpOAuthSession({ ...options, registration: { method: 'preregistered', clientId: 'different' } }).auth()).rejects.toThrow(/login required/i);
    saved.set('mcp:music:remote', { accessToken: 'unbound-fixture' });
    await expect(session.auth()).rejects.toThrow(/login required/i);
  });

  test('rejects metadata for a different resource, and rejects a private token endpoint before registration', async () => {
    const origin = 'https://93.184.216.34';
    const policy = { allow: (raw: string) => new URL(raw).origin === origin };
    const metadata = async (url: string) => Response.json(url.endsWith('/prm') ?
      { resource: origin + '/mcp', authorization_servers: [origin] } :
      { issuer: origin, code_challenge_methods_supported: ['S256'], authorization_endpoint: origin + '/authorize', token_endpoint: 'http://127.0.0.1/token' });
    const challenge = 'Bearer resource_metadata="' + origin + '/prm"';
    await expect(mcp.discoverMcpAuth(metadata, challenge, policy, origin + '/other')).rejects.toThrow(/resource mismatch/i);
    await expect(mcp.discoverMcpAuth(metadata, challenge, policy, origin + '/mcp')).rejects.toThrow(/policy/i);
  });

  test('requires the original resource and an explicit S256 advertisement', async () => {
    await expect(fixture('no-pkce')).rejects.toThrow(/S256/);
    const calls: string[] = [];
    const fetchMetadata = async (url: string) => { calls.push(url); return Response.json({}); };
    await expect(Reflect.apply(mcp.discoverMcpAuth, undefined, [fetchMetadata, 'Bearer resource_metadata="https://93.184.216.34/prm"', { allow: () => true }])).rejects.toThrow(/original resource/i);
    expect(calls).toEqual([]);
  });
});
