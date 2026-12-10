// 팩 그림 주소를 화면에 그릴 주소로 바꾸는 훅(공개). 데스크톱은 주소를 그대로 쓰고, 원격 화면(웹·휴대폰)은 앱이 컨텍스트에 넣은
// StudioRemote.resolveAsset 으로 PC 에서 받은 뒤 다시 그린다.
import { useContext, useEffect, useReducer } from 'react';
import { StudioContext } from '../studio-context.ts';

/**
 * 받는 중이거나 실패하면 undefined 라서 그림 자리는 글자(Cover·Portrait) 나 빈 칸으로 남는다.
 * 앱 틀 밖에서 그린 조각(단독 테스트)은 데스크톱으로 본다.
 */
export function useAssetSrc(src: string | undefined): string | undefined {
  const resolve = useContext(StudioContext)?.remote?.resolveAsset;
  const resolved = resolve && src !== undefined && src !== '' ? resolve(src) : src;
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!(resolved instanceof Promise)) return;
    let live = true;
    void resolved.then(() => { if (live) rerender(); });
    return () => { live = false; };
  }, [resolved]);
  return resolved instanceof Promise ? undefined : resolved;
}

/** 원격으로 연 화면이라 팩 그림을 앱이 넣은 resolveAsset 으로 받아 그리는지. 그러면 팩 안 상대 경로는 그 함수가 풀 수 있는 참조로 바꿔 넘긴다. */
export function useRemoteAssets(): boolean {
  return Boolean(useContext(StudioContext)?.remote?.resolveAsset);
}
