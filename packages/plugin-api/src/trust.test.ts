import { describe, expect, test } from 'vitest';
import { computeTrust, installPolicy, type PluginManifest, type TrustedKey } from './types.ts';

const manifest: PluginManifest = {
  manifestVersion: 1, id: 'reader', version: '1.0.0', name: 'Reader', command: '/reader',
  contains: { skills: [], mcp: [] }, chat: true, runs_on: ['desktop'],
  permissions: { fs: { read: ['pack:**'], write: [] }, net: [], accounts: [], cost: 'subscription', adult: false },
  tools: [], price: { mode: 'free' }, license: 'personal', author: { id: 'a', name: 'A' },
};
const localMcp: PluginManifest = {
  ...manifest,
  contains: { skills: [], mcp: [{ id: 'helper', transport: 'stdio', command: 'helper', args: [] }] },
  permissions: { ...manifest.permissions, fs: { read: [], write: ['pack:**'] } },
};

describe('설치 신뢰 정책', () => {
  test.each(['local-unsigned', 'verified'] as const)('%s의 stdio와 fs.write는 개발자 모드에서만 허용한다', (trust) => {
    expect(installPolicy(trust, manifest, { developerMode: false })).toEqual({ allow: true, blocked: [] });
    expect(installPolicy(trust, localMcp, { developerMode: false })).toEqual({ allow: false, blocked: ['local-mcp', 'fs.write'] });
    expect(installPolicy(trust, localMcp, { developerMode: true })).toEqual({ allow: true, blocked: [] });
  });

  test('개발자 모드여도 미서명 패키지에 결제·성인·크레딧 권한을 주지 않는다', () => {
    const paid: PluginManifest = { ...manifest, price: { mode: 'once', krw: 1 }, permissions: { ...manifest.permissions, adult: true, cost: 'credit' } };
    expect(installPolicy('local-unsigned', paid, { developerMode: true }))
      .toEqual({ allow: false, blocked: ['price', 'adult', 'credit'] });
    expect(installPolicy('verified', paid, { developerMode: false }).allow).toBe(true);
  });

  test('중복 kid·혼합 scope·잘못된 키 인코딩은 검증기에 넘기지 않는다', async () => {
    const key: TrustedKey = { kid: 'one', scope: 'prod', publicKey: 'A'.repeat(43) };
    const signed: PluginManifest = { ...manifest, files: {}, signature: { keyId: key.kid, alg: 'ed25519', sig: 'A'.repeat(86) } };
    let calls = 0;
    const verify = async () => { calls++; return true; };
    for (const keys of [[key, key], [key, { ...key, scope: 'local-dev' as const, kid: 'two' }], [{ ...key, publicKey: 'bad' }]]) {
      expect((await computeTrust({ origin: 'market', manifest: signed, files: [], keys, verify })).ok).toBe(false);
    }
    expect(calls).toBe(0);
  });
});
