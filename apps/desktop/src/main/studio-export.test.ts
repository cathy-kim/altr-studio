import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { loadPack, readZip } from '@opencharacter/core/studio';
import { nodePackFs, scaffoldPack } from '@opencharacter/node/studio';
import { createStudioExport } from './studio-export.ts';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });
async function packHome() {
  const home = await mkdtemp(join(tmpdir(), 'oc-export-'));
  dirs.push(home);
  const dir = join(home, 'packs', 'pack-a');
  await scaffoldPack(dir, { id: 'pack-a', name: 'Export test', kind: 'story' });
  await mkdir(join(dir, 'assets'), { recursive: true });
  await writeFile(join(dir, 'assets', 'a.png'), Buffer.from([1, 2, 3]));
  await writeFile(join(dir, 'assets', 'b.webp'), Buffer.from('webp-bytes'));
  return { home, dir };
}
/** 내보낸 zip 을 풀어 이름별 글로 돌려준다(OS 의 unzip 명령에 기대지 않는다: Windows 러너에는 없다). */
function unzipText(bytes: Uint8Array): Record<string, string> {
  const files = readZip(bytes);
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, new TextDecoder().decode(data)]));
}

test('ocpack 은 편집기 bundle 과 같은 바이트다', async () => {
  const { home } = await packHome();
  const bundle = vi.fn(async () => new Uint8Array([9, 8, 7]));
  const out = await createStudioExport(home, bundle).exportFile('pack-a', 'ocpack');
  expect(out).toEqual({ format: 'ocpack', name: 'pack-a.ocpack', bytes: new Uint8Array([9, 8, 7]) });
  expect(bundle).toHaveBeenCalledWith('pack-a');
});

test('zip 은 팩 assets 를 모두 담고 zip 으로 풀린다', async () => {
  const { home } = await packHome();
  const out = await createStudioExport(home, async () => new Uint8Array()).exportFile('pack-a', 'zip');
  expect(out.format).toBe('zip');
  expect(out.name).toBe('pack-a-images.zip');
  const files = unzipText(out.bytes);
  expect(Object.keys(files).sort()).toEqual(['assets/a.png', 'assets/b.webp']);
  expect(files['assets/b.webp']).toBe('webp-bytes');
});

test('docx 는 작품 이름·인물·회차 본문을 담은 Word 문서다', async () => {
  const { home, dir } = await packHome();
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok) throw new Error('fixture pack did not load');
  const title = loaded.pack.story!.episodes[0]!.title;
  const out = await createStudioExport(home, async () => new Uint8Array()).exportFile('pack-a', 'docx');
  expect(out.name).toBe('pack-a.docx');
  const files = unzipText(out.bytes);
  expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
  const document = files['word/document.xml'];
  expect(document).toContain('Export test');
  expect(document).toContain(title.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
});

test('docx 는 회차의 선택지 대사를 담는다', async () => {
  const { home, dir } = await packHome();
  const loaded = await loadPack(nodePackFs(), dir);
  if (!loaded.ok) throw new Error('fixture pack did not load');
  const story = loaded.pack.story!;
  await writeFile(join(dir, 'story/episodes.yaml'), JSON.stringify({ ...story, episodes: story.episodes.map((e, i) => i === 1 ? { ...e, choice: '등대까지 같이 가요.' } : e) }));
  const out = await createStudioExport(home, async () => new Uint8Array()).exportFile('pack-a', 'docx');
  expect(unzipText(out.bytes)['word/document.xml']).toContain('등대까지 같이 가요.');
});

test('글자는 XML 로 이스케이프한다', async () => {
  const { home, dir } = await packHome();
  const manifest = JSON.parse(await readFile(join(dir, 'pack.json'), 'utf8'));
  await writeFile(join(dir, 'pack.json'), JSON.stringify({ ...manifest, name: 'A <b> & "c"' }));
  const out = await createStudioExport(home, async () => new Uint8Array()).exportFile('pack-a', 'docx');
  const document = unzipText(out.bytes)['word/document.xml'];
  expect(document).toContain('A &lt;b&gt; &amp; &quot;c&quot;');
  expect(document).not.toContain('<b>');
});

test('모르는 형식·잘못된 id·링크된 에셋 폴더는 거절한다', async () => {
  const { home, dir } = await packHome();
  const exporter = createStudioExport(home, async () => new Uint8Array());
  await expect(exporter.exportFile('pack-a', 'pdf' as 'zip')).rejects.toThrow();
  await expect(exporter.exportFile('../x', 'zip')).rejects.toThrow();
  await rm(join(dir, 'assets'), { recursive: true });
  const outside = await mkdtemp(join(tmpdir(), 'oc-outside-'));
  dirs.push(outside);
  await symlink(outside, join(dir, 'assets'));
  await expect(exporter.exportFile('pack-a', 'zip')).rejects.toThrow();
});
