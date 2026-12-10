import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PluginPermissions } from '@opencharacter/core/studio';
import { strToU8, zipSync } from 'fflate';
import { get } from 'node:https';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { EventEmitter } from 'node:events';
import { openReferenceStore, referenceTools } from './index.ts';
import { extractPages } from './extract.ts';
// Windows 에는 POSIX 권한 비트가 없어 Node 가 쓰기 가능한 파일·폴더를 늘 0o666 으로 보고한다(소유자 한정은 사용자 프로필 폴더 ACL 이 맡는다). 거기서는 읽기 전용이 아닌지만 본다.
const OWNER_ONLY = process.platform === 'win32' ? 0o666 : 0o600;

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, rename: vi.fn(actual.rename) };
});
vi.mock('node:https', async importOriginal => {
  const actual = await importOriginal<typeof import('node:https')>();
  return { ...actual, get: vi.fn(actual.get) };
});

const perms: PluginPermissions = {
  fs: { read: ['refs:**'], write: ['refs:**'] }, net: ['books.example'], accounts: [], cost: 'subscription', adult: false,
};
const scope = 'studio';
const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
let home: string;
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), 'oc-refs-')); });
afterEach(async () => { await rm(home, { recursive: true, force: true }); });

describe('참고 자료', () => {
  test('Windows 처럼 있는 폴더 위 rename 이 EPERM 이어도 같은 원본은 한 번만 보관하고, 대상이 없을 때의 EPERM 은 그대로 알린다', async () => {
    const actualRename = vi.mocked(rename).getMockImplementation()!;
    // Windows 의 rename 은 이미 있는 폴더 위로 옮기면 EEXIST·ENOTEMPTY 대신 EPERM 을 낸다.
    vi.mocked(rename).mockImplementation(async (from, to) => {
      if (await lstat(to).then(() => true, () => false)) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      return actualRename(from, to);
    });
    try {
      const store = openReferenceStore(home, scope, perms);
      const path = join(home, 'note.txt');
      await writeFile(path, '# 책방\n');
      const first = await store.import({ path }, scope, perms);
      await expect(store.import({ path }, scope, perms)).resolves.toEqual(first);
      const md = join(home, 'note.md');
      await writeFile(md, '# 책방\n');
      await expect(store.import({ path: md }, scope, perms)).rejects.toThrow(/충돌/);
      vi.mocked(rename).mockImplementationOnce(async () => { throw Object.assign(new Error('EPERM: locked'), { code: 'EPERM' }); });
      const other = join(home, 'other.txt');
      await writeFile(other, 'other');
      await expect(store.import({ path: other }, scope, perms)).rejects.toThrow('EPERM: locked');
      expect((await store.list(scope)).map(ref => ref.id)).toEqual([first.id]);
      expect((await readdir(join(home, 'refs', scope))).filter(name => name.startsWith('.import-'))).toEqual([]);
    } finally { vi.mocked(rename).mockImplementation(actualRename); }
  });
  test('그림체 REF 사용 가능 여부가 원본 바이트와 일치하고 이전 보관함에서도 복원된다', async () => {
    const store = openReferenceStore(home, scope, perms);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==', 'base64');
    for (const [title, bytes, eligible] of [
      ['그림.png', png, true], ['그림.gif', Buffer.from('GIF89a'), false],
      ['그림.bmp', Buffer.from('BM'), false], ['그림.avif', Buffer.from('ftypavif'), false],
      ['이름만.png', Buffer.from('GIF87a'), false],
    ] as const) {
      const path = join(home, title);
      await writeFile(path, bytes);
      const meta = await store.import({ path }, scope, perms);
      expect(meta).toMatchObject({ kind: 'image', coverEligible: eligible });
      const { coverEligible, ...legacy } = meta;
      await writeFile(join(home, 'refs', scope, meta.id, 'meta.json'), JSON.stringify(legacy));
      expect((await store.list(scope)).find(ref => ref.id === meta.id)).toMatchObject({ coverEligible });
      if (eligible) expect((await store.readImage(meta.id)).mimeType).toBe('image/png');
      else await expect(store.readImage(meta.id)).rejects.toThrow();
    }
  });
  test('두 쪽 PDF의 페이지·텍스트 없는 쪽·읽기 범위·최대 글자를 보존한다', async () => {
    const store = openReferenceStore(home, scope, perms);
    const path = fixture('two-page.pdf');
    const meta = await store.import({ path }, scope, perms);
    expect(meta.id).toBe(createHash('sha256').update(await readFile(path)).digest('hex'));
    expect(meta.pages).toEqual([{ n: 1, chars: 12, imageOnly: false }, { n: 2, chars: 0, imageOnly: true }]);
    const tools = referenceTools(openReferenceStore(home, scope, perms), scope);
    expect(await tools.read_reference({ id: meta.id, pages: [1, 1], maxChars: 4 })).toBe('Rain');
    expect(await tools.read_reference({ id: meta.id, pages: [2, 2], maxChars: 50 })).toContain('이미지 전용 페이지');
    await expect(tools.read_reference({ id: meta.id, pages: [2, 1], maxChars: 10 })).rejects.toThrow();
    await expect(tools.read_reference({ id: meta.id, maxChars: NaN })).rejects.toThrow();
    expect(await tools.list_references()).toEqual([meta]);
  });

  test('DOCX 본문의 run·문단·엔터티를 읽는다', async () => {
    const store = openReferenceStore(home, scope, perms);
    const { id } = await store.import({ path: fixture('sample.docx') }, scope, perms);
    expect(await store.read(id, { maxChars: 100 })).toBe('비 오는 책방 & 지도\n둘째 문단');
  });

  test.each(['txt', 'md', 'image'] as const)('%s 원본을 비공개로 보관하고 동시 가져오기를 한 번만 나열한다', async kind => {
    const ext = kind === 'image' ? 'png' : kind;
    const path = join(home, 'note.' + ext);
    const bytes = kind === 'image' ? Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOT8AAAAASUVORK5CYII=', 'base64') : Buffer.from('# 책방\n');
    await writeFile(path, bytes);
    const store = openReferenceStore(home, scope, perms);
    const [a, b] = await Promise.all([store.import({ path }, scope, perms), store.import({ path }, scope, perms)]);
    expect(a).toEqual(b);
    expect(a.kind).toBe(kind);
    const raw = join(home, 'refs', scope, a.id, 'original.' + ext);
    expect(await readFile(raw)).toEqual(bytes);
    expect((await stat(raw)).mode & 0o777).toBe(OWNER_ONLY);
    expect(await store.list(scope)).toEqual([a]);
    expect(await store.read(a.id, { maxChars: 50 })).toBe(kind === 'image' ? '[이미지 REF]' : '# 책방\n');
  });

  test('허용 도메인의 HTML 본문을 읽고 미허가 링크·리다이렉트·사설 DNS는 전송 전에 거절한다', async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response('<p>Rain &amp; Sea</p><script>hidden</script>', { headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://other.example/' } }));
    const resolveHost = vi.fn().mockResolvedValue(['8.8.8.8']);
    const store = openReferenceStore(home, scope, perms, { request, resolveHost });
    const url = 'https://books.example/read';
    const meta = await store.import({ url }, scope, perms);
    expect(request).toHaveBeenCalledWith(new URL(url), '8.8.8.8', expect.any(AbortSignal));
    expect(await store.read(meta.id, { maxChars: 50 })).toBe('Rain & Sea');
    await expect(store.import({ url: 'https://other.example/' }, scope, perms)).rejects.toThrow();
    await expect(store.import({ url }, scope, perms)).rejects.toThrow();
    resolveHost.mockResolvedValue(['127.0.0.1']);
    await expect(store.import({ url }, scope, perms)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
  });

  test('서명 링크의 query·fragment·경로는 출처 메타데이터에 남기지 않는다', async () => {
    const request = vi.fn().mockResolvedValue(new Response('<p>rain</p>', { headers: { 'content-type': 'text/html; charset=UTF-8' } }));
    const store = openReferenceStore(home, scope, perms, { request, resolveHost: async () => ['8.8.8.8'] });
    const meta = await store.import({ url: 'https://books.example/private/path?signature=sample#fragment' }, scope, perms);
    expect(meta.sourceUrl).toBe('https://books.example');
    expect(JSON.stringify(await store.list(scope))).not.toContain('private/path');
    expect(await readFile(join(home, 'refs', scope, meta.id, 'meta.json'), 'utf8')).not.toContain('signature');
  });

  test('WordprocessingML 접두사·본문의 >·CDATA·다른 네임스페이스를 구별한다', async () => {
    const path = join(home, 'namespaces.docx');
    const xml = '<x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:y="urn:other"><x:body><x:p><x:r><x:t>2 > 1 &amp; <![CDATA[<map>]]></x:t><y:t>ignored</y:t></x:r></x:p></x:body></x:document>';
    await writeFile(path, zipSync({ 'word/document.xml': strToU8(xml) }));
    const store = openReferenceStore(home, scope, perms);
    const meta = await store.import({ path }, scope, perms);
    expect(await store.read(meta.id, { maxChars: 50 })).toBe('2 > 1 & <map>');
  });

  test('링크 PDF 응답을 거절하고 같은 SHA의 다른 해석 형식은 충돌을 알린다', async () => {
    const url = 'https://books.example/read';
    const html = '<p>Rain</p>';
    const request = vi.fn().mockResolvedValueOnce(new Response(await readFile(fixture('two-page.pdf')), { headers: { 'content-type': 'application/pdf' } }))
      .mockResolvedValueOnce(new Response(html, { headers: { 'content-type': 'text/html' } }));
    const store = openReferenceStore(home, scope, perms, { request, resolveHost: async () => ['8.8.8.8'] });
    await expect(store.import({ url }, scope, perms)).rejects.toThrow();
    const path = join(home, 'raw.txt');
    await writeFile(path, html);
    const meta = await store.import({ path }, scope, perms);
    await expect(store.import({ url }, scope, perms)).rejects.toThrow(/충돌/);
    expect(await store.list(scope)).toEqual([meta]);
  });

  test('지원하지 않는 upstream 상태는 요청에서 실패하고 스트림을 닫는다', async () => {
    const response = new IncomingMessage(new Socket());
    response.statusCode = 600;
    vi.mocked(get).mockImplementationOnce((...args: unknown[]) => {
      const onResponse = args.at(-1);
      if (typeof onResponse === 'function') onResponse(response);
      return new EventEmitter() as ReturnType<typeof get>;
    });
    const store = openReferenceStore(home, scope, perms, { resolveHost: async () => ['8.8.8.8'] });
    await expect(store.import({ url: 'https://books.example/' }, scope, perms)).rejects.toThrow();
    expect(response.destroyed).toBe(true);
  });

  test.each(['docx', 'link'] as const)('%s 추출을 시작한 뒤 취소하면 작업을 종료한다', async kind => {
    const bytes = kind === 'docx' ? await readFile(fixture('sample.docx')) : Buffer.from('<p>Rain</p>');
    const abort = new AbortController();
    const result = extractPages({ kind, bytes, maxBytes: 10000, maxPages: 2 }, abort.signal);
    setImmediate(() => abort.abort(new Error('처리 시간 초과')));
    await expect(result).rejects.toThrow('처리 시간 초과');
  });

  test('refs:** 밖 권한·경로·symlink와 다른 scope 읽기를 거절한다', async () => {
    const store = openReferenceStore(home, scope, perms);
    const path = fixture('sample.docx');
    const { id } = await store.import({ path }, scope, perms);
    const denied = { ...perms, fs: { read: ['pack:**'], write: [] } };
    const blocked = openReferenceStore(home, scope, denied);
    await expect(blocked.list(scope)).rejects.toThrow();
    await expect(blocked.read(id, { maxChars: 1 })).rejects.toThrow();
    await expect(store.import({ path }, scope, denied)).rejects.toThrow();
    await expect(store.list('../other')).rejects.toThrow();
    await expect(store.read('../secret', { maxChars: 10 })).rejects.toThrow();
    await expect(openReferenceStore(home, 'second', perms).read(id, { maxChars: 10 })).rejects.toThrow();
    await symlink(home, join(home, 'refs', 'linked'));
    const linked = openReferenceStore(home, 'linked', perms);
    await expect(linked.import({ path }, 'linked', perms)).rejects.toThrow();
    expect(await readdir(home)).toEqual(['refs']);
    const leaf = join(home, 'refs', scope, id, 'pages.json');
    await rm(leaf);
    await symlink(path, leaf);
    await expect(store.read(id, { maxChars: 10 })).rejects.toThrow();
  });

  test('바이트·페이지·시간 상한을 넘긴 입력은 저장하지 않는다', async () => {
    const path = fixture('two-page.pdf');
    const open = (options: NonNullable<Parameters<typeof openReferenceStore>[3]>) => openReferenceStore(home, scope, perms, options);
    await expect(open({ maxBytes: 20 }).import({ path }, scope, perms)).rejects.toThrow();
    await expect(open({ maxPages: 1 }).import({ path }, scope, perms)).rejects.toThrow();
    const timeout = open({ timeoutMs: 20, resolveHost: () => new Promise(() => {}) });
    await expect(timeout.import({ url: 'https://books.example/' }, scope, perms)).rejects.toThrow();
    expect(await timeout.list(scope)).toEqual([]);
    await mkdir(join(home, 'folder.pdf'));
    await expect(timeout.import({ path: join(home, 'folder.pdf') }, scope, perms)).rejects.toThrow();
  });
});
