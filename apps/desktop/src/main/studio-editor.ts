import { desktopMessages, type DesktopMessageKey } from './locale/messages/desktopMessages.ts';
import type { Locale } from '@opencharacter/core/locale';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { imageInfo } from '@opencharacter/core/studio';
import { buildOcpack, canonicalJson, CharacterSchema, DocumentRewriteError, type DocumentRewriteReason, loadPack, LoreEntrySchema, MAX_ABOUT_BYTES, MAX_DETAIL_HTML_BYTES, PackGenresSchema, PackManifestSchema, readLorebook, readOcpack, readPackAbout, readPackDetailHtml, rewriteCharactersDocument, rewriteLoreDocument, rewriteStoryDocument, StorySchema, type ChatProviderId, type DraftInput, type DraftMessage, type LoreEntry, type StudioChatChange, type StudioChatDepth, type StudioEditor } from '@opencharacter/core/studio';
import { createRefreshLock, nodePackFs, readPackFolder, scaffoldPack } from '@opencharacter/node/studio';
import { createDraftModel, type DraftModelHost, type PackRevision } from './draft-model.ts';
import { dropLocalSignature, verifyLocalPackSignature } from './pack-signature.ts';

/** 저장 거절 이유(core 의 사유 코드)마다 사용자에게 보일 문구. core 는 코드만 주고, 문구는 앱 언어로 여기서 고른다. */
const REJECTED: Record<DocumentRewriteReason, DesktopMessageKey> = {
  changed: 'anotherEditWasSavedReopenTheWork',
  unreadable: 'saveRejectedFileUnreadable',
  unpatchable: 'saveRejectedFileUnpatchable',
};

/** 저장 거절 문구. file 은 사용자에게 보일 파일 이름이다. */
export function saveRejectedMessage(reason: DocumentRewriteReason, file: string, locale?: Locale): string {
  return desktopMessages(REJECTED[reason], { file }, locale);
}

/**
 * 원문 YAML 을 고쳐 쓴 글. 원문이 읽은 뒤 바뀌었으면 다시 열라고, 깨졌으면 파일을 고친 뒤 다시 열라고, 원문 모양(별칭)
 * 때문에 고쳐 쓸 수 없으면 파일을 먼저 정리하라고 알린다. 어느 쪽이든 파일을 통째로 새로 쓰지 않는다.
 */
function rewritten(file: string, text: (source: string) => string, source: string): string {
  try {
    return text(source);
  } catch (cause) {
    if (!(cause instanceof DocumentRewriteError)) throw cause;
    throw new Error(saveRejectedMessage(cause.reason, basename(file)), { cause });
  }
}

const byId = (entries: readonly LoreEntry[]) => [...entries].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * 로어 저장. 있던 항목은 원래 lorebook 파일에, 새 항목은 lorebook/world.yaml 에 쓴다. 지운 항목만 있던 파일은 빈 배열로 남긴다.
 * 비교는 id 로 정렬한 값으로 해서 파일 나열 순서가 바뀌어도 거짓 충돌이 나지 않는다. 임시 파일을 모두 쓴 뒤에 바꿔 넣는다.
 * 파일은 원문 YAML 을 고쳐 써서 주석·서식을 살린다. 바꿔 넣다 실패하면 이미 바꾼 파일을 원문으로 되돌린다.
 */
async function saveLore(dir: string, id: string, previous: LoreEntry[], value: LoreEntry[]): Promise<void> {
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok || loaded.pack.manifest.id !== id) throw new Error('작품을 다시 여세요.');
  const next = LoreEntrySchema.array().parse(value);
  if (new Set(next.map(entry => entry.id)).size !== next.length) throw new Error('배경 지식 항목의 id 가 겹칩니다.');
  if (canonicalJson(byId(loaded.pack.lore)) !== canonicalJson(byId(previous))) throw new Error(desktopMessages('anotherEditWasSavedReopenTheWork'));
  const files = await readLorebook(nodePackFs(), dir);
  const home = new Map<string, string>();
  for (const { file, entries } of files) for (const entry of entries) {
    if (home.has(entry.id)) throw new Error(`배경 지식 id "${entry.id}" 가 두 파일에 있습니다. 파일에서 먼저 정리하세요.`);
    home.set(entry.id, file);
  }
  const NEW_FILE = 'lorebook/world.yaml';
  const out = new Map<string, LoreEntry[]>(files.map(({ file }) => [file, []]));
  for (const entry of next) {
    const file = home.get(entry.id) ?? NEW_FILE;
    out.set(file, [...(out.get(file) ?? []), entry]);
  }
  await mkdir(join(dir, 'lorebook'), { recursive: true });
  if (await realpath(join(dir, 'lorebook')) !== join(dir, 'lorebook')) throw new Error('링크된 로어 폴더입니다.');
  const changed = [...out].filter(([file, entries]) => canonicalJson(entries) !== canonicalJson(files.find(f => f.file === file)?.entries ?? []));
  if (!changed.length) return;
  for (const [file] of changed) {
    const target = join(dir, file);
    const real = await realpath(target).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return target; throw e; });
    if (real !== target) throw new Error('링크된 파일을 수정할 수 없습니다.');
  }
  // 서명을 먼저 지운다(characters·story 와 같은 순서).
  await dropLocalSignature(dir);
  const temps: [string, string][] = [];
  const originals = new Map<string, string | null>();
  const replaced: string[] = [];
  try {
    for (const [file, entries] of changed) {
      const target = join(dir, file), temp = target + '.' + randomUUID();
      const source = await readFile(target, 'utf8').catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e; });
      originals.set(target, source);
      // 원문을 고칠 수 없으면 주석을 버리고 새로 쓰지 않는다 — 작가가 파일을 먼저 정리하게 한다.
      const text = rewriteLoreDocument(source ?? '', entries);
      if (text === undefined) throw new Error(desktopMessages('loreFileCannotBeRewritten', { file }));
      await writeFile(temp, text, { flag: 'wx', mode: 0o600 });
      temps.push([temp, target]);
    }
    try {
      for (const [temp, target] of temps) { await rename(temp, target); replaced.push(target); }
    } catch (cause) {
      // 여러 파일 중 일부만 바뀌어 로어가 섞이지 않게, 이미 바꾼 파일을 원문으로 되돌린다(새로 만든 파일은 지운다).
      const failed: unknown[] = [];
      for (const target of replaced.reverse()) {
        const source = originals.get(target);
        await (source === null || source === undefined ? rm(target, { force: true }) : writeFile(target, source)).catch(e => { failed.push(e); });
      }
      if (failed.length) throw new AggregateError([cause, ...failed], '배경 지식 파일을 되돌리지 못해 일부만 바뀌었을 수 있습니다. lorebook 폴더를 확인하세요.');
      throw cause;
    }
  } finally {
    for (const [temp] of temps) await rm(temp, { force: true });
  }
}

/** 팩 안 글 문서 하나: 소개 문서(about.md)와 상세 HTML(detail.html). */
const DOCS = {
  about: { read: readPackAbout, max: MAX_ABOUT_BYTES, tooLarge: 'aboutDocumentTooLarge', file: 'about.md' },
  detailHtml: { read: readPackDetailHtml, max: MAX_DETAIL_HTML_BYTES, tooLarge: 'detailHtmlTooLarge', file: 'detail.html' },
} as const;

/**
 * 소개 문서·상세 HTML 저장. manifest 칸(about·detailHtml)이 가리키는 파일(없으면 about.md·detail.html)에 쓰고, 처음 쓰면 pack.json 에 그 칸을 넣는다.
 * 빈 글이면 pack.json 에서 칸을 먼저 빼고 파일을 지운다. 어느 쪽이든 로더가 없는 파일을 가리키는 순간이 없다.
 */
async function saveDoc(kind: keyof typeof DOCS, dir: string, id: string, previous: string, value: string): Promise<void> {
  const doc = DOCS[kind];
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok || loaded.pack.manifest.id !== id) throw new Error(desktopMessages('reopenTheWork'));
  const { signature: _old, ...manifest } = loaded.pack.manifest;
  // 공백만 있는 글은 빈 문서와 같다(비우면 파일을 지우므로 화면의 previous 가 공백일 수 있다).
  const blank = (text: string) => text.trim() ? text : '';
  if (blank(await doc.read(nodePackFs(), dir, manifest) ?? '') !== blank(previous)) throw new Error(desktopMessages('anotherEditWasSavedReopenTheWork'));
  if (typeof value !== 'string' || new TextEncoder().encode(value).byteLength > doc.max) throw new Error(desktopMessages(doc.tooLarge));
  const name = manifest[kind] ?? doc.file;
  const file = join(dir, name), packFile = join(dir, 'pack.json');
  const real = async (path: string) => realpath(path).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return path; throw e; });
  if (await real(dirname(file)) !== dirname(file) || await real(file) !== file || await realpath(packFile) !== packFile) throw new Error(desktopMessages('linkedFilesCannotBeEdited'));
  const replace = async (target: string, text: string) => {
    const temp = target + '.' + randomUUID();
    try {
      await writeFile(temp, text, { flag: 'wx', mode: 0o600 });
      await rename(temp, target);
    } finally { await rm(temp, { force: true }); }
  };
  // 지울 문서가 없으면 아무것도 바꾸지 않는다(서명도 그대로).
  if (!value.trim() && manifest[kind] === undefined) return;
  // 서명을 먼저 지운다(소개 문서·상세 HTML 은 files 해시·서명 대상이다).
  await dropLocalSignature(dir);
  if (!value.trim()) {
    const { [kind]: _doc, ...rest } = manifest;
    await replace(packFile, JSON.stringify(rest, null, 2));
    await rm(file, { force: true });
    return;
  }
  await mkdir(dirname(file), { recursive: true });
  await replace(file, value);
  if (manifest[kind] === undefined) await replace(packFile, JSON.stringify({ ...manifest, [kind]: name }, null, 2));
}

/** 팩 전체 고치기(Studio 채팅·노드 AI 요청). 바꾼 값만 돌려주고 팩에는 쓰지 않는다. */
export interface StudioPackReviser {
  revisePack?(id: string, provider: ChatProviderId, messages: DraftMessage[], focus?: string[], signal?: AbortSignal, depth?: StudioChatDepth): Promise<PackRevision>;
}

const OLD_FILL = /^\.old-(.+)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const present = (path: string) => realpath(path).then(() => true, () => false);

/**
 * fill 은 작품 폴더를 .old-<id>-<uuid> 로 비키고 새 초안을 그 자리에 넣은 뒤 그림(assets)을 옮긴다. 그 사이 앱이 꺼지면
 * 작품 폴더가 없거나 그림이 .old 쪽에 남는다(점 폴더라 목록에서 빠진다). 작품 폴더가 없으면 .old 를 되돌리고,
 * 있으면 남은 그림만 옮긴 뒤 .old 를 지운다.
 */
export async function recoverFills(packs: string): Promise<void> {
  for (const name of await readdir(packs)) {
    const id = OLD_FILL.exec(name)?.[1];
    if (!id) continue;
    const old = join(packs, name);
    const dir = join(packs, id);
    if (!await present(dir)) { await rename(old, dir); continue; }
    if (await present(join(old, 'assets')) && !await present(join(dir, 'assets'))) await rename(join(old, 'assets'), join(dir, 'assets'));
    await rm(old, { recursive: true, force: true });
  }
}

export function studioEditor(home: string, host?:DraftModelHost): StudioEditor & StudioPackReviser {
  const model=host && createDraftModel(home,host);
  const lock = createRefreshLock(home);
  const fs = nodePackFs();
  async function directory(id: string) {
    PackManifestSchema.shape.id.parse(id);
    const dir = join(await realpath(home), 'packs', id);
    if (await realpath(dir) !== dir) throw new Error(desktopMessages('linkedPacksCannotBeEdited'));
    return dir;
  }
  /** 팩 폴더(packs). 없으면 만들고, 링크된 폴더면 거절한다. */
  let recovered: Promise<void> | undefined;
  async function packsDir() {
    const packs = join(await realpath(home), 'packs');
    await mkdir(packs, { recursive: true });
    if (await realpath(packs) !== packs) throw new Error(desktopMessages('checkThePackFolder'));
    // 이 편집기가 처음 쓰기 전에 한 번: 지난번 fill 이 바꿔 끼우다 끊긴 작품을 되살린다(쓰기보다 먼저 끝난다).
    recovered ??= recoverFills(packs).catch(() => undefined);
    await recovered;
    return packs;
  }
  /**
   * 초안 한 벌을 packs 안 임시 폴더(.draft-*)에 만든다: 틀(scaffold)에 모델이 쓴 인물·첫 대사·로어·선택지를 채운다.
   * provider 가 없으면 모델을 부르지 않고 틀만 채운다(빠르다). 만든 폴더 경로를 돌려주고, 옮기거나 지우는 일은 부른 쪽이 한다.
   */
  async function stageDraft(packs: string, id: string, input: DraftInput): Promise<string> {
    if (!['story', 'character'].includes(input.kind) || !input.persona.trim() || !input.role.trim()) throw new Error(desktopMessages('enterTheTypeCharacterAndRole'));
    const rating=PackManifestSchema.shape.rating.parse(input.rating ?? 'all');
    if (input.provider && !model) throw new Error(desktopMessages('connectADraftWritingModel'));
    const content=input.provider && model ? await model.draft(input,input.provider) : undefined;
    const stage = await mkdtemp(join(packs, '.draft-'));
    try {
      await scaffoldPack(stage, { id, name: input.name, kind: input.kind });
      const loaded = await loadPack(fs, stage);
      if (!loaded.ok) throw new Error(desktopMessages('couldNotOpenPackDraft'));
      const { manifest, characters, story } = loaded.pack;
      await writeFile(join(stage, 'pack.json'), JSON.stringify({ ...manifest, rating, ...(input.provider && {recommendedProviders:[input.provider]}), ...(input.kind === 'story' && input.format === 'vn' && { format: 'vn' }), tags: [input.genre], tagline: input.persona }));
      const first={...characters[0],...(content && {name:content.name,greeting:content.greeting,speech:content.speech,examples:content.examples}),
        persona: input.persona, ...(input.speech?.trim() && {speech:input.speech.trim()}), scenario: desktopMessages('partnerRole') + input.role };
      // 틀이 쓴 YAML 원문을 고쳐 써서 블록 모양·주석을 남긴다(Studio 저장과 같은 방식).
      const scaffolded = (file: string) => readFile(join(stage, file), 'utf8').catch(() => '');
      await writeFile(join(stage, 'character.yaml'), rewriteCharactersDocument(await scaffolded('character.yaml'), characters, [CharacterSchema.parse(first)]));
      // 초안이 준 선택지 대사는 첫 회차에서 넘어가는 다음 회차의 choice 로 들어간다.
      if (story && content?.choice && story.episodes[1]) {
        const next = StorySchema.parse({ ...story, episodes: story.episodes.map((e, i) => i === 1 ? { ...e, choice: content.choice } : e) });
        await writeFile(join(stage, 'story/episodes.yaml'), rewriteStoryDocument(await scaffolded('story/episodes.yaml'), story, next));
      }
      const lore=input.lore.trim() || content?.lore;
      const loreText = rewriteLoreDocument('', lore ? [{ id: 'world', keys: [input.name], content:lore }] : []);
      await writeFile(join(stage, 'lorebook/world.yaml'), loreText ?? '[]\n');
      return stage;
    } catch (cause) {
      await rm(stage, { recursive: true, force: true });
      throw cause;
    }
  }
  return {
    async create(input) {
      const packs = await packsDir();
      const id = 'pack-' + randomUUID();
      const stage = await stageDraft(packs, id, input);
      try {
        await rename(stage, join(packs, id));
        return id;
      } finally { await rm(stage, { recursive: true, force: true }); }
    },
    async fill(id, input) {
      const dir = await directory(id);
      const stage = await stageDraft(await packsDir(), id, input);
      const old = join(dirname(dir), '.old-' + id + '-' + randomUUID());
      let done = false;
      try {
        await rename(dir, old);
        // 바꿔 넣지 못하면 원래 작품을 그대로 돌려놓는다.
        try { await rename(stage, dir); } catch (cause) { await rename(old, dir); throw cause; }
        // 채우기 전에 작가가 올려 둔 그림(assets)은 새 초안으로 옮긴다. 옮기지 못하면 옛 폴더를 지우지 않고 남긴다.
        const assets = join(old, 'assets');
        if (await realpath(assets).then(() => true, () => false)) {
          await rm(join(dir, 'assets'), { recursive: true, force: true });
          await rename(assets, join(dir, 'assets'));
        }
        done = true;
      } finally {
        await rm(stage, { recursive: true, force: true });
        if (done) await rm(old, { recursive: true, force: true });
      }
    },
    async revise(id,characterId,provider,messages) {
      const loaded=await loadPack(fs,await directory(id));
      if(!loaded.ok || !model) throw new Error(desktopMessages('checkThePackAndWritingAssistantConnection'));
      return model.revise(loaded.pack,characterId,provider,messages);
    },
    async revisePack(id,provider,messages,focus,signal,depth) {
      const loaded=await loadPack(fs,await directory(id));
      if(!loaded.ok || !model) throw new Error(desktopMessages('checkThePackAndWritingAssistantConnection'));
      return model.revisePack(loaded.pack,provider,messages,focus,signal,depth);
    },
    async save(id, edit) {
      const dir = await directory(id);
      if (edit.section === 'lore') { await lock.withLock('studio-' + id, () => saveLore(dir, id, edit.previous, edit.value)); return; }
      if (edit.section === 'about' || edit.section === 'detailHtml') { const kind = edit.section; await lock.withLock('studio-' + id, () => saveDoc(kind, dir, id, edit.previous, edit.value)); return; }
      await lock.withLock('studio-' + id, async () => {
        const loaded = await loadPack(fs, dir);
        if (!loaded.ok || loaded.pack.manifest.id !== id) throw new Error(desktopMessages('reopenTheWork'));
        const pack = loaded.pack;
        // character.yaml·episodes.yaml 은 원문 YAML 을 고쳐 써서 바뀐 칸의 줄만 달라진다(주석·순서·블록 모양 유지).
        let file: string, text: (source: string) => string, previous: unknown;
        if (edit.section === 'characters') {
          const characters = CharacterSchema.array().min(1).parse(edit.value);
          const before = pack.characters;
          previous = before;
          file = join(dir, 'character.yaml');
          text = source => rewriteCharactersDocument(source, before, characters);
        } else if (edit.section === 'story') {
          const story = StorySchema.parse(edit.value);
          const before = pack.story;
          // 이야기가 없는 팩에 이야기를 저장하라는 요청은 화면이 낡았다는 뜻이다(다시 열면 맞는 화면이 된다).
          if (!before) throw new Error(desktopMessages('anotherEditWasSavedReopenTheWork'));
          previous = before;
          file = join(dir, 'story/episodes.yaml');
          text = source => rewriteStoryDocument(source, before, story);
        } else if (edit.section === 'rating') {
          previous=pack.manifest.rating;
          const {signature:_old,...manifest}=pack.manifest;
          const rating=PackManifestSchema.shape.rating.parse(edit.value);
          const value={...manifest,rating,...(rating==='19' && {recommendedProviders:['grok']})};
          text=()=>JSON.stringify(value, null, 2);
          file=join(dir,'pack.json');
        } else if (edit.section === 'genres') {
          previous = pack.manifest.genres ?? [];
          const {signature:_old,...manifest}=pack.manifest;
          // 빈 배열은 장르를 정하기 전으로 되돌린다(버전 기록 되돌리기). 장르 필드는 1~2개라 칸을 지운다.
          const { genres: _before, ...rest } = manifest;
          const value = edit.value.length === 0 ? rest : { ...rest, genres: PackGenresSchema.parse(edit.value) };
          text = () => JSON.stringify(value, null, 2);
          file = join(dir,'pack.json');
        } else if (edit.section === 'cover') {
          if (!(await this.assets(id)).includes(edit.value)) throw new Error(desktopMessages('selectAnImageFromThePack'));
          previous = pack.manifest.cover ?? '';
          const {signature:_old,...manifest}=pack.manifest;
          const value = { ...manifest,cover:edit.value };
          text = () => JSON.stringify(value, null, 2);
          file = join(dir,'pack.json');
        } else {
          throw new Error(desktopMessages('unknownEditorSection'));
        }
        if (previous === undefined || canonicalJson(previous) !== canonicalJson(edit.previous)) throw new Error(desktopMessages('anotherEditWasSavedReopenTheWork'));
        if (await realpath(dirname(file)) !== dirname(file) || await realpath(file) !== file) throw new Error(desktopMessages('linkedFilesCannotBeEdited'));
        // 고쳐 쓸 글을 먼저 만든다: 원문이 바뀌었거나 고쳐 쓸 수 없어 거절하면 서명도 파일도 그대로 둔다.
        const written = rewritten(file, text, await readFile(file, 'utf8'));
        // 서명을 먼저 지운다. 내용을 쓴 뒤 서명 제거가 실패하면 저장은 반영됐는데 오류를 돌려주게 된다.
        if (edit.section === 'characters' || edit.section === 'story') await dropLocalSignature(dir);
        const temp = file + '.' + randomUUID();
        try {
          await writeFile(temp, written, { flag: 'wx', mode: 0o600 });
          await rename(temp, file);
        } finally { await rm(temp, { force: true }); }
      });
    },
    async importImage(id, dataUrl) {
      const prefix = 'data:image/png;base64,';
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix) || dataUrl.length > 22_400_000) throw new Error(desktopMessages('checkTheGeneratedPngImage'));
      const bytes = Buffer.from(dataUrl.slice(prefix.length), 'base64');
      const { format, width, height } = imageInfo(bytes);
      if (format !== 'png' || !width || !height || bytes.length > 16 * 1024 * 1024) throw new Error(desktopMessages('checkThePngFormatAndSize'));
      const dir = join(await directory(id), 'assets');
      await mkdir(dir, {recursive:true});
      if (await realpath(dir) !== dir) throw new Error(desktopMessages('assetFolderIsALink'));
      const file = 'generated-' + randomUUID() + '.png';
      await writeFile(join(dir, file), bytes, {flag:'wx', mode:0o600});
      await lock.withLock('studio-' + id, () => dropLocalSignature(dirname(dir)));
      return 'assets/' + file;
    },
    async assets(id) {
      const dir = join(await directory(id), 'assets');
      try {
        if (await realpath(dir) !== dir) throw new Error(desktopMessages('assetFolderIsALink'));
        return (await readdir(dir, { withFileTypes: true })).filter(f => f.isFile() && /\.(png|jpe?g|webp)$/i.test(f.name)).map(f => 'assets/' + f.name).sort();
      } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
    },
    async bundle(id) {
      const { input, outside } = await readPackFolder(await directory(id));
      if (outside.length) throw new Error(outside[0]!.message);
      const {zip,manifest}=await buildOcpack(input);
      const checked=await readOcpack(zip,input.hash);
      if(!checked.ok) throw new Error(checked.issues.map(issue=>issue.message).join(', '));
      verifyLocalPackSignature(home,manifest);
      return zip;
    },
  };
}
