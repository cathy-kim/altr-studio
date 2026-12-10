import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { buildOcplugin, createHttpTransport, createMcpClient, createMcpOAuthSession, discoverMcpAuth, mcpRevoke, registerClient, SERVICE_CONNECTORS,
  type ClientRegistration, type McpAuthDiscovery, type McpInstallSource, type McpStoredToken, type PluginConnections,
  type InstalledPlugin, type PluginManifest, type RemoteMcpGrant, type SecretKey, type ServiceConnector, type ServiceConnectorStatus, type ToolDef } from '@opencharacter/core/studio';
import { createNodeMcpNetwork, createRefreshLock, fileSecretStore, secretCipherAvailable, type createPluginManager } from '@opencharacter/node/studio';

const providers = () => [
  { name: 'Suno', url: 'https://api.suno.com/mcp' }, { name: 'ElevenLabs', url: 'https://api.elevenlabs.io/v1/mcp' },
  { name: 'Figma', url: 'https://mcp.figma.com/mcp' }, { name: desktopMessages('notionWorldGuide'), url: 'https://mcp.notion.com/mcp' },
];
const identifier = (source: string) => 'mcp-' + createHash('sha256').update(source).digest('hex').slice(0, 24);
const serverPluginId = (url: string) => identifier(JSON.stringify({ id: 'remote', transport: 'http', url }));
const secretKey = (url: string): SecretKey => `mcp:${serverPluginId(url)}:remote`;
interface Account { challenge?: string; registration?: ClientRegistration; token?: McpStoredToken; apiKey?: string }
type Network = ReturnType<typeof createNodeMcpNetwork>;
type Manager = Pick<ReturnType<typeof createPluginManager>, 'fromSource' | 'list' | 'remove'>;
/** 커넥터 로그인은 화면이 구분할 수 있게 오류를 코드로 낸다. accountId 를 주면 기존 계정 id 를 이어 써서 설치본이 그대로 열린다. */
interface ConnectorLogin { accountId?: string }
const httpStatus = (error: unknown) => (error as { status?: unknown } | null)?.status;

export function createPluginConnections(home: string, network: Network, open: (url: string) => Promise<void>, isolated = false,
  env: NodeJS.ProcessEnv = {}, keychain: () => boolean = secretCipherAvailable) {
  const secrets = fileSecretStore(join(home, 'auth.json'));
  const migrated = new Set<string>();
  const lock = createRefreshLock(home);
  const eleven = 'https://api.elevenlabs.io/v1/mcp';
  const elevenConfig = { cimdUrl: env.OC_ELEVEN_CIMD_URL, preregisteredClientId: env.OC_ELEVEN_CLIENT_ID };
  const elevenSetup = () => !elevenConfig.cimdUrl && !elevenConfig.preregisteredClientId
    ? desktopMessages('elevenlabsOauthRequiresARegisteredClientIdOcEleven') : undefined;
  async function load(url: string) {
    const key = secretKey(url);
    if (migrated.has(url)) return secrets.load(key);
    return lock.withLock(identifier(url), async () => {
      const latest = await secrets.load(key);
      const path = join(home, 'mcp-accounts', identifier(url) + '.json');
      if (latest) {
        try { await unlink(path); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
        migrated.add(url);
        return latest;
      }
      let legacy: Account;
      try { legacy = JSON.parse(await readFile(path, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW })); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return null;
      }
      const oauth = legacy.challenge && legacy.registration && { challenge: legacy.challenge, registration: legacy.registration };
      const token = legacy.apiKey ? { accessToken: legacy.apiKey } : legacy.token;
      if (!token?.accessToken || !legacy.apiKey && (!oauth || legacy.token?.mcpBinding?.resource !== url)) throw new Error(desktopMessages('reconnectYourMcpAccount'));
      const record = { ...token, mcpConnection: { url, id: randomUUID(), ...(oauth && { oauth }) } };
      await secrets.save(key, record);
      await unlink(path);
      migrated.add(url);
      return record;
    });
  }
  function resource(input: string) {
    if (isolated) throw new Error(desktopMessages('externalMcpCallsAreUnavailableInIsolatedMode'));
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search)
      throw new Error(desktopMessages('enterAnHttpsMcpUrlWithoutCredentials'));
    return url.href;
  }
  function session(url: string, discovery: McpAuthDiscovery, registration: ClientRegistration, challenge: string, redirectUri: string, id: string, login = false) {
    return createMcpOAuthSession({ ...network, discovery, registration, redirectUri, lock, pluginId: serverPluginId(url), serverId: 'remote',
      store: { async load(key) {
        const token = await secrets.load(key);
        return token?.mcpConnection?.id === id ? token : null;
      }, save: (key, token) => lock.withLock(identifier(url), async () => {
        if (!login && (await secrets.load(key))?.mcpConnection?.id !== id) throw new Error(desktopMessages('mcpAccountChanged'));
        await secrets.save(key, { ...token, mcpConnection: { id, url, oauth: { registration, challenge } } });
      }), remove: key => secrets.remove(key) } });
  }
  async function authorization(url: string, accountId?: string, rejected?: string) {
    const record = await load(url);
    const account = record?.mcpConnection;
    if (accountId && account?.id !== accountId) throw new Error(desktopMessages('mcpAccountChangedReinstallThePlugin'));
    if (!record || !account || account.url !== url) return undefined;
    if (!account.oauth || !rejected && (record.expiresAt ?? Infinity) > Date.now() + 120_000) return 'Bearer ' + record.accessToken;
    const { challenge, registration } = account.oauth;
    const discovery = await discoverMcpAuth(network.fetch, challenge, network.policy, url);
    return session(url, discovery, registration, challenge, 'http://127.0.0.1:1/callback', account.id).auth(rejected);
  }
  function client(input: string, key?: string, anonymous = false, accountId?: string) {
    const url = resource(input);
    if (anonymous) return createMcpClient(createHttpTransport({ url, ...network }));
    if (key) {
      if (key.startsWith('sk_live_')) throw new Error(desktopMessages('stripeLiveKeysAreUnavailable'));
      return createMcpClient(createHttpTransport({ url, ...network, auth: async () => 'Bearer ' + key }));
    }
    return createMcpClient(createHttpTransport({ url, ...network,
      auth: () => authorization(url, accountId),
      refreshAuth: rejected => authorization(url, accountId, rejected) }));
  }
  // 커넥터 토큰은 암호화 저장(키체인)에만 둔다. 못 쓰면 평문으로 내려가지 않고 연결을 거절한다.
  function requireKeychain(url: string) {
    if (SERVICE_CONNECTORS.some(c => c.mcpUrl === url) && !keychain()) throw new Error('keychain_required');
  }
  let manager: Manager | undefined;
  async function login(input: string, connector?: ConnectorLogin) {
    const url = resource(input);
    requireKeychain(url);
    if (url === eleven && elevenSetup()) throw new Error(elevenSetup());
    const response = await network.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'ALTR Studio', version: '1' } } }) });
    const challenge = response.headers.get('www-authenticate');
    await response.body?.cancel();
    if (response.status !== 401 || !challenge) throw new Error(desktopMessages('noOauthRequestCheckTheAuthenticationMethodInThe'));
    const discovery = await discoverMcpAuth(network.fetch, challenge, network.policy, url);
    const server = createServer();
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error(desktopMessages('couldNotOpenTheSignInCallback'));
      const redirectUri = 'http://127.0.0.1:' + address.port + '/callback';
      const registration = await registerClient(network.fetch, discovery, { redirectUri, ...(url === eleven && elevenConfig) }).catch(error => {
        const status = httpStatus(error);
        if (connector && typeof status === 'number' && status >= 400 && status < 500) throw new Error('client_registration_required');
        throw error;
      });
      if (registration.method === 'api-key')
        throw new Error(connector ? 'client_registration_required' : desktopMessages('oauthClientRegistrationIsRequiredYouCanUseAn'));
      const scope = url === 'https://api.suno.com/mcp' ? 'credits:spend' : undefined;
      const flow = await session(url, discovery, registration, challenge, redirectUri, connector?.accountId ?? randomUUID(), true).begin(scope);
      const state = new URL(flow.url).searchParams.get('state');
      let receive!: (code: string) => void;
      let fail!: (reason: Error) => void;
      const callback = new Promise<string>((resolve, reject) => { receive = resolve; fail = reject; });
      server.on('request', (request, res) => {
        const returned = new URL(request.url ?? '/', redirectUri);
        if (request.method !== 'GET' || returned.pathname !== '/callback' || returned.searchParams.get('state') !== state) {
          res.writeHead(400).end();
          if (connector && request.method === 'GET' && returned.pathname === '/callback') fail(new Error('state_mismatch'));
          return;
        }
        const code = returned.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(desktopMessages('returnToOpencharacter'));
        if (code) receive(code); else fail(new Error(connector ? 'sign_in_canceled' : desktopMessages('signInCanceled')));
      });
      const timer = setTimeout(() => fail(new Error(connector ? 'sign_in_timeout' : desktopMessages('signInTimedOut'))), 5 * 60_000);
      try {
        const [code] = await Promise.all([callback, open(flow.url)]);
        await flow.finish(code, state!);
      } finally { clearTimeout(timer); }
    } finally { server.close(); server.closeAllConnections(); }
  }
  async function probe(input: string, key?: string, anonymous = false) {
    const url = resource(input);
    const existing = anonymous ? null : await load(url);
    const accountId = existing?.mcpConnection?.id;
    const remote = client(url, key, anonymous || !key && !accountId, accountId);
    try {
      await remote.initialize();
      const tools = await remote.listTools();
      if (key && !anonymous) {
        requireKeychain(url);
        return await lock.withLock(identifier(url), async () => {
          const latest = await secrets.load(secretKey(url));
          const id = latest?.accessToken === key && !latest.mcpConnection?.oauth && latest.mcpConnection?.id || randomUUID();
          await secrets.save(secretKey(url), { accessToken: key, mcpConnection: { id, url } });
          return { accountId: id, tools };
        });
      }
      return { accountId, tools };
    } finally { await remote.close(); }
  }
  const api: PluginConnections = {
    providers: () => Promise.all(providers().map(async p => {
      const token = await load(p.url);
      return { ...p, ...(p.url === eleven && elevenSetup() && { oauthSetup: elevenSetup() }),
        connected: !!token && (!!token.refreshToken || (token.expiresAt ?? Infinity) > Date.now()) };
    })),
    login: url => login(url),
    async probe(input, key, anonymous) {
      const { tools } = await probe(input, key, anonymous);
      return tools.map(({ name, description, effectHint, inputSchema }) => ({ name, description, inputSchema, effect: effectHint ?? 'delete' }));
    },
    connectors: () => Promise.all(SERVICE_CONNECTORS.map(async (c): Promise<ServiceConnectorStatus> => {
      const token = await load(c.mcpUrl).catch(() => null);
      return { id: c.id, connected: !!token && (!!token.refreshToken || (token.expiresAt ?? Infinity) > Date.now()),
        ...(!keychain() && { needsSetup: 'keychain_required' as const }) };
    })),
    async previewConnector(id) {
      const c = catalogEntry(id);
      return { id: c.id, name: c.name, net: [...c.hosts], accountLabel: c.accountLabel, access: c.access };
    },
    async connectConnector(id) {
      const c = catalogEntry(id);
      if (!manager) throw new Error('connector_install_unavailable');
      const url = resource(c.mcpUrl);
      const previous = await load(url).catch(() => null);
      try { await login(url, { accountId: previous?.mcpConnection?.id }); }
      catch (error) {
        if (error instanceof Error && error.message === 'client_registration_required')
          return { id: c.id, connected: false, needsSetup: 'client_registration_required' };
        throw error;
      }
      const pluginId = serverPluginId(url);
      // 같은 커넥터를 다시 연결하면 계정 id 를 이어 쓰므로 토큰만 바뀌고 설치본은 그대로 열린다.
      if ((await manager.list()).some(p => p.id === pluginId)) return { id: c.id, connected: true, pluginId };
      try {
        const importer = manager.fromSource(() => connectorArchive(c));
        const preview = await importer.inspect({ mcpUrl: url });
        await importer.install({ mcpUrl: url }, preview.permissions, preview.target);
      } catch (error) {
        // 반쯤 설치된 상태를 남기지 않는다. 방금 저장한 토큰을 지운다.
        await lock.withLock(identifier(url), () => secrets.remove(secretKey(url)));
        throw error;
      }
      return { id: c.id, connected: true, pluginId };
    },
    async disconnect(id) {
      const url = catalogEntry(id).mcpUrl;
      const record = await load(url).catch(() => null);
      const oauth = record?.mcpConnection?.oauth;
      // 해지는 최선 시도다. 격리(테스트) 모드는 외부 호출을 하지 않고, 실패해도 이 기기의 토큰은 지운다.
      if (record && oauth && !isolated) {
        await discoverMcpAuth(network.fetch, oauth.challenge, network.policy, url)
          .then(discovery => mcpRevoke(network.fetch, discovery, oauth.registration, record)).catch(() => false);
      }
      await lock.withLock(identifier(url), () => secrets.remove(secretKey(url)));
      // 이 커넥터로 설치한 플러그인도 지운다(플러그인 폴더만 지우고 작품 데이터는 건드리지 않는다).
      const pluginId = serverPluginId(url);
      if (manager && (await manager.list()).some(p => p.id === pluginId)) await manager.remove(pluginId);
    },
  };
  function catalogEntry(id: string) {
    const connector = SERVICE_CONNECTORS.find(c => c.id === id);
    if (!connector) throw new Error('unknown_connector');
    return connector;
  }
  async function connectorArchive(c: ServiceConnector) {
    const { tools } = await probe(c.mcpUrl);
    const names = tools.map(t => t.name).filter(name => !c.toolAllowlist || c.toolAllowlist.includes(name));
    return archive({ mcpUrl: c.mcpUrl, tools: names }, true);
  }
  // desktopOnly: 커넥터 설치본은 토큰이 이 기기에만 있으므로 웹·모바일 실행기가 부르지 않게 한다.
  async function archive(source: McpInstallSource, desktopOnly = false) {
    let server: PluginManifest['contains']['mcp'][number];
    let host: string;
    let remoteMcp: RemoteMcpGrant | undefined;
    // 서버가 선언한 effect 힌트가 없는 도구는 delete 로 본다(실행 직전 확인 대상). stdio 는 탐색하지 않으므로 항상 delete.
    const effects = new Map<string, 'read' | 'write' | 'delete'>();
    if ('mcpUrl' in source) {
      const url = resource(source.mcpUrl);
      const { accountId, tools } = await probe(url, undefined, source.anonymous);
      if (!source.tools?.every(name => tools.some(t => t.name === name))) throw new Error(desktopMessages('selectToolsToInstallFromTheTestResults'));
      for (const t of tools) if (t.effectHint) effects.set(t.name, t.effectHint);
      server = { id: source.anonymous ? 'public' : 'remote', transport: 'http', url };
      remoteMcp = { url, serverId: server.id, ...(accountId && { accountId }), tools: source.tools.map(name => {
        const tool = tools.find(t => t.name === name)!;
        return { name, description: tool.description, inputSchema: tool.inputSchema };
      }) };
      host = new URL(url).hostname;
    } else {
      if (!source.localCommand.trim() || !Array.isArray(source.args) || !source.args.every(arg => typeof arg === 'string' && !arg.includes('\0')))
        throw new Error(desktopMessages('checkTheExecutableAndArguments'));
      server = { id: 'local', transport: 'stdio', command: source.localCommand, args: source.args };
      host = desktopMessages('thisDevice');
    }
    if (!source.tools?.length || new Set(source.tools).size !== source.tools.length) throw new Error(desktopMessages('selectToolsToInstall'));
    const id = identifier(JSON.stringify(server));
    const remote = server.transport === 'http';
    const cost = remote ? 'external' : 'subscription';
    const built = await buildOcplugin({ manifest: { manifestVersion: 1, id, version: '1.0.0', name: server.transport === 'stdio' ? server.command : host,
      command: '/' + id, contains: { skills: [], mcp: [server] }, chat: false, runs_on: remote && !desktopOnly ? ['desktop', 'web'] : ['desktop'],
      permissions: { fs: { read: [], write: [] }, net: remote ? [host] : [], accounts: [], cost, adult: false },
      tools: source.tools.map(name => ({ name, cost, effect: effects.get(name) ?? 'delete' })), price: { mode: 'free' }, license: 'personal', author: { id, name: host } },
      files: [] });
    return { zip: built.zip, origin: 'file' as const, ...(remoteMcp && { remoteMcp }) };
  }
  function personalAccount(url: string) {
    if (isolated) return;
    const voiceId = url === eleven && env.OC_PERSONAL_ELEVENLABS_KEY ? env.OC_PERSONAL_ELEVENLABS_VOICE_ID : undefined;
    const secret = url === eleven ? (voiceId ? env.OC_PERSONAL_ELEVENLABS_KEY : env.OC_PERSONAL_ELEVEN_ACCESS_TOKEN)
      : url === 'https://api.suno.com/mcp' ? env.OC_PERSONAL_SUNO_ACCESS_TOKEN : undefined;
    if (!secret || secret.startsWith('sk_live_')) return;
    return { id: identifier(JSON.stringify([url, voiceId, secret])), secret, voiceId, pluginId: url === eleven ? 'voice' : 'bgm' };
  }
  function builtinVoiceRest(entry: Pick<InstalledPlugin, 'id' | 'trust' | 'remoteMcp'>) {
    const grant = entry.remoteMcp;
    const personal = personalAccount(eleven);
    if (entry.id !== 'voice' || entry.trust !== 'builtin' || !personal?.voiceId || grant?.accountId !== personal.id ||
      grant.url !== eleven || grant.serverId !== 'elevenlabs' || !grant.tools.some(t => t.name === 'voice_rest')) return;
    return { voiceId: personal.voiceId, async apiKey() {
      if (personalAccount(eleven)?.id !== grant.accountId) throw new Error(desktopMessages('voiceAccountChangedReinstallThePlugin'));
      return personal.secret;
    } };
  }
  function runtimeTool(entry: InstalledPlugin, server: Extract<PluginManifest['contains']['mcp'][number], { transport: 'http' }>, name: string) {
    const grant = entry.remoteMcp;
    const definition: ToolDef | undefined = grant?.tools.find(tool => tool.name === name);
    if (grant && (!definition || grant.url !== server.url || grant.serverId !== server.id)) throw new Error(desktopMessages('mcpToolWasNotApprovedDuringInstallation'));
    return { definition, open: () => {
      const personal = entry.trust === 'builtin' && personalAccount(server.url);
      if (personal && !personal.voiceId && personal.pluginId === entry.id && personal.id === grant?.accountId)
        return client(server.url, personal.secret);
      return client(server.url, undefined, !grant?.accountId, grant?.accountId);
    } };
  }
  async function builtinGrant(server: Extract<PluginManifest['contains']['mcp'][number], { transport: 'http' }>, tool: string) {
    const saved = (await load(server.url))?.mcpConnection?.id;
    const personal = saved ? undefined : personalAccount(server.url);
    const accountId = saved ?? personal?.id;
    if (personal?.voiceId) tool = 'voice_rest';
    return { url: server.url, serverId: server.id, ...(accountId && { accountId }),
      tools: [{ name: tool, description: tool, inputSchema: { type: 'object' } }] };
  }
  /** 커넥터 설치·제거에 쓸 플러그인 관리자를 붙인다. 없으면 connectConnector 는 설치하지 않고 거절한다. */
  function attachManager(value: Manager) { manager = value; }
  return { api, archive, attachManager, builtinGrant, runtimeTool, builtinVoiceRest };
}
