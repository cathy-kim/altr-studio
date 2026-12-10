/**
 * 최근 연 작품의 순서(이 기기 기준). 팩 목록은 폴더 이름 순이라, 홈 사이드바의 '최근 작품'(앞 다섯)이
 * 방금 만들거나 연 작품을 놓치지 않도록 Studio 가 작품을 열 때 여기 적고 목록을 이 순서로 세운다.
 */
const KEY = 'oc-studio-recent-works';
const LIMIT = 20;

function storage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** 최근 연 작품 id, 최근 것이 앞. */
export function readRecentWorks(): string[] {
  try {
    const raw: unknown = JSON.parse(storage()?.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}

/** 작품을 열었다: 맨 앞으로 옮긴다. */
export function touchRecentWork(id: string): void {
  const next = [id, ...readRecentWorks().filter(other => other !== id)].slice(0, LIMIT);
  try { storage()?.setItem(KEY, JSON.stringify(next)); } catch { /* 저장 못 하면 목록은 원래 순서 그대로다 */ }
}

/** 최근 연 순서가 앞, 연 적 없는 작품은 원래 순서 그대로 뒤. */
export function byRecent<T extends { id: string }>(works: readonly T[], recent: readonly string[]): T[] {
  const rank = new Map(recent.map((id, i) => [id, i]));
  return works.map((work, i) => ({ work, i, r: rank.get(work.id) ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(entry => entry.work);
}

/** packId 없이 Studio 를 열 때 보여 줄 작품: 경로의 packId, 없으면 최근 연 순 첫 작품(연 적 없으면 목록 첫 작품). 목록을 아직 못 읽었으면(null) 없다. */
export function workToOpen(packId: string | undefined, works: readonly { id: string }[] | null | undefined, recent: readonly string[]): string | undefined {
  return packId ?? (works ? byRecent(works, recent)[0]?.id : undefined);
}

/**
 * 최근 작품으로 적을 작품. 홈과 section 화면(판매·스킬 등 작품 밖 화면)은 작품을 연 것이 아니라 적지 않는다(undefined).
 * 작품 화면이면 workToOpen 과 같은 작품이다.
 */
export function workToRecord(view: { readonly home: boolean; readonly section: boolean }, packId: string | undefined, works: readonly { id: string }[] | null | undefined, recent: readonly string[]): string | undefined {
  return view.home || view.section ? undefined : workToOpen(packId, works, recent);
}
