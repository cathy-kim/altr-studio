import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync,
  hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { closeSync, constants, fchmodSync, openSync } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { canonicalJson, parseSkillMd, PATH_SEGMENT_ID, type DesktopStatus, type DeviceReport, type FirstUseChoice,
  type FirstUseRequest, type InstalledPlugin, type PluginManagement, type PluginUsage, type RunAllowance } from '@opencharacter/core/studio';
import type { PluginStore } from '@opencharacter/node/studio';
import { readRunHistory } from './run-history.ts';

const period = /^\d{4}-(0[1-9]|1[0-2])$/;
const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
async function listenPorts(pid: number) {
  try {
    const { stdout } = await promisify(execFile)('lsof', ['-nP', '-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN', '-Fn'],
      { timeout: 1200, maxBuffer: 64 * 1024 });
    return [...new Set([...stdout.matchAll(/^n[^\n]*:(\d+)$/gm)].map(m => Number(m[1])))];
  } catch { return []; }
}
function validReport(report: DeviceReport) {
  return report && /^[a-f0-9]{64}$/.test(report.id) && typeof report.label === 'string' && report.label.length <= 128 &&
    ['desktop', 'web', 'mobile'].includes(report.platform) && period.test(report.month) && count(report.at) &&
    count(report.runs) && count(report.milliwon) && Array.isArray(report.plugins) && report.plugins.length <= 2048 &&
    (report.usage === undefined || report.usage && count(report.usage.texts) && count(report.usage.images) &&
      count(report.usage.songs) && Number.isFinite(report.usage.credits) && report.usage.credits >= 0 && report.usage.credits <= Number.MAX_SAFE_INTEGER) &&
    report.plugins.every(p => p && typeof p.id === 'string' && PATH_SEGMENT_ID.test(p.id) &&
      typeof p.version === 'string' && p.version.length <= 100 && typeof p.enabled === 'boolean' && count(p.runs) && count(p.milliwon) &&
      (p.credits === undefined || Number.isFinite(p.credits) && p.credits >= 0 && p.credits <= Number.MAX_SAFE_INTEGER));
}
async function readSkill(path: string) {
  const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await fd.stat();
    if (!info.isFile() || info.size > 256 * 1024) return;
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await fd.read(bytes);
    if (bytesRead !== info.size) return;
    const skill = parseSkillMd(bytes.toString('utf8', 0, bytesRead));
    if (skill.ok) return { name: skill.skill.name, digest: createHash('sha256').update(bytes.subarray(0, bytesRead)).digest('hex') };
  } finally { await fd.close(); }
}
export function createManagement(store: PluginStore, pickFolder: () => Promise<string | null>,
  imageUsage?: {scope: string; read(id: string, month: string): Promise<number | undefined>}) {
  const dbPath = join(store.root, 'management.db');
  const fd = openSync(dbPath, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
  try { fchmodSync(fd, 0o600); } finally { closeSync(fd); }
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS peers (id TEXT, month TEXT, at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(id,month));' +
    'CREATE TABLE IF NOT EXISTS grants (plugin TEXT PRIMARY KEY, fingerprint TEXT NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS folders (path TEXT PRIMARY KEY);');
  const settings = db.prepare('SELECT value FROM settings WHERE key=?');
  let key = settings.get('pairing-key')?.value;
  if (typeof key !== 'string') {
    const { privateKey } = generateKeyPairSync('x25519');
    db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run('pairing-key', privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
    key = settings.get('pairing-key')!.value;
  }
  const privateKey = createPrivateKey(String(key));
  const pub = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('base64');
  const fingerprint = (s: string) => createHash('sha256').update(s).digest('hex');
  const id = fingerprint(pub);
  function cardKey(address: string, sender: string, recipient: string) {
    if (typeof address !== 'string' || address.length !== 60 || address === pub) throw new Error(desktopMessages('enterTheOtherDeviceSPairingUrl'));
    const publicKey = createPublicKey({ key: Buffer.from(address, 'base64'), format: 'der', type: 'spki' });
    if (publicKey.asymmetricKeyType !== 'x25519' || publicKey.export({ type: 'spki', format: 'der' }).toString('base64') !== address) {
      throw new Error(desktopMessages('checkThePairingUrl'));
    }
    return Buffer.from(hkdfSync('sha256', diffieHellman({ publicKey, privateKey }), 'OpenCharacter inventory v1',
      canonicalJson([sender, recipient]), 32));
  }
  const logs: DesktopStatus['logs'] = [];
  const processes = new Map<string, DesktopStatus['processes'][number]>();
  const folders = new Map<string, DesktopStatus['folders'][number]>();
  const watchers = new Map<string, () => void>();
  const listeners = new Set<() => void>();
  let pending: { request: FirstUseRequest; respond: (choice: FirstUseChoice) => void } | undefined;
  function log(pluginId: string, text: string) {
    logs.unshift({ pluginId, text, at: Date.now() });
    if (logs.length > 200) logs.pop();
  }
  async function device(month: string): Promise<DeviceReport> {
    if (!period.test(month)) throw new Error(desktopMessages('checkTheYearAndMonth'));
    const stats = (await readRunHistory(store.home)).filter(r => {
      const at = new Date(r.at);
      return at.getFullYear() + '-' + String(at.getMonth() + 1).padStart(2, '0') === month;
    });
    const plugins = store.state().plugins.map(p => {
      const used = stats.filter(r => r.pluginId === p.id);
      const credits = used.reduce((sum, row) => sum + (row.usage?.credits ?? 0), 0);
      return { ...(credits > 0 && { credits }), id: p.id, version: p.version, enabled: p.enabled, runs: used.length,
        milliwon: used.reduce((sum, r) => sum + r.milliwon, 0) };
    });
    const usage: PluginUsage = { texts: 0, images: 0, credits: 0, songs: 0 };
    if (imageUsage) {
      const cacheKey = ['image-usage',imageUsage.scope,month].join('/');
      const credits = await imageUsage.read(id,month);
      if (credits !== undefined) db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(cacheKey,String(credits));
      usage.credits = credits ?? Number(settings.get(cacheKey)?.value ?? 0);
    }
    for (const row of stats) if (row.usage) {
      usage.texts += row.usage.texts; usage.images += row.usage.images;
      usage.songs += row.usage.songs; usage.credits += row.usage.credits;
    }
    return { id, label: hostname(), platform: 'desktop', month, at: Date.now(), plugins, usage,
      runs: stats.length, milliwon: stats.reduce((sum, r) => sum + r.milliwon, 0) };
  }
  async function startWatch(path: string) {
    if (watchers.has(path)) return;
    const entry = { path, skills: [] as string[], updatedAt: Date.now(), issue: undefined as string | undefined };
    folders.set(path, entry);
    let previous = '', scanning = false, closed = false;
    let indexedFiles = new Map<string, { stamp: string; skill: Awaited<ReturnType<typeof readSkill>> }>();
    async function scan() {
      if (closed || scanning) return;
      scanning = true;
      try {
        if (await realpath(path) !== path) throw new Error(desktopMessages('folderPathChanged'));
        const children = await readdir(path, { withFileTypes: true });
        if (children.length > 1000) throw new Error(desktopMessages('tooManyItemsInTheWatchedFolder'));
        const files = children.filter(c => c.isDirectory() || c.isFile() && c.name === 'SKILL.md');
        const indexed: { name: string; digest: string }[] = [];
        const nextIndex: typeof indexedFiles = new Map();
        for (const file of files) {
          if (closed) return;
          const candidate = join(path, file.name, ...(file.isDirectory() ? ['SKILL.md'] : []));
          try {
            if (await realpath(candidate) !== candidate) continue;
            const info = await lstat(candidate, { bigint: true });
            if (!info.isFile()) continue;
            const stamp = [info.ino, info.ctimeNs, info.mtimeNs, info.size].join('/');
            const cached = indexedFiles.get(candidate);
            const skill = cached?.stamp === stamp ? cached.skill : await readSkill(candidate);
            nextIndex.set(candidate, { stamp, skill });
            if (skill) indexed.push(skill);
          } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
        }
        if (closed) return;
        indexedFiles = nextIndex;
        const fingerprint = indexed.map(s => s.digest).sort().join(',');
        if (previous !== fingerprint) entry.updatedAt = Date.now();
        previous = fingerprint;
        entry.skills = indexed.map(s => s.name).sort(); entry.issue = undefined;
      } catch { if (!closed) entry.issue = desktopMessages('checkTheFolderAgain'); }
      finally { scanning = false; }
    }
    const timer = setInterval(() => void scan(), 1500);
    timer.unref(); watchers.set(path, () => { closed = true; clearInterval(timer); });
    await scan();
  }
  const ready = Promise.all(db.prepare('SELECT path FROM folders').all().map(r => startWatch(String(r.path))));
  const api: PluginManagement = {
    async devices(month) {
      const local = await device(month);
      const rows = db.prepare('SELECT data FROM peers p WHERE month=? OR (month=(SELECT max(month) FROM peers WHERE id=p.id) AND NOT EXISTS(SELECT 1 FROM peers WHERE id=p.id AND month=?)) ORDER BY id').all(month, month);
      return [local, ...rows.map(row => JSON.parse(String(row.data)) as DeviceReport)];
    },
    async pairingAddress() { return pub; },
    async deviceCard(month, recipient) {
      const report = await device(month);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', cardKey(recipient, pub, recipient), iv);
      const bytes = Buffer.concat([cipher.update(JSON.stringify(report), 'utf8'), cipher.final()]);
      return JSON.stringify({ pub, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: bytes.toString('base64') });
    },
    async pair(card, sender) {
      if (typeof card !== 'string' || card.length > 300_000) throw new Error(desktopMessages('checkTheConnectionCardSize'));
      const other = JSON.parse(card);
      if (other.pub !== sender) throw new Error(desktopMessages('pairingUrlDoesNotMatchTheSendingDeviceS'));
      let report: DeviceReport;
      try {
        const iv = Buffer.from(other.iv, 'base64'), tag = Buffer.from(other.tag, 'base64');
        if (iv.length !== 12 || tag.length !== 16 || typeof other.data !== 'string') throw new Error();
        const cipher = createDecipheriv('aes-256-gcm', cardKey(other.pub, other.pub, pub), iv);
        cipher.setAuthTag(tag);
        report = JSON.parse(Buffer.concat([cipher.update(Buffer.from(other.data, 'base64')), cipher.final()]).toString('utf8'));
      } catch { throw new Error(desktopMessages('checkThatThisConnectionCardIsForThisDevice')); }
      if (!validReport(report) || report.id !== fingerprint(other.pub)) throw new Error(desktopMessages('checkTheDeviceList'));
      db.prepare('INSERT INTO peers VALUES(?,?,?,?) ON CONFLICT(id,month) DO UPDATE SET at=excluded.at,data=excluded.data WHERE excluded.at>=peers.at')
        .run(report.id, report.month, report.at, JSON.stringify(report));
    },
    async forget(peer) { db.prepare('DELETE FROM peers WHERE id=?').run(peer); },
    async desktop() {
      await ready;
      const rows = await Promise.all([...processes.values()].map(async p => ({ ...p, ports: p.pid ? await listenPorts(p.pid) : [] })));
      return structuredClone({ processes: rows, logs, folders: [...folders.values()] });
    },
    async watchFolder() {
      const chosen = await pickFolder();
      if (!chosen) return;
      const path = await realpath(chosen);
      db.prepare('INSERT OR IGNORE INTO folders VALUES(?)').run(path);
      await startWatch(path);
    },
    async unwatch(path) {
      db.prepare('DELETE FROM folders WHERE path=?').run(path);
      watchers.get(path)?.(); watchers.delete(path); folders.delete(path);
    },
    async pendingConsent() { return pending?.request ?? null; },
    onConsent(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    async answerConsent(requestId, choice) {
      if (!pending || pending.request.id !== requestId || !['deny', 'once', 'always'].includes(choice)) throw new Error(desktopMessages('selectAValidFirstRunRequest'));
      pending.respond(choice);
    },
  };
  return { api, log, id,
    async beforeRun(plugin: InstalledPlugin, signal: AbortSignal, run: RunAllowance, publicationCheck = false) {
      signal.throwIfAborted();
      const installation = fingerprint(canonicalJson([plugin.id, plugin.version, plugin.installedAt, plugin.granted,
        plugin.scope ?? null, plugin.installation ?? null]));
      const digest = fingerprint(canonicalJson([installation, run]));
      const remembered = db.prepare('SELECT fingerprint FROM grants WHERE plugin=?');
      const publicationKey = plugin.id + '/publication';
      if (publicationCheck && remembered.get(publicationKey)?.fingerprint === installation ||
        remembered.get(plugin.id)?.fingerprint === digest) return;
      if (pending) throw new Error(desktopMessages('firstRunApprovalIsInProgress'));
      const request = { id: randomUUID(), pluginId: plugin.id, version: plugin.version, granted: plugin.granted, installation: plugin.installation, run };
      await new Promise<void>((resolve, reject) => {
        const abort = () => respond('deny');
        const timer = setTimeout(abort, 5 * 60_000);
        function respond(choice: FirstUseChoice) {
          clearTimeout(timer); signal.removeEventListener('abort', abort); pending = undefined;
          for (const fn of listeners) fn();
          if (choice === 'deny') { reject(new Error(desktopMessages('firstRunWasDenied'))); return; }
          try {
            if (choice === 'always') {
              const save = db.prepare('INSERT OR REPLACE INTO grants VALUES(?,?)');
              if (!publicationCheck) save.run(plugin.id, digest);
              if (plugin.scope?.publicationCheck) save.run(publicationKey, installation);
            }
            resolve();
          } catch (e) { reject(e); }
        }
        pending = { request, respond };
        signal.addEventListener('abort', abort, { once: true });
        for (const fn of listeners) fn();
      });
    },
    running(pluginId: string, key: string, pid?: number) {
      processes.set(key, { pluginId, pid, ...(!pid && { runId: key }), ports: [] }); log(pluginId, desktopMessages('runStarted'));
      return { close: () => { processes.delete(key); log(pluginId, desktopMessages('runFinished')); } };
    },
    close() { pending?.respond('deny'); for (const close of watchers.values()) close(); listeners.clear(); db.close(); },
  };
}
