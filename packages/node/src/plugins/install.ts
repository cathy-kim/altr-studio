import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { constants, lstatSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AccountProviderIdSchema, PATH_SEGMENT_ID, canonicalJson, getLocale, installPolicy, parseManifest, parseSkillMd, pluginEdition, readOcplugin, scanDanger, type PluginInstallScope, type PackListing,
  type InstalledPlugin, type InstallPreview, type InstallSource, type InstallTarget, type PluginApi, type PluginPermissions, type TrustedKey, type VerifyEd25519 } from '@opencharacter/core/studio';
import type { Entitlements } from './entitlement-port.ts';
import { PluginStore, privateDir, type StoredPlugin } from './store.ts';
import { createStdioTransport } from './stdio-transport.ts';
import { comparePluginVersions } from '@opencharacter/core/studio';

const verifySignature: VerifyEd25519 = async (raw, bytes, signature) => verify(null, bytes,
  createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw).toString('base64url') } }), signature);

interface Options {
  store: PluginStore;
  developerMode?: boolean;
  keyScope?: TrustedKey['scope'];
  marketAccountKey?: string | (() => Promise<string>);
  entitlements?: Entitlements;
  /** prod 범위 고정 공개 키 목록. 빈 배열이면 모든 prod 키를 거부(FAIL CLOSED). undefined 이면 필터 없음(local-dev 용). */
  pinnedPublicKeys?: string[];
  /**
   * stdio MCP(로컬 명령 실행)를 담은 플러그인을 설치하기 직전에 메인 프로세스가 사용자에게 묻는다.
   * false 를 돌려주면 설치하지 않는다. 내장(builtin) 플러그인에는 묻지 않는다.
   * 필수다. 빠뜨리면 컴파일이 실패해 확인 없이 설치되는 경로가 생기지 않는다.
   */
  confirmStdio: (info: { pluginId: string; name: string; commands: { command: string; args: string[] }[] }) => Promise<boolean>;
}

/** prod 범위 키를 고정 목록으로 필터링한다. 빈 목록 = FAIL CLOSED. */
function isPinned(key: TrustedKey, keyScope: TrustedKey['scope'], pinnedPublicKeys?: string[]): boolean {
  if (keyScope !== 'prod' || pinnedPublicKeys === undefined) return true;
  return pinnedPublicKeys.includes(key.publicKey);
}

function installed(plugins: StoredPlugin[], id: string) {
  const entry = plugins.find(plugin => plugin.id === id);
  if (!entry) throw new Error(nodeMessages('pluginIsNotInstalled'));
  return entry;
}

export function createPluginManager({ store, developerMode = false, keyScope = 'prod', entitlements, marketAccountKey, pinnedPublicKeys, confirmStdio }: Options) {
  async function purchase(id: string, version: string, adult: boolean) {
    if (!entitlements) throw new Error(nodeMessages('missingEntitlement'));
    return entitlements.requireClaims(id, version, adult);
  }
  function update(id: string, change: (entry: InstalledPlugin) => void) {
    return store.write(() => {
      const state = store.state(true);
      change(installed(state.plugins, id));
      store.saveState(state);
    });
  }
  async function authorize(id: string) {
    const entry = installed(store.state(true).plugins, id);
    if (!entry.enabled) throw new Error(nodeMessages('pluginDisabled'));
    if (!lstatSync(entry.dir).isDirectory()) throw new Error(nodeMessages('invalidPluginDirectory'));
    const path = join(entry.dir, 'plugin.json');
    const bytes = readFileSync(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
    if (createHash('sha256').update(bytes).digest('hex') !== entry.manifestDigest) throw new Error(nodeMessages('installedManifestChanged'));
    const raw = JSON.parse(bytes.toString('utf8'));
    const parsed = parseManifest(raw, { origin: entry.trust === 'builtin' ? 'bundled' : 'file' });
    if (!parsed.ok || parsed.manifest.id !== id || parsed.manifest.version !== entry.version) throw new Error(nodeMessages('invalidInstalledManifest'));
    if (!installPolicy(entry.trust, parsed.manifest, { developerMode }).allow) throw new Error(nodeMessages('executionBlockedByPluginPolicy'));
    const receipt = entry.entitlementKid || parsed.manifest.price.mode === 'once'
      ? await purchase(id, entry.version, parsed.manifest.permissions.adult) : undefined;
    const current = installed(store.state(true).plugins, id);
    if (!current.enabled || current.installedAt !== entry.installedAt || current.manifestDigest !== entry.manifestDigest) throw new Error(nodeMessages('pluginDisabledOrReplaced'));
    if (current.trust === 'verified') {
      const signer = current.signer;
      const keys = store.keys().filter(k => k.scope === keyScope && k.kid === signer?.kid);
      const key = keys[0];
      // 취소(revoked) 키는 forRun 경로에서 항상 거부. verify-only 는 아카이브 서명 검증(inspectArchive)에서만 허용.
      const revokedBlocked = key?.revoked ?? false;
      if (keys.length !== 1 || revokedBlocked || key?.publicKey !== signer?.publicKey) throw new Error(nodeMessages('untrustedPluginSigningKey'));
      if (!isPinned(key!, keyScope, pinnedPublicKeys)) throw new Error(nodeMessages('untrustedPluginSigningKey'));
    }
    if (parsed.manifest.permissions.adult && !current.granted.adult) throw new Error(nodeMessages('adultPermissionRevoked'));
    return { entry: current, manifest: parsed.manifest, receipt };
  }
  async function inspectArchive(bytes: Uint8Array, origin: 'file' | 'market' | 'bundled') {
    const zip = new Uint8Array(bytes);
    const keys = store.keys().filter(key => key.scope === keyScope && isPinned(key, keyScope, pinnedPublicKeys));
    let signer: TrustedKey | undefined;
    const result = await readOcplugin(zip, { origin, keys, verify: async (raw, bytes, sig) => {
      const matches = keys.filter(k => k.publicKey === Buffer.from(raw).toString('base64url'));
      signer = matches[0];
      return matches.length === 1 && verifySignature(raw, bytes, sig);
    } });
    if (!result.ok) throw new Error(result.issues.map(issue => issue.message).join(', '));
    const { manifest, files, kind, trust } = result;
    const policy = installPolicy(trust, manifest, { developerMode });
    if (!policy.allow) throw new Error(nodeMessages('installBlocked', { reason: policy.blocked.join(', ') }));
    for (const path of manifest.contains.skills) {
      if (!parseSkillMd(new TextDecoder('utf-8', { fatal: true }).decode(files[path])).ok) throw new Error(nodeMessages('skillInvalid', { path }));
    }
    const digest = createHash('sha256').update(zip).digest('hex');
    const target: InstallTarget = { pluginId: manifest.id, version: manifest.version, digest, trust };
    const edition = pluginEdition(manifest, getLocale());
    const preview: InstallPreview = { pluginId: manifest.id, version: manifest.version, title: edition?.name ?? manifest.name,
      description: edition?.description,
      author: manifest.author, license: manifest.license, price: manifest.price, adult: manifest.permissions.adult,
      badges: [], kind, trust, permissions: manifest.permissions, target,
      danger: manifest.contains.mcp.flatMap(mcp => mcp.transport === 'stdio' ? scanDanger(mcp.command, mcp.args) : []) };
    return { manifest, files, kind, trust, keys, signer, preview, origin };
  }

  async function publish(archive: Awaited<ReturnType<typeof inspectArchive>>, consent: PluginPermissions, scope?: PluginInstallScope) {
    const { manifest, files, kind, trust, keys, signer } = archive;
    const declared = manifest.permissions;
    const subset = (selected: readonly string[], allowed: readonly string[]) =>
      Array.isArray(selected) && selected.every(value => allowed.includes(value));
    if (kind === 'local-mcp' ? canonicalJson(consent) !== canonicalJson(declared) :
      !consent || canonicalJson(consent.fs?.read) !== canonicalJson(declared.fs.read) ||
      !subset(consent.fs.write, declared.fs.write) || !subset(consent.net, declared.net) ||
      (kind === 'remote-mcp' && !subset(declared.net, consent.net)) ||
      !subset(consent.accounts, declared.accounts) || (declared.accounts.length && !consent.accounts.length) ||
      consent.cost !== declared.cost || consent.adult !== declared.adult) throw new Error(nodeMessages('pluginConsentMismatch'));
    if (scope && (scope.packId !== undefined && (typeof scope.packId !== 'string' || !PATH_SEGMENT_ID.test(scope.packId)) ||
      scope.provider !== undefined && (!AccountProviderIdSchema.safeParse(scope.provider).success ||
      declared.adult && scope.provider !== 'grok' || declared.accounts.length && !consent.accounts.includes(scope.provider)))) {
      throw new Error(nodeMessages('invalidPluginConsentScope'));
    }
    if (scope?.publicationCheck !== undefined && (typeof scope.publicationCheck !== 'boolean' ||
      manifest.id !== 'humanize' || trust !== 'builtin')) throw new Error(nodeMessages('invalidPublicationCheckConsent'));
    const stdio = manifest.contains.mcp.flatMap(mcp => mcp.transport === 'stdio' ? [{ command: mcp.command, args: mcp.args ?? [] }] : []);
    if (stdio.length > 0 && trust !== 'builtin' &&
      !await confirmStdio({ pluginId: manifest.id, name: manifest.name, commands: stdio })) throw new Error(nodeMessages('stdioInstallDeclined'));
    const { id, version } = manifest;
    const entitlementKid = manifest.price.mode === 'once' ? (await purchase(id, version, manifest.permissions.adult)).kid : undefined;
    const accountKey = archive.origin === 'file' ? undefined :
      typeof marketAccountKey === 'function' ? await marketAccountKey() : marketAccountKey;
    return store.write(() => {
      const state = store.state(true);
      if (canonicalJson(store.keys().filter(key => key.scope === keyScope)) !== canonicalJson(keys)) throw new Error(nodeMessages('trustKeysChangedDuringInstall'));
      const dir = store.directory(manifest);
      const previous = state.plugins.find(p => p.id === id);
      if (lstatSync(dir, { throwIfNoEntry: false }) || (previous && (
        archive.origin === 'file' || previous.trust !== trust || previous.signer?.publicKey !== signer?.publicKey ||
        comparePluginVersions(version, previous.version) <= 0))) throw new Error(nodeMessages('pluginAlreadyInstalledOrUpdateSourceChanged'));
      const stage = mkdtempSync(join(privateDir(join(store.root, '.staging')), 'install-'));
      try {
        for (const [path, data] of Object.entries(files)) {
          if (path.split('/')[0]?.toLowerCase() === '.run') throw new Error(nodeMessages('reservedRuntimeDirectory'));
          const target = join(stage, path);
          privateDir(dirname(target));
          writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
        }
        const entry: StoredPlugin = { id, version, dir, trust, kind, origin: archive.origin, enabled: true, granted: structuredClone(consent), signer,
          ...(scope && { scope: { provider: scope.provider, packId: scope.packId,
            ...(scope.publicationCheck && { publicationCheck: true }) } }),
          ...(archive.preview.target.remoteMcp && { remoteMcp: archive.preview.target.remoteMcp }),
          manifestDigest: createHash('sha256').update(files['plugin.json']!).digest('hex'),
          installedAt: Date.now(), ...(entitlementKid === undefined ? {} : { entitlementKid }) };
        if (previous) entry.enabled = previous.enabled;
        if (archive.origin === 'file') entry.marketAccountKey = null;
        else if (previous && previous.marketAccountKey !== null) entry.marketAccountKey = previous.marketAccountKey;
        else if (accountKey) {
          entry.marketAccountKey = accountKey;
          store.queueInstallReport(state, accountKey, id);
        }
        store.prepare(entry, previous);
        renameSync(stage, dir);
        state.plugins = [...state.plugins.filter(p => p.id !== id), entry];
        if (trust === 'builtin') state.builtinDownloads = [...new Set([...(state.builtinDownloads ?? []), id])];
        store.saveState(state);
        return entry;
      } finally {
        rmSync(stage, { recursive: true, force: true });
        store.recover();
      }
    });
  }

  return {
    async readMarketPack(zip: Uint8Array, item: PackListing) {
      const archive = await inspectArchive(zip, 'market');
      if (archive.trust !== 'verified' || archive.manifest.id !== item.pluginId || archive.manifest.version !== item.version ||
          archive.manifest.permissions.adult !== (item.rating === '19') || canonicalJson(archive.manifest.price) !== canonicalJson(item.price) ||
          !archive.files['pack.ocpack']) throw new Error(nodeMessages('packSignatureOrVersionMismatch'));
      return archive.files['pack.ocpack'];
    },
    async matchesMarketReceipt(zip: Uint8Array, entry: StoredPlugin) {
      const archive = await inspectArchive(zip, 'market');
      return archive.trust === 'verified' && archive.signer?.publicKey === entry.signer?.publicKey &&
        createHash('sha256').update(archive.files['plugin.json']!).digest('hex') === entry.manifestDigest;
    },
    async inspectBundled(zip: Uint8Array, remoteMcp?: InstallTarget['remoteMcp']) {
      const { preview } = await inspectArchive(zip, 'bundled');
      if (remoteMcp) preview.target.remoteMcp = remoteMcp;
      return preview;
    },
    async installBundled(zip: Uint8Array, consent: PluginPermissions, target: InstallTarget, scope?: PluginInstallScope, remoteMcp?: InstallTarget['remoteMcp']) {
      const archive = await inspectArchive(zip, 'bundled');
      if (remoteMcp) archive.preview.target.remoteMcp = remoteMcp;
      if (!target || canonicalJson(target) !== canonicalJson(archive.preview.target)) throw new Error('INSTALL_TARGET_CHANGED');
      if (remoteMcp && scope?.useRemoteAccount !== true) {
        const { accountId: _account, ...anonymous } = remoteMcp;
        archive.preview.target.remoteMcp = anonymous;
      }
      return publish(archive, consent, scope);
    },
    async install(zip: Uint8Array, origin: 'file' | 'market', consent: PluginPermissions) {
      if (origin !== 'file' && origin !== 'market') throw new Error(nodeMessages('invalidPluginSource'));
      return publish(await inspectArchive(zip, origin), consent);
    },
    fromSource(resolve: (src: InstallSource) => Promise<{ zip: Uint8Array; origin: 'file' | 'market'; remoteMcp?: InstallTarget['remoteMcp']; skillFiles?: InstallPreview['skillFiles'] }>): Pick<PluginApi, 'inspect' | 'install'> {
      async function inspect(src: InstallSource) {
        const { zip, origin, remoteMcp, skillFiles } = await resolve(src);
        if ((origin !== 'file' && origin !== 'market') || ('market' in src) !== (origin === 'market')) throw new Error(nodeMessages('invalidPluginSource'));
        const archive = await inspectArchive(zip, origin);
        if (skillFiles) {
          archive.preview.skillFiles = skillFiles;
          archive.preview.target.skillReviewDigest = createHash('sha256').update(canonicalJson(skillFiles)).digest('hex');
        }
        if (remoteMcp && 'mcpUrl' in src) archive.preview.target.remoteMcp = remoteMcp;
        if ('market' in src && archive.manifest.id !== src.market) throw new Error(nodeMessages('invalidMarketPluginId'));
        return archive;
      }
      return {
        async inspect(src) { return (await inspect(src)).preview; },
        async install(src, consent, target, scope) {
          const archive = await inspect(src);
          if (!target || canonicalJson(target) !== canonicalJson(archive.preview.target)) throw new Error('INSTALL_TARGET_CHANGED');
          return publish(archive, consent, scope);
        },
      };
    },
    async list() { return store.state().plugins; },
    setEnabled(id: string, on: boolean) { return update(id, entry => { entry.enabled = on; }); },
    revoke(id: string, perms: Partial<PluginPermissions>) {
      return update(id, entry => {
        const grant = entry.granted;
        grant.net = grant.net.filter(v => !perms.net?.includes(v));
        grant.accounts = grant.accounts.filter(v => !perms.accounts?.includes(v));
        grant.fs.read = grant.fs.read.filter(v => !perms.fs?.read.includes(v));
        grant.fs.write = grant.fs.write.filter(v => !perms.fs?.write.includes(v));
        if (perms.adult) grant.adult = false;
        if (perms.cost === grant.cost) grant.cost = 'subscription';
      });
    },
    remove(id: string) {
      return store.write(() => {
        const state = store.state(true);
        const entry = installed(state.plugins, id);
        store.prepare(entry);
        state.plugins = state.plugins.filter(plugin => plugin.id !== id);
        store.saveState(state);
        store.recover();
      });
    },
    async forRun(id: string) {
      const { entry, manifest, receipt } = await authorize(id);
      const source = entry.origin ?? (entry.trust === 'builtin' ? 'bundled' : entry.marketAccountKey === null || entry.trust === 'local-unsigned' ? 'file' : 'market');
      return { ...entry, installation: { source, author: manifest.author.name, price: manifest.price,
        ...(receipt?.paid && { paid: receipt.paid }),
        ...(receipt?.paidKrw !== undefined && { paidKrw: receipt.paidKrw }) } } satisfies InstalledPlugin;
    },
    async openStdio(id: string, serverId: string, onStart?: (pid: number) => () => void) {
      const { entry, manifest } = await authorize(id);
      if (canonicalJson(entry.granted) !== canonicalJson(manifest.permissions)) throw new Error(nodeMessages('localServerPermissionsRevoked'));
      const server = manifest.contains.mcp.find(s => s.id === serverId && s.transport === 'stdio');
      if (server?.transport !== 'stdio') throw new Error(nodeMessages('unknownStdioServer'));
      return createStdioTransport({ ...server, cwd: join(entry.dir, '.run'), onStart,
        env: { PATH: process.env.PATH ?? '', LANG: process.env.LANG ?? '' } });
    },
  };
}
