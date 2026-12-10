// 이 컴퓨터의 작품을 마켓에 무료로 올리는 묶기(Studio 단독 메인이 마켓 연결에 끼운다).
// 무료·전체 이용가만 받는다: 유료 가격·성인 등급·비공개 초안·예전 ALTR 번들 라이선스는 본 앱 게시만 다룬다.
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import {
  buildOcpack, loadPack, PackManifestSchema, packMarketLicense, PATH_SEGMENT_ID,
  type Pack, type PackManifest, type PluginManifest, type WorkExcerpt,
} from '@opencharacter/core/studio';
import { nodePackFs, readPackFolder } from '@opencharacter/node/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { verifyLocalPackSignature } from './pack-signature.ts';
import type { MarketPorts } from './plugin-market.ts';

/** 발췌본(세계관·인물·말투·그림체) 스킬 파일. 본 앱 발췌도 같은 것을 쓴다. */
export function excerptFiles(pack: Pack, assets: Record<string, Uint8Array>, target: WorkExcerpt, characterId?: string) {
  const files: Record<string, Uint8Array> = {};
  let content: unknown;
  switch (target) {
    case 'world': content = { lore: pack.lore, places: pack.story?.places, timeline: pack.story?.timeline, bonds: pack.story?.bonds }; break;
    case 'character': content = pack.characters.find(c => c.id === characterId); if (!content) throw new Error(desktopMessages('selectACharacterToExcerpt')); break;
    case 'prose': content = pack.characters.map(c => ({ name: c.name, speech: c.speech, examples: c.examples })); break;
    case 'style': content = Object.keys(assets).filter(p => /^assets\/[^/]+\.(png|jpe?g|webp)$/i.test(p)); break;
    default: throw new Error(desktopMessages('selectAnExcerptTarget'));
  }
  const description = pack.manifest.name + ' · ' + pack.manifest.creator;
  files['skills/excerpt/SKILL.md'] = new TextEncoder().encode(['---', 'name: ' + JSON.stringify(pack.manifest.id), 'description: ' + JSON.stringify(description), '---', description, JSON.stringify(content, null, 2)].join('\n'));
  if (target === 'style' && Array.isArray(content)) {
    if (!content.length) throw new Error(desktopMessages('noStyleReferenceImage'));
    for (const path of content) files[path] = assets[path]!;
  }
  return files;
}

/** 무료 게시 조건: 같은 작품·같은 판, 무료 가격, 전체 이용가, 마켓에 올릴 수 있는 원본 라이선스. */
function freeLicense(raw: PackManifest, id: string, listing: PluginManifest) {
  if (raw.id !== id || raw.version !== listing.version) throw new Error(desktopMessages('workHasChangedReopenItToReview'));
  if (listing.price.mode !== 'free' || listing.permissions.adult || raw.rating === '19') throw new Error(desktopMessages('onlyFreeAllAgesWorksCanBePublished'));
  const license = raw.license === 'unknown' ? listing.license : raw.license;
  if (packMarketLicense(license) !== listing.license) throw new Error(desktopMessages('publicationTermsDifferFromTheOriginalPackLicense'));
  return license;
}

async function workDir(home: string, id: string) {
  if (!PATH_SEGMENT_ID.test(id)) throw new Error(desktopMessages('checkThePackIdBeforeUploading'));
  const dir = join(await realpath(home), 'packs', id);
  if (await realpath(dir) !== dir) throw new Error(desktopMessages('linkedPackFoldersCannotBeUploaded'));
  return dir;
}

/** 작품 전체(.ocpack)를 무료 게시본으로 묶는다. 가격은 0 이다. */
export async function bundleFreePack(home: string, id: string, listing: PluginManifest): Promise<Uint8Array> {
  if (id !== listing.id) throw new Error(desktopMessages('checkThePackIdBeforeUploading'));
  const dir = await workDir(home, id);
  const { input, outside } = await readPackFolder(dir);
  if (outside.length) throw new Error(outside[0]!.message);
  const raw = PackManifestSchema.parse(JSON.parse(new TextDecoder().decode(input.files['pack.json'])));
  const license = freeLicense(raw, id, listing);
  // 원본 서명은 게시본에서 마켓 서명으로 바뀌지만, 바꾸기 전에 원본이 서명 그대로인지 확인한다.
  verifyLocalPackSignature(home, (await buildOcpack(input)).manifest);
  const { signature: _previous, ...manifest } = raw;
  input.files['pack.json'] = new TextEncoder().encode(JSON.stringify({ ...manifest, license, price: 0 }));
  return (await buildOcpack(input)).zip;
}

/** 작품 일부(세계관·인물·말투·그림체)를 무료 발췌본 파일로 만든다. */
export async function freeExcerpt(home: string, id: string, listing: PluginManifest, target: WorkExcerpt, characterId?: string): Promise<Record<string, Uint8Array>> {
  const dir = await workDir(home, id);
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok) throw new Error(desktopMessages('couldNotOpenTheSourcePackForTheExcerpt'));
  freeLicense(loaded.pack.manifest, id, listing);
  const { input, outside } = await readPackFolder(dir);
  if (outside.length) throw new Error(outside[0]!.message);
  verifyLocalPackSignature(home, (await buildOcpack(input)).manifest);
  return excerptFiles(loaded.pack, input.files, target, characterId);
}

/** Studio 단독 메인의 마켓 게시 포트(무료만). */
export const freePublish: NonNullable<MarketPorts['publish']> = {
  bundle: (home, id, listing) => bundleFreePack(home, id, listing),
  excerpt: (home, id, listing, target, characterId) => freeExcerpt(home, id, listing, target, characterId),
};
