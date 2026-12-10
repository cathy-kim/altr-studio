import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { createHash, randomUUID } from 'node:crypto';
import { constants, closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { PluginIdSchema, type EntitlementToken, type InstalledPlugin, type TrustedKey } from '@opencharacter/core/studio';
import { createRefreshLock } from '../file-lock.ts';

export interface StoredPlugin extends InstalledPlugin {
  origin?: import('@opencharacter/core/studio').PluginOrigin;
  manifestDigest: string;
  signer?: TrustedKey;
  /** Local market session that installed/claimed this receipt; null marks a known file import. */
  marketAccountKey?: string | null;
}
interface State {
  version: number;
  plugins: StoredPlugin[];
  builtinDownloads?: string[];
  pendingInstallReports?: Record<string, string[]>;
  marketAccounts?: Record<string, string>;
  builtinReviews?: Record<string, { rating: number; body: string }>;
}
interface Publication { id: string; version: string }

export function privateDir(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (!lstatSync(path).isDirectory()) throw new Error(nodeMessages('expectedDirectory', { path }));
  return path;
}

function readJson<T>(path: string, fallback: T): T {
  let fd: number;
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
    throw error;
  }
  try { return JSON.parse(readFileSync(fd, 'utf8')); }
  finally { closeSync(fd); }
}

function save(path: string, value: unknown) {
  const temp = join(dirname(path), '.' + randomUUID() + '.tmp');
  try {
    writeFileSync(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    renameSync(temp, path);
  } finally { rmSync(temp, { force: true }); }
}

export class PluginStore {
  readonly home: string;
  readonly root: string;
  constructor(home: string) {
    this.home = realpathSync(privateDir(home));
    this.root = privateDir(join(this.home, 'plugins'));
  }

  directory({ id, version }: Publication) {
    if (!PluginIdSchema.safeParse(id).success || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) throw new Error(nodeMessages('invalidInstalledPluginIdVersion'));
    return join(this.root, id + '@' + version);
  }

  state(writable = false): State {
    const state = readJson<State>(join(this.root, 'state.json'), { version: 1, plugins: [] });
    if (!Number.isSafeInteger(state.version) || state.version < 1 || (writable && state.version !== 1)) throw new Error(nodeMessages('unsupportedPluginStateVersion'));
    for (const plugin of state.plugins) {
      const expected = this.directory(plugin);
      if (plugin.dir === expected) continue;
      // state.json keeps absolute paths. When the whole home is moved or copied
      // (OPENCHARACTER_HOME change, QA scratch copy, new account path) the stored
      // dir still names the old home. Accept that only when it ends in the same
      // plugins/<id>@<version> pair, and use the path under the current home.
      if (typeof plugin.dir === 'string' && basename(plugin.dir) === basename(expected)
        && basename(dirname(plugin.dir)) === 'plugins') {
        plugin.dir = expected;
        continue;
      }
      throw new Error(nodeMessages('invalidInstalledPluginDirectory'));
    }
    return state;
  }

  saveState(state: State) { save(join(this.root, 'state.json'), state); }
  queueInstallReport(state: State, accountKey: string, id: string) {
    const reports = state.pendingInstallReports ??= {};
    const pending = reports[accountKey] ??= [];
    if (!pending.includes(id)) pending.push(id);
  }
  keys(): TrustedKey[] { return readJson(join(this.home, 'trusted-keys.json'), []); }
  // Only the host's explicit key import/bootstrap path calls this method.
  importTrustedKeys(keys: TrustedKey[]) { return this.write(() => save(join(this.home, 'trusted-keys.json'), keys)); }
  private tokenPath(namespace?: string) {
    return join(this.root, namespace ? 'entitlements-' + createHash('sha256').update(namespace).digest('hex') + '.json' : 'entitlements.json');
  }
  tokens(namespace?: string): EntitlementToken[] { return readJson(this.tokenPath(namespace), []); }
  saveTokens(tokens: EntitlementToken[], namespace?: string) { save(this.tokenPath(namespace), tokens); }

  // Record the affected directory before publishing/removing. The state rename
  // commits visibility; after an interruption the next writer finishes cleanup.
  private get journal() { return join(this.root, '.publication.json'); }
  prepare(entry: Publication, previous?: Publication) {
    save(this.journal, { id: entry.id, version: entry.version,
      ...(previous && { previous: { id: previous.id, version: previous.version } }) });
  }
  recover() {
    const entry = readJson<(Publication & { previous?: Publication }) | null>(this.journal, null);
    if (!entry) return;
    const plugins = this.state(true).plugins;
    for (const item of [entry, entry.previous]) {
      if (item && !plugins.some(p => p.id === item.id && p.version === item.version)) {
        rmSync(this.directory(item), { recursive: true, force: true });
      }
    }
    rmSync(this.journal);
  }

  async write<T>(action: () => T | Promise<T>): Promise<T> {
    if (!lstatSync(this.root).isDirectory()) throw new Error(nodeMessages('invalidPluginStoreDirectory'));
    const path = join(privateDir(join(this.home, 'locks')), 'plugins.lock');
    closeSync(openSync(path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600));
    return createRefreshLock(this.home).withLock('plugins', async () => {
      this.recover();
      return action();
    });
  }
}
