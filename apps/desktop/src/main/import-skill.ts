import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { buildOcplugin, parseSkillMd, scanDanger, type FetchLike, type SkillFileFinding } from '@opencharacter/core/studio';
import { createNodeMcpNetwork } from '@opencharacter/node/studio';

export async function responseBytes(response: Response, limit: number): Promise<Uint8Array> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(desktopMessages('couldNotImportFileHttp') + response.status + ')');
  }
  let size = 0;
  const bounded = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.length;
      if (size > limit) throw new Error(desktopMessages('fileExceedsTheSizeLimit'));
      controller.enqueue(chunk);
    },
  }));
  return new Response(bounded).bytes();
}

const maxFiles = 512;
const maxScriptSize = 64 * 1024;
const scriptPath = /(?:^|\/)scripts\/|\.(sh|bash|zsh|fish|ps1|cmd|bat|py|rb|pl|[cm]?js|ts)$/iu;

function reviewFiles() {
  const files: SkillFileFinding[] = [];
  let reads = 0;
  return {
    async add(path: string, executable: boolean, size: number, read?: () => Promise<Uint8Array>) {
      if (files.length >= maxFiles) throw new Error(desktopMessages('tooManyAccompanyingFilesToInspect'));
      const script = executable || scriptPath.test(path);
      const warnings: string[] = [];
      if (script && read) {
        if (size > maxScriptSize || ++reads > 32) warnings.push(desktopMessages('contentWasNotReadBecauseItExceedsTheInspection'));
        else warnings.push(...scanDanger(new TextDecoder().decode(await read())).map(finding => finding.message));
      }
      files.push({path, script, warnings});
    },
    sorted: () => files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  };
}

interface GitEntry { path: string; type: string; mode: string; sha: string; size?: number }

async function githubSkill(url: URL, fetch: FetchLike) {
  const [owner, repo, ...parts] = url.pathname.split('/').filter(Boolean);
  const raw = url.hostname === 'raw.githubusercontent.com';
  const kind = raw ? 'blob' : parts.shift();
  if (!owner || !repo || ![undefined, 'blob', 'tree'].includes(kind) || (kind && !parts.length) ||
      (kind === 'blob' && parts.at(-1) !== 'SKILL.md')) throw new Error(desktopMessages('enterAGithubRepositoryFolderOrSkillMdUrl'));
  const api = 'https://api.github.com/repos/' + owner + '/' + repo + '/git/';
  const signal = AbortSignal.timeout(30_000);
  const get = (path: string, accept: string) => fetch(api + path, { method: 'GET', headers: { Accept: accept, 'User-Agent': 'OpenCharacter' }, signal });
  const candidates = kind === 'blob' ? parts.slice(0, -1) : parts;
  if (candidates.length > 32) throw new Error(desktopMessages('githubFolderPathIsTooDeep'));
  let depth = candidates.length;
  let response: Response;
  for (;;) {
    const ref = kind ? candidates.slice(0, depth).map(decodeURIComponent).join('/') : 'HEAD';
    const path = candidates.slice(depth).map(decodeURIComponent).join('/');
    const revision = encodeURIComponent(ref + (path ? ':' + path : ''));
    response = await get('trees/' + revision, 'application/vnd.github+json');
    if (response.status !== 404 || depth <= 1) break;
    await response.body?.cancel();
    depth--;
  }
  const readTree = async (response: Response): Promise<{sha: string; tree: GitEntry[]; truncated: boolean}> =>
    JSON.parse(new TextDecoder().decode(await responseBytes(response, 8 * 1024 * 1024)));
  const {sha:treeId} = await readTree(response);
  if (!/^[a-f\d]{40}$/u.test(treeId)) throw new Error(desktopMessages('couldNotVerifyTheGithubFolderHash'));
  const listing = await readTree(await get('trees/' + treeId + '?recursive=1', 'application/vnd.github+json'));
  if (listing.truncated !== false || !Array.isArray(listing.tree)) throw new Error(desktopMessages('couldNotInspectTheFullRepositoryFileList'));
  const doc = listing.tree.find(entry => entry.path === 'SKILL.md' && /^100(644|755)$/u.test(entry.mode));
  if (!doc) throw new Error(desktopMessages('noSkillMdInThisFolder'));
  const blob = async (entry: GitEntry, limit: number) => {
    if (!/^[a-f\d]{40}$/u.test(entry.sha)) throw new Error(desktopMessages('couldNotVerifyTheFileHash'));
    return responseBytes(await get('blobs/' + entry.sha, 'application/vnd.github.raw+json'), limit);
  };
  const bytes = await blob(doc, 256 * 1024);
  const review = reviewFiles();
  for (const entry of listing.tree) {
    if (entry === doc || entry.type === 'tree') continue;
    await review.add(entry.path, entry.mode === '100755', entry.size ?? Infinity,
      /^100(644|755)$/u.test(entry.mode) ? () => blob(entry, maxScriptSize) : undefined);
  }
  const source = kind === 'blob' ? 'https://raw.githubusercontent.com/' + [owner, repo, ...parts].join('/') : url.href;
  return skillArchive(bytes, source, owner, review.sorted());
}

export async function importSkill(input: string, fetch: FetchLike = createNodeMcpNetwork().fetch) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(desktopMessages('enterAnHttpsUrlForAPublicSkillMd'));
  }
  if (url.origin === 'https://github.com' || url.origin === 'https://raw.githubusercontent.com') return githubSkill(url, fetch);
  if (!url.pathname.endsWith('/SKILL.md')) throw new Error(desktopMessages('enterAnHttpsUrlForAPublicSkillMd'));
  const bytes = await responseBytes(await fetch(url.href, {
    method: 'GET', headers: { Accept: 'text/plain, text/markdown' }, signal: AbortSignal.timeout(15_000),
  }), 256 * 1024);
  return skillArchive(bytes, url.href, url.hostname);
}

async function readLocalFile(file: string, limit: number, checkResolvedPath = false) {
  const fd = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await fd.stat();
    if (checkResolvedPath && await realpath(file) !== file) throw new Error(desktopMessages('filePathChangedDuringInspection'));
    if (!info.isFile() || info.size > limit) throw new Error(desktopMessages('skillFileExceedsTheSizeLimit'));
    const bytes = Buffer.alloc(info.size + 1);
    const { bytesRead } = await fd.read(bytes);
    if (bytesRead !== info.size) throw new Error(desktopMessages('skillFileHasChanged'));
    return bytes.subarray(0, bytesRead);
  } finally { await fd.close(); }
}

export async function importLocalSkill(path: string, kind: 'skill' | 'folder') {
  const file = kind === 'folder' ? join(path, 'SKILL.md') : path;
  if (basename(file) !== 'SKILL.md') throw new Error(desktopMessages('selectASkillMdFile'));
  if (kind === 'skill') return skillArchive(await readLocalFile(file, 256 * 1024), file, desktopMessages('thisDevice'));
  if (!(await lstat(path)).isDirectory()) throw new Error(desktopMessages('selectASkillFolder'));
  const root = await realpath(path);
  const bytes = await readLocalFile(join(root, 'SKILL.md'), 256 * 1024, true);
  const review = reviewFiles();
  let entries = 0;
  async function walk(relative: string) {
    const folder = join(root, relative);
    if (await realpath(folder) !== folder) throw new Error(desktopMessages('folderChangedDuringInspection'));
    for await (const entry of await opendir(folder)) {
      if (entry.name === '.git') continue;
      if (++entries > maxFiles) throw new Error(desktopMessages('tooManyAccompanyingFilesToInspect'));
      // 검토 목록·꾸러미의 이름은 OS 와 무관하게 '/' 로 잇는다(Windows 의 join 은 역슬래시를 쓴다). 파일을 열 때만 join 한다.
      const name = relative ? relative + '/' + entry.name : entry.name;
      if (name === 'SKILL.md') continue;
      if (entry.isDirectory()) { await walk(name); continue; }
      const entryPath = join(root, name);
      const info = await lstat(entryPath);
      await review.add(name, info.isFile() && Boolean(info.mode & 0o111), info.size,
        info.isFile() ? () => readLocalFile(entryPath, maxScriptSize, true) : undefined);
    }
  }
  await walk('');
  return skillArchive(bytes, file, desktopMessages('thisDevice'), review.sorted());
}

async function skillArchive(bytes: Uint8Array, source: string, author: string, skillFiles?: SkillFileFinding[]) {
  const result = parseSkillMd(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!result.ok) throw new Error(result.issues.map(issue => issue.message).join(', '));
  const id = 'skill-' + createHash('sha256').update(source).digest('hex').slice(0, 16);
  const name = result.skill.name.trim();
  const command = /^[\p{L}\p{N}_-]{1,48}$/u.test(name) ? '/' + name.normalize('NFC') : '/' + id;
  const archive = await buildOcplugin({
    manifest: { manifestVersion: 1, id, version: '1.0.0', name, command,
      contains: { skills: ['SKILL.md'], mcp: [] }, chat: false, runs_on: ['desktop'],
      permissions: { fs: { read: [], write: [] }, net: [], accounts: [], cost: 'subscription', adult: false },
      tools: [], price: { mode: 'free' }, license: 'personal', author: { id: author, name: author } },
    files: [{ path: 'SKILL.md', bytes }],
  });
  return { zip: archive.zip, origin: 'file' as const, skillFiles };
}
