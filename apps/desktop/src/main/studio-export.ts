import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { loadPack, PackManifestSchema, type Pack, type StudioExport, type StudioExportFormat } from '@opencharacter/core/studio';
import { nodePackFs } from '@opencharacter/node/studio';
import { exportWorld, loadWorldDraft, saveWorldDraft } from './studio-world-export.ts';

interface ZipEntry { name: string; data: Uint8Array }
const MAX_EXPORT_BYTES = 512 * 1024 * 1024;

/** 압축(deflate) zip. 시각은 1980-01-01 로 고정해 같은 입력이면 같은 바이트가 나온다. */
function zip(entries: readonly ZipEntry[]): Uint8Array {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.data);
    const packed = deflateRawSync(raw);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, packed);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
    if (offset > MAX_EXPORT_BYTES) throw new Error(desktopMessages('checkThePackFolder'));
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const xml = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
function paragraph(text: string, style?: 'Title' | 'Heading1' | 'Heading2') {
  const props = style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '';
  const runs = text.split('\n').map((line, i) => (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + xml(line) + '</w:t>').join('');
  return '<w:p>' + props + '<w:r>' + runs + '</w:r></w:p>';
}

/** 원고 문서: 작품 이름, 인물(설정·말투·첫 인사), 회차(제목·목표·넘어가는 조건·선택지 대사·본문·끝맺음). */
function manuscript(pack: Pack): Uint8Array {
  const body: string[] = [paragraph(pack.manifest.name, 'Title')];
  if (pack.manifest.tagline) body.push(paragraph(pack.manifest.tagline));
  for (const c of pack.characters) {
    body.push(paragraph(c.name, 'Heading1'));
    for (const text of [c.persona, c.speech, c.greeting]) if (text?.trim()) body.push(paragraph(text));
  }
  for (const episode of pack.story?.episodes ?? []) {
    body.push(paragraph(episode.title, 'Heading2'));
    for (const text of [episode.goal, episode.advanceWhen, episode.choice, episode.body, episode.hook]) if (text?.trim()) body.push(paragraph(text));
  }
  const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body.join('') + '</w:body></w:document>';
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const encode = (text: string) => new TextEncoder().encode(text);
  return zip([{ name: '[Content_Types].xml', data: encode(types) }, { name: '_rels/.rels', data: encode(rels) }, { name: 'word/document.xml', data: encode(document) }]);
}

/**
 * 내보내기. ocpack 은 편집기 bundle(형식 검사·서명 확인을 거친 바이트) 그대로, docx 는 원고 문서, zip 은 팩 assets 묶음,
 * world 는 ALTR World 게임 world.json(studio-world-export: 검사·등급 필수).
 * 저장 위치는 화면이 고른다(바이트만 돌려준다).
 */
export function createStudioExport(home: string, bundle: (id: string) => Promise<Uint8Array>) {
  async function directory(id: string) {
    PackManifestSchema.shape.id.parse(id);
    const dir = join(await realpath(home), 'packs', id);
    if (await realpath(dir) !== dir) throw new Error(desktopMessages('linkedPacksCannotBeEdited'));
    return dir;
  }
  async function images(dir: string): Promise<ZipEntry[]> {
    const assets = join(dir, 'assets');
    const real = await realpath(assets).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return null; throw error; });
    if (real === null) return [];
    if (real !== assets) throw new Error(desktopMessages('assetFolderIsALink'));
    const files = (await readdir(assets, { withFileTypes: true })).filter(f => f.isFile()).map(f => f.name).sort();
    return Promise.all(files.map(async name => ({ name: 'assets/' + name, data: new Uint8Array(await readFile(join(assets, name))) })));
  }
  return {
    async exportFile(id: string, format: StudioExportFormat, world?: unknown): Promise<StudioExport> {
      if (format === 'ocpack') { PackManifestSchema.shape.id.parse(id); return { format, name: id + '.ocpack', bytes: await bundle(id) }; }
      if (format === 'world') {
        const dir = await directory(id);
        return exportWorld(dir, id, world, async () => {
          const loaded = await loadPack(nodePackFs(), dir);
          if (!loaded.ok || loaded.pack.manifest.id !== id) throw new Error(desktopMessages('reopenTheWork'));
          return loaded.pack;
        });
      }
      if (format !== 'docx' && format !== 'zip') throw new Error(desktopMessages('unknownPluginRequest'));
      const dir = await directory(id);
      if (format === 'zip') return { format, name: id + '-images.zip', bytes: zip(await images(dir)) };
      const loaded = await loadPack(nodePackFs(), dir);
      if (!loaded.ok || loaded.pack.manifest.id !== id) throw new Error(desktopMessages('reopenTheWork'));
      return { format, name: id + '.docx', bytes: manuscript(loaded.pack) };
    },
    /** 팩의 World 게임 초안(world/world.json)을 읽는다. */
    async worldDraft(id: string) { return loadWorldDraft(await directory(id)); },
    /** 편집기 문서를 World 게임 초안으로 저장한다(검사 통과만, 저장본으로 엔진 키를 잇는다). */
    async saveWorldDraft(id: string, world: unknown) { return saveWorldDraft(await directory(id), world); },
  };
}
