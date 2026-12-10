// 매니페스트 검사기와 그 결과를 화면에서 읽는 훅.
// 데스크톱은 렌더러 번들에 zod 를 넣지 않으려고 메인 프로세스가 검사해 비동기로 돌려준다. 웹·테스트는 core 의 parseManifest 를 그대로 넘긴다.
import { useEffect, useMemo, useState } from 'react';
import type { ManifestParseContext, parseManifest } from '@opencharacter/core/studio';

export type ManifestCheck = ReturnType<typeof parseManifest>;
export type ParseManifest = (raw: unknown, ctx: ManifestParseContext) => ManifestCheck | Promise<ManifestCheck>;

const MARKET: ManifestParseContext = { origin: 'market' };

/**
 * raw 를 마켓 매니페스트로 검사한 결과. raw 가 undefined 면 검사하지 않고 null 을 돌려준다.
 * 검사기가 동기면 같은 렌더에서 결과를 준다. 비동기면 같은 값은 한 번만 묻고, 지금 값의 답이 올 때까지 undefined(검사 중)를 준다.
 * 직전 값의 답은 새 값의 답으로 쓰지 않는다(새 원문이 직전 원문의 통과로 올라가지 않게). 이전 값의 늦은 답은 버린다.
 * 검사 요청이 실패하면 통과하지 못한 것으로 본다(issues 없음).
 */
export function useManifestCheck(parse: ParseManifest, raw: unknown): ManifestCheck | null | undefined {
  const key = raw === undefined ? undefined : JSON.stringify(raw);
  // 같은 원문이면 다시 묻지 않는다(비동기는 IPC 한 번). raw 는 key 로 대신한다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pending = useMemo(() => {
    if (raw === undefined) return null;
    const result = parse(raw, MARKET);
    // 값이 바뀌어 버려진 요청의 거절이 처리되지 않은 채 남지 않게 한다(결과는 아래 effect 가 읽는다).
    if (result instanceof Promise) result.catch(() => undefined);
    return result;
  }, [parse, key]);
  const [settled, setSettled] = useState<{ request: Promise<ManifestCheck>; result: ManifestCheck }>();
  useEffect(() => {
    if (!(pending instanceof Promise)) return;
    let live = true;
    const settle = (result: ManifestCheck) => { if (live) setSettled({ request: pending, result }); };
    pending.then(settle, () => settle({ ok: false, issues: [] }));
    return () => { live = false; };
  }, [pending]);
  if (!(pending instanceof Promise)) return pending;
  return settled?.request === pending ? settled.result : undefined;
}
