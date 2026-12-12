import { validationMessage } from '../locale/validation-error.ts';
import { engineMessages } from '../locale/messages/engineMessages.ts';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { MAX_DETAIL_HTML_BYTES } from './detail-html.ts';
import {
  CharacterSchema, ImageBookEntrySchema, LoreEntrySchema, PackManifestSchema, StorySchema,
  type Character, type ImageBookEntry, type LoreEntry, type Pack, type PackManifest, type Story,
} from '@brnd-corp/altr-pack';
import type { Issue } from '@brnd-corp/altr-pack';

export interface PackFs {
  readText(path: string): Promise<string | null>;
  /** dir 바로 아래 파일 이름 목록. 디렉터리가 없으면 빈 배열. */
  list(dir: string): Promise<string[]>;
}

/**
 * 소개 문서 상한 64 KiB. 한국어로 2만 자 남짓(UTF-8 3바이트)이라 긴 소개 페이지도 넉넉하고,
 * 마켓 상세·설치 화면이 한 번에 읽어 그려도 부담이 없는 크기다.
 */
export const MAX_ABOUT_BYTES = 64 * 1024;

/** manifest.about 이 가리키는 소개 문서(Markdown)를 읽는다. 칸이 없거나 파일이 없으면 null, 상한을 넘으면 null. */
export async function readPackAbout(fs: PackFs, dir: string, manifest: Pick<PackManifest, 'about'>): Promise<string | null> {
  if (manifest.about === undefined) return null;
  const text = await fs.readText(`${dir.replace(/\/+$/, '')}/${manifest.about}`);
  if (text === null || new TextEncoder().encode(text).byteLength > MAX_ABOUT_BYTES) return null;
  return text;
}

export type LoadResult = { ok: true; pack: Pack } | { ok: false; issues: Issue[] };

const CharactersFileSchema = z.union([
  z.object({ characters: z.array(CharacterSchema).min(1) }).transform((v) => v.characters),
  CharacterSchema.transform((v) => [v]),
]);

function parseWith<T>(
  schema: z.ZodType<T>,
  file: string,
  text: string,
  decode: (text: string) => unknown,
  issues: Issue[],
): T | undefined {
  let raw: unknown;
  try {
    raw = decode(text);
  } catch (error) {
    issues.push({ file, path: '', message: engineMessages('unreadableFormat', { value1: error instanceof Error ? error.message : String(error) }) });
    return undefined;
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    issues.push({ file, path: issue.path.join('.'), message: validationMessage(issue) });
  }
  return undefined;
}

function charactersIssuesPath(issues: Issue[], file: string, raw: string): void {
  // union 오류는 path 가 비어 나오므로 단일 캐릭터 스키마로 다시 검사해 필드 이름을 알려 준다.
  let decoded: unknown;
  try {
    decoded = parseYaml(raw);
  } catch {
    return;
  }
  const isList = typeof decoded === 'object' && decoded !== null && 'characters' in decoded;
  const schema = isList ? z.object({ characters: z.array(CharacterSchema).min(1) }) : CharacterSchema;
  const result = schema.safeParse(decoded);
  if (result.success) return;
  for (const issue of result.error.issues) {
    issues.push({ file, path: issue.path.join('.'), message: validationMessage(issue) });
  }
}

/** lorebook/ 의 YAML 파일마다 항목을 읽는다(파일 이름 순서는 fs.list 순서). Studio 가 항목을 원래 파일에 다시 쓸 때 쓴다. */
export async function readLorebook(fs: PackFs, root: string, issues: Issue[] = []): Promise<{ file: string; entries: LoreEntry[] }[]> {
  const out: { file: string; entries: LoreEntry[] }[] = [];
  const loreFiles = (await fs.list(`${root}/lorebook`)).filter((name) => /\.ya?ml$/.test(name));
  for (const name of loreFiles) {
    const file = `lorebook/${name}`;
    const text = await fs.readText(`${root}/${file}`);
    if (text === null) continue;
    const entries = parseWith(z.array(LoreEntrySchema), file, text, (t) => parseYaml(t) as unknown, issues);
    if (entries) out.push({ file, entries });
  }
  return out;
}

export async function loadPack(fs: PackFs, dir: string): Promise<LoadResult> {
  const root = dir.replace(/\/+$/, '');
  const issues: Issue[] = [];

  let manifest: PackManifest | undefined;
  const manifestText = await fs.readText(`${root}/pack.json`);
  if (manifestText === null) {
    issues.push({ file: 'pack.json', path: '', message: engineMessages('fileNotFound') });
  } else {
    manifest = parseWith(PackManifestSchema, 'pack.json', manifestText, (t) => JSON.parse(t) as unknown, issues);
  }

  if (manifest?.about !== undefined) {
    const aboutText = await fs.readText(`${root}/${manifest.about}`);
    if (aboutText === null) issues.push({ file: manifest.about, path: '', message: engineMessages('fileNotFound') });
    else if (new TextEncoder().encode(aboutText).byteLength > MAX_ABOUT_BYTES) {
      issues.push({ file: manifest.about, path: '', message: engineMessages('aboutTooLarge', { bytes: MAX_ABOUT_BYTES }) });
    }
  }

  if (manifest?.detailHtml !== undefined) {
    const detailHtml = await fs.readText(`${root}/${manifest.detailHtml}`);
    if (detailHtml === null) issues.push({ file: manifest.detailHtml, path: '', message: engineMessages('fileNotFound') });
    else if (new TextEncoder().encode(detailHtml).byteLength > MAX_DETAIL_HTML_BYTES) {
      issues.push({ file: manifest.detailHtml, path: '', message: engineMessages('detailHtmlTooLarge', { bytes: MAX_DETAIL_HTML_BYTES }) });
    }
  }

  let characters: Character[] | undefined;
  const characterText = await fs.readText(`${root}/character.yaml`);
  if (characterText === null) {
    issues.push({ file: 'character.yaml', path: '', message: engineMessages('fileNotFound') });
  } else {
    const local: Issue[] = [];
    characters = parseWith(CharactersFileSchema, 'character.yaml', characterText, (t) => parseYaml(t) as unknown, local);
    if (characters === undefined) {
      const detailed: Issue[] = [];
      charactersIssuesPath(detailed, 'character.yaml', characterText);
      issues.push(...(detailed.length > 0 ? detailed : local));
    }
  }

  const lore: LoreEntry[] = [];
  for (const { entries } of await readLorebook(fs, root, issues)) lore.push(...entries);

  let story: Story | undefined;
  const storyText = await fs.readText(`${root}/story/episodes.yaml`);
  if (storyText !== null) {
    story = parseWith(StorySchema, 'story/episodes.yaml', storyText, (t) => parseYaml(t) as unknown, issues);
  } else if (manifest?.kind === 'story') {
    issues.push({ file: 'story/episodes.yaml', path: '', message: engineMessages('storyPacksRequireThisFile') });
  }

  let images: ImageBookEntry[] | undefined;
  const imagesText = await fs.readText(`${root}/images.yaml`);
  if (imagesText !== null) {
    images = parseWith(z.array(ImageBookEntrySchema), 'images.yaml', imagesText, (t) => (parseYaml(t) as unknown) ?? [], issues);
    const seen = new Set<string>();
    for (const [i, image] of (images ?? []).entries()) {
      if (seen.has(image.label)) issues.push({ file: 'images.yaml', path: `${i}.label`, message: engineMessages('duplicateLabel', { label: image.label }) });
      seen.add(image.label);
    }
  }

  if (issues.length > 0 || !manifest || !characters) return { ok: false, issues };
  return { ok: true, pack: { manifest, characters, lore, ...(story ? { story } : {}), ...(images && images.length > 0 ? { images } : {}) } };
}
