import { describe, expect, test } from 'vitest';
import { coverRefMimeType, packCommand, parseManifest, type PluginManifest } from './index.ts';

const manifest: PluginManifest = {
  manifestVersion: 1, id: 'reader', version: '1.0.0', name: 'Reader', command: '/reader',
  contains: { skills: [], mcp: [] }, chat: true, runs_on: ['desktop'],
  permissions: { fs: { read: ['pack:**'], write: [] }, net: [], accounts: [], cost: 'subscription', adult: false },
  tools: [], price: { mode: 'free' }, license: 'personal', author: { id: 'a', name: 'A' },
};

describe('parseManifest', () => {
  test('a chat plugin parses as kind chat, an http MCP plugin as remote-mcp', () => {
    expect(parseManifest(manifest, { origin: 'file' })).toMatchObject({ ok: true, kind: 'chat' });
    const remote = { ...manifest, chat: false, contains: { skills: [], mcp: [{ id: 'notes', transport: 'http', url: 'https://example.com/mcp' }] } };
    expect(parseManifest(remote, { origin: 'file' })).toMatchObject({ ok: true, kind: 'remote-mcp' });
  });

  test('built-in commands and ids are only for bundled plugins', () => {
    const reserved = { ...manifest, command: '/번역' };
    expect(parseManifest(reserved, { origin: 'file' })).toMatchObject({ ok: false, issues: [{ path: ['command'] }] });
    expect(parseManifest(reserved, { origin: 'bundled' }).ok).toBe(true);
    expect(parseManifest({ ...manifest, id: 'builtin_webnovel' }, { origin: 'market' })).toMatchObject({ ok: false, issues: [{ path: ['id'] }] });
  });

  test('a tool may not cost more than the plugin cost cap, and paid plugins need a confirmed origin', () => {
    const tool = { ...manifest, tools: [{ name: 'draw', cost: 'credit' as const, effect: 'write' as const }] };
    expect(parseManifest(tool, { origin: 'file' })).toMatchObject({ ok: false, issues: [{ path: ['tools', 0, 'cost'] }] });
    const paid = { ...manifest, price: { mode: 'once' as const, krw: 1000 } };
    expect(parseManifest(paid, { origin: 'file' })).toMatchObject({ ok: false, issues: [{ path: ['originConfirmed'] }] });
    expect(parseManifest({ ...paid, originConfirmed: true }, { origin: 'file' }).ok).toBe(true);
  });
});

describe('coverRefMimeType', () => {
  test('names png, jpeg and webp only when their size can be read', () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 3]);
    expect(coverRefMimeType(png)).toBe('image/png');
    expect(coverRefMimeType(png.subarray(0, 20))).toBeUndefined();
    expect(coverRefMimeType(new TextEncoder().encode('GIF89a'))).toBeUndefined();
  });
});

describe('packCommand', () => {
  test('a pack id becomes its command, with a pack. prefix when it would take a built-in command', async () => {
    expect(await packCommand('seoha')).toBe('/seoha');
    expect(await packCommand('bgm')).toBe('/pack.bgm');
    const long = 'a'.repeat(63);
    const command = await packCommand(long);
    expect(command).toMatch(/^\/a{45}\.[0-9a-f]{16}$/);
    await expect(packCommand('Not An Id')).rejects.toThrow();
  });
});
