import { describe, expect, test } from 'vitest';
import { addressToStudioRoute, formatAddress, parseAddress, studioRouteToAddress } from './studio-address.ts';
import { STUDIO_SAMPLES } from './studio-address.samples.ts';

// Studio 단독 공개 앱도 쓰는 몫이라 본 앱 경로 없이 따로 본다(공개 리포에 함께 나간다).

describe('Studio 경로 ↔ 주소', () => {
  test.each(STUDIO_SAMPLES.map(route => [studioRouteToAddress(route), route] as const))('%s 는 같은 경로로 돌아온다', (address, route) => {
    expect(address.startsWith('altrstudio://')).toBe(true);
    expect(addressToStudioRoute(address)).toEqual(route);
  });

  test('주소는 사람이 읽는 모양이다', () => {
    expect(studioRouteToAddress({ name: 'plugins', view: 'studio', studioView: 'sales', studioTab: 'published', packId: 'abc' }))
      .toBe('altrstudio://studio/sales/published?pack=abc');
    expect(studioRouteToAddress({ name: 'detail', packId: 'seoha', listingId: 'L9' })).toBe('altrstudio://detail/seoha?listing=L9');
    expect(studioRouteToAddress({ name: 'plugins', view: 'studio' })).toBe('altrstudio://studio');
  });

  test('주소가 모두 다르다(같은 주소가 두 경로를 가리키지 않는다)', () => {
    const addresses = STUDIO_SAMPLES.map(studioRouteToAddress);
    expect(new Set(addresses).size).toBe(addresses.length);
  });

  test('waitFor 는 주소에 넣지 않는다(진행 중 재로그인에 묶인 일시 상태)', () => {
    const address = studioRouteToAddress({ name: 'connect', waitFor: 'claude' });
    expect(address).toBe('altrstudio://connect');
    expect(addressToStudioRoute(address)).toEqual({ name: 'connect' });
  });

  test('앞뒤 공백은 무시한다(붙여넣기)', () => {
    expect(addressToStudioRoute('  altrstudio://settings\n')).toEqual({ name: 'settings' });
  });

  test.each([
    '',
    'settings',
    'https://example.com/settings',
    'altrstudio://',
    'altrstudio://nowhere',
    'altrstudio://settings/extra',
    'altrstudio://settings?x=1',
    'altrstudio://library/old',
    'altrstudio://detail',
    'altrstudio://detail/',
    'altrstudio://detail/a/b',
    'altrstudio://detail/p?listing=',
    'altrstudio://detail/p?listing=a&listing=b',
    'altrstudio://detail/p#frag',
    'altrstudio://detail/%E0%A4%A',
    'altrstudio://studio/nope',
    'altrstudio://studio/sales/nope',
    'altrstudio://studio/sales/published/extra',
    'altrstudio://studio/sales/published?tab=mine',
    'altrstudio://studio/sales?tab=mine',
    'altrstudio://studio?studioView=sales',
    'altrstudio://plugins/studio',
    'altrstudio://plugins/nope',
    'altrstudio://plugins/author/x',
    'altrstudio://plugins/author?register=0',
    'altrstudio://plugins/wallet?wallet=gift',
    'altrstudio://plugins/wallet?return=altrstudio%3A%2F%2Fsettings',
    'altrstudio://plugins/wallet?return=altrstudio%3A%2F%2Fplugins%2Fwallet',
    'altrstudio://connect?return=altrstudio%3A%2F%2Fdetail%2Fp',
    'altrstudio://connect/x',
    'altrstudio://settings?',
    'altrstudio://settings?=1',
    `altrstudio://detail/${'x'.repeat(5000)}`,
  ])('틀린 주소 %j 는 null', (address) => {
    expect(addressToStudioRoute(address)).toBeNull();
  });

  test('조각 묶기·풀기가 서로 맞는다', () => {
    const parts = { path: ['detail', 'a b/c'], query: [['listing', 'x&y=z'] as [string, string]] };
    expect(parseAddress(formatAddress(parts))).toEqual(parts);
  });
});
