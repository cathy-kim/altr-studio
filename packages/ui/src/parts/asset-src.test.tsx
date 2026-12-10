import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { StudioContext, type StudioContextValue, type StudioRemote } from '../studio-context.ts';
import { AssetImg } from './AssetImg.tsx';
import { Cover } from './Cover.tsx';
import { Portrait } from './Portrait.tsx';

function remoteWith(resolveAsset: StudioRemote['resolveAsset']) {
  const remote: StudioRemote = { resolveAsset };
  return ({ children }: { children: ReactNode }) => (
    <StudioContext.Provider value={{ remote } as unknown as StudioContextValue}>{children}</StudioContext.Provider>
  );
}

function deferred() {
  let resolve!: (value: string | undefined) => void;
  const promise = new Promise<string | undefined>(res => { resolve = res; });
  return { promise, resolve };
}

describe('팩 그림 주소 해석(원격)', () => {
  test('데스크톱(해석기 없음)은 주소를 그대로 그린다', () => {
    render(<AssetImg src="oc-asset://pack/seoha/cover.png" alt="표지" />);
    expect(screen.getByRole('img', { name: '표지' })).toHaveAttribute('src', 'oc-asset://pack/seoha/cover.png');
  });

  test('받는 동안 Cover 는 글자를 보이고, 받으면 blob: 주소로 그린다', async () => {
    const pending = deferred();
    const resolveAsset = vi.fn(() => pending.promise);
    render(<Cover src="oc-relay-asset:seoha/cover.png" title="책방" ratio="3/4" />, { wrapper: remoteWith(resolveAsset) });
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('책')).toBeInTheDocument();
    resolveAsset.mockReturnValue('blob:web/1' as never);
    await act(async () => { pending.resolve('blob:web/1'); await pending.promise; });
    expect(screen.getByRole('img', { name: '책방' })).toHaveAttribute('src', 'blob:web/1');
    expect(resolveAsset).toHaveBeenCalledWith('oc-relay-asset:seoha/cover.png');
  });

  test('실패하면 Portrait 는 글자로, AssetImg 는 아무것도 그리지 않는다(원래 참조를 img 에 넣지 않는다)', async () => {
    const pending = deferred();
    const resolveAsset = vi.fn(() => pending.promise);
    const { container } = render(<><Portrait src="oc-relay-asset:seoha/a.png" name="서하" size={40} /><AssetImg src="oc-relay-asset:seoha/b.png" alt="썸네일" /></>, { wrapper: remoteWith(resolveAsset) });
    resolveAsset.mockReturnValue(undefined as never);
    await act(async () => { pending.resolve(undefined); await pending.promise; });
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('서')).toBeInTheDocument();
    expect(container.innerHTML).not.toContain('oc-relay-asset');
  });

  test('바로 아는 주소는 기다리지 않는다', () => {
    render(<AssetImg src="oc-relay-asset:seoha/c.png" alt="c" />, { wrapper: remoteWith(() => 'blob:web/2') });
    expect(screen.getByRole('img', { name: 'c' })).toHaveAttribute('src', 'blob:web/2');
  });
});
