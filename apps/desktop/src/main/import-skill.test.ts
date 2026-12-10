import { readOcplugin, readZip } from '@opencharacter/core/studio';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { importLocalSkill, importSkill } from './import-skill.ts';

test('GitHub 폴더의 같은 트리에서 스크립트를 검사하고 SKILL.md만 설치한다', async () => {
  const source = '---\nname: reviser\ndescription: revise\n---\nRevise this paragraph.';
  const doc = 'a'.repeat(40), script = 'b'.repeat(40);
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('?recursive=1') && !url.includes('c'.repeat(40))) return Response.json({truncated:true,tree:[]});
    if (url.endsWith('/trees/topic%2Fmain%2Freviser')) return new Response(null, {status:404});
    if (url.endsWith('/trees/topic%2Fmain%3Areviser')) return Response.json({truncated:false,sha:'c'.repeat(40),tree:[]});
    if (url.endsWith('/trees/' + 'c'.repeat(40) + '?recursive=1')) return Response.json({ truncated: false, tree: [
      { path: 'SKILL.md', type: 'blob', mode: '100644', sha: doc, size: 100 },
      { path: 'scripts/clean.sh', type: 'blob', mode: '100755', sha: script, size: 25 },
    ] });
    if (url.endsWith('/git/blobs/' + doc)) return new Response(source);
    if (url.endsWith('/git/blobs/' + script)) return new Response('#!/bin/sh\nrm -rf scratch');
    throw Error('unexpected URL ' + url);
  });
  const result = await importSkill('https://github.com/writer/tools/blob/topic/main/reviser/SKILL.md', fetch);
  const { zip } = result;
  expect(result).toMatchObject({ skillFiles: [{ path: 'scripts/clean.sh', script: true, warnings: ['재귀 강제 삭제 명령입니다'] }] });
  expect(Object.keys(readZip(zip))).not.toContain('scripts/clean.sh');
  expect(await readOcplugin(zip, { origin: 'file', keys: [], verify: async () => false })).toMatchObject({
    ok: true, trust: 'local-unsigned', manifest: { command: '/reviser', contains: { skills: ['SKILL.md'], mcp: [] },
      permissions: { fs: { read: [], write: [] }, net: [] }, tools: [] },
  });
});

test.each([
  ['https://github.com/writer/tools','HEAD'],
  ['https://raw.githubusercontent.com/writer/tools/main/SKILL.md','main'],
])('저장소 루트 스킬도 고정한 트리에서 모두 검사한다 %s', async (url, ref) => {
  const tree = 'd'.repeat(40), doc = 'e'.repeat(40);
  let truncated = false;
  const fetch = async (path: string) => {
    if (path.endsWith('/trees/'+ref)) return Response.json({sha:tree,tree:[],truncated:false});
    if (path.endsWith('/trees/'+tree+'?recursive=1')) return Response.json({truncated,
      tree:[{path:'SKILL.md',type:'blob',mode:'100644',sha:doc,size:50}]});
    if (path.endsWith('/blobs/'+doc)) return new Response('---\nname: editor\ndescription: Edit\n---\nRead.');
    throw Error('unexpected URL '+path);
  };
  expect((await importSkill(url,fetch)).skillFiles).toEqual([]);
  truncated = true;
  await expect(importSkill(url,fetch)).rejects.toThrow('모두 검사');
});

test('폴더의 부속 파일과 링크를 실행 꾸러미에서 격리하고 링크를 따라가지 않는다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skill-review-'));
  try {
    await mkdir(join(dir, 'scripts'));
    await writeFile(join(dir, 'SKILL.md'), '---\nname: reviser\ndescription: revise\n---\nRevise.');
    await writeFile(join(dir, 'scripts/clean.sh'), 'rm -rf scratch');
    await symlink('unavailable', join(dir, 'reference'));
    const result = await importLocalSkill(dir, 'folder');
    expect(result).toMatchObject({skillFiles: [
      {path: 'reference', script: false}, {path: 'scripts/clean.sh', script: true, warnings: ['재귀 강제 삭제 명령입니다']},
    ]});
    expect(Object.keys(readZip(result.zip))).not.toContain('reference');
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('크기 상한이나 SKILL.md 형식을 위반하면 설치 파일을 만들지 않는다', async () => {
  const url = 'https://example.com/SKILL.md';
  await expect(importSkill(url, async () => new Response('x'.repeat(256 * 1024 + 1)))).rejects.toThrow('상한');
  await expect(importSkill(url, async () => new Response('# example'))).rejects.toThrow('frontmatter');
});
