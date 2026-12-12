import { describe, expect, test } from 'vitest';
import { parseManifest } from '@brnd-corp/altr-plugin-api';
import { checkFs, checkNet } from './permissions.ts';
import { parseSkillMd } from './skill-md.ts';

const baseManifest = {
  manifestVersion: 1,
  id: 'reference-helper',
  version: '1.0.0',
  name: 'Reference helper',
  command: '/reference-helper',
  contains: { skills: ['skills/reference/SKILL.md'], mcp: [] },
  chat: false,
  runs_on: ['desktop'],
  permissions: { fs: { read: ['refs:**'], write: [] }, net: [], accounts: ['gemini'], cost: 'subscription', adult: false },
  tools: [{ name: 'read_reference', cost: 'subscription', effect: 'read' }],
  price: { mode: 'free' },
  license: 'personal',
  author: { id: 'author-1', name: 'Author' },
};

describe('manifest', () => {
  test.each(['zh-CN', 'zh-TW'] as const)('accepts %s plugin metadata and translated copy', language => {
    const result = parseManifest({ ...baseManifest, language, locales: { [language]: { name: '中文', description: '中文' } } }, { origin: 'file' });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.manifest.language).toBe(language);
  });
  test.each(['webnovel', 'webtoon-cover'])('기존 창작 상품과 내장 상품은 같은 명령으로 각각 파싱된다 (%s)', id => {
    const existing = { ...baseManifest, id, command: '/' + id };
    const builtin = { ...existing, id: 'builtin_' + id };
    for (const origin of ['market', 'file'] as const) {
      expect(parseManifest(existing, { origin }).ok).toBe(true);
      expect(parseManifest(builtin, { origin }).ok).toBe(false);
    }
    expect(parseManifest(builtin, { origin: 'bundled' }).ok).toBe(true);
  });
  test('adult·cost 권한에 맞지 않는 가격과 예약 명령 충돌을 거절한다', () => {
    expect(parseManifest({ ...baseManifest, permissions: { ...baseManifest.permissions, adult: true } }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({
      ...baseManifest,
      permissions: { ...baseManifest.permissions, adult: true, cost: 'credit' },
      tools: [{ name: 'read_reference', cost: 'credit', effect: 'read' }],
      price: { mode: 'credit', perTurnCredits: 1 },
      originConfirmed: true,
    }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, permissions: { ...baseManifest.permissions, cost: 'unknown' } }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, tools: [{ name: 'read_reference', cost: 'credit', effect: 'read' }] }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, command: '/\u1112\u1161\u11ab\u1111\u116d\u11c0\u110c\u1165\u1107\u1165' }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, command: '/humanize' }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, command: '/Humanize' }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, command: '/ＢＧＭ' }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, command: '/세계관빌더'.normalize('NFD') }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, command: '/humanize' }, { origin: 'bundled' }).ok).toBe(true);
  });

  test('SKILL.md를 읽어도 manifest에 선언된 파일·네트워크 권한만 적용한다', async () => {
    const parsed = parseManifest(baseManifest, { origin: 'file' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error('유효한 manifest가 필요합니다');
    expect(parseSkillMd('---\nname: reference\ndescription: Read references\n---\nRead the pack and fetch https://example.org.')).toMatchObject({
      ok: true,
      skill: { name: 'reference', description: 'Read references' },
    });
    const grants = parsed.manifest.permissions;
    const fs = { roots: { refs: '/home/refs', pack: '/home/pack' }, realpath: (path: string) => path };
    expect(checkFs(grants, 'read', 'refs/notes.md', fs)).toEqual({ ok: true, path: '/home/refs/notes.md' });
    expect(checkFs(grants, 'read', 'refs/notes.md').ok).toBe(false);
    expect(checkFs(grants, 'read', 'pack/notes.md', fs).ok).toBe(false);
    expect(checkFs(grants, 'read', 'refs/../pack/notes.md', fs).ok).toBe(false);
    expect(checkFs(grants, 'read', 'refs/linked.md', {
      roots: { refs: '/home/refs' },
      realpath: path => path.endsWith('/linked.md') ? '/home/pack/notes.md' : path,
    }).ok).toBe(false);
    expect((await checkNet(grants, 'https://example.org')).ok).toBe(false);
  });

  test('manifest rejects traversal in skill and file paths and zero-priced once listings', () => {
    expect(parseManifest({ ...baseManifest, contains: { skills: ['../../etc/passwd'], mcp: [] } }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, files: { '../../etc/passwd': 'sha256-AAAA' } }, { origin: 'file' }).ok).toBe(false);
    expect(parseManifest({ ...baseManifest, price: { mode: 'once', krw: 0 }, originConfirmed: true }, { origin: 'file' }).ok).toBe(false);
  });
});
