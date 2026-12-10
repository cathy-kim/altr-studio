import { hasDeclaredFsAccess, packCommand, packMarketLicense, parseManifest, scanDanger, type PluginApi } from '@opencharacter/core/studio';
import { setLocale } from '@opencharacter/core/locale';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AppSlotContext, type AppId, type AppSlot, type AppSwitcherProps } from '../../../../layout/app-slot.tsx';
import { ProductSlotsContext, type ProductSlots, type SaleSlots } from '../../../../product-slots.tsx';
import { StudioContext } from '../../../../studio-context.ts';
import { createStudioStore, pluginsRoute, type StudioRoute } from '../../../../studio-store.ts';
import { SEOHA, studioHost } from '../../../../studio-testing.ts';
import { Studio } from '../Studio.tsx';
import { WorkRail } from '../work/WorkRail.tsx';
import { studioRouteFor } from './studio-route.ts';

const summary = {
  currency: 'KRW' as const, grossKrw: 12000, earnedMilliwon: 6000000, newReviews: 0,
  works: [{ id: 'rain', title: 'Rain', adult: false, purchaseCount: 3, creditTurns: 40, rating: null, earnedMilliwon: 6000000 }],
  payout: { status: 'scheduled' as const, amountKrw: 6000, carryMilliwon: 0, bankLabel: null, accountLast4: null, withholdingBps: null },
};
const api: PluginApi = {
  market: async () => [], wallet: async () => ({ balance: 0, monthlySpend: 0, purchases: [], topups: [], usage: [] }),
  author: { register: vi.fn(), ledger: async () => [] }, authorSummary: async () => summary, authorPayouts: async () => [],
  list: async () => [], detail: vi.fn(), inspect: vi.fn(), install: vi.fn(), setEnabled: vi.fn(), revoke: vi.fn(),
  remove: vi.fn(), plan: vi.fn(), run: vi.fn(), cancel: vi.fn(), answerApproval: vi.fn(),
  refs: { import: vi.fn(), list: async () => [] }, onEvent: () => () => {},
};

/** 본 앱 전환기 대신 끼우는 가짜 전환기: Story 단추 하나. 고른 앱은 opened 에 쌓는다(목적지 경로는 본 앱이 정한다, AppSwitcher.test). */
function fakeSlot(): AppSlot & { opened: AppId[] } {
  const opened: AppId[] = [];
  const Switcher = ({ onPick }: AppSwitcherProps) => <button type="button" onClick={() => onPick('library')}>Story</button>;
  return { apps: { studio: true, world: false }, Switcher, open: app => { opened.push(app); }, opened };
}

/** 올리기 화면의 공개 도구(명령·라이선스·매니페스트 검사). 판매 계산은 들지 않는다(본 앱이 ProductSlots.sale 로 끼운다). */
const PUBLIC_AUTHOR_TOOLS = { packCommand, packMarketLicense, parseManifest, hasDeclaredFsAccess, scanDanger };
/** 본 앱이 끼우는 판매 조각의 가짜: 판매 지표·정산 자리만 표시한다(실제 화면은 비공개 SalesLedger, studio-nav.sales.test). */
const SALE: SaleSlots = {
  quoteOnce: () => ({ gross: 0, platform: 0, creator: 0, royalty: 0 }),
  creditTurnEstimate: () => ({ platform: 0, creator: 0, creatorMilli: 0 }),
  MILLIWON_PER_KRW: 1000,
  PayoutConnect: () => null, SellerStepUp: () => null, WorkRevenue: () => null,
  SalesSummary: ({ tab }) => <p data-testid="sale-summary">{tab}</p>,
  SalesPayouts: () => <p data-testid="sale-payouts" />,
};

/** 기본은 올리기 도구도 판매 조각도 없는 앱. slots 를 주지 않으면 공개 Studio(판매 조각 없음)다. */
async function renderStudio(route: StudioRoute, { slots = {}, tools = false }: { slots?: ProductSlots; tools?: boolean } = {}) {
  const store = createStudioStore(route);
  const value = { store, engine: studioHost({ packs: [] }), pluginApi: api, ...(tools ? { authorTools: PUBLIC_AUTHOR_TOOLS } : {}) };
  const slot = fakeSlot();
  const view = await act(async () => render(<StudioContext.Provider value={value}><AppSlotContext.Provider value={slot}>
    <ProductSlotsContext.Provider value={slots}><Studio /></ProductSlotsContext.Provider></AppSlotContext.Provider></StudioContext.Provider>));
  return { store, slot, ...view };
}
const navItems = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-studio="home-nav"]')];

afterEach(() => { setLocale('ko'); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Studio 사이드바', () => {
  test('순서는 만들기 · 작품 · 모든 에셋 · 판매·정산 · 스킬·도구이고, 다섯 모두 Studio 안 화면으로 간다', async () => {
    const { store, container } = await renderStudio({ name: 'plugins', view: 'studio', studioView: 'home' }, { slots: { sale: SALE } });
    expect(navItems(container).map(item => item.dataset.nav)).toEqual(['new', 'works', 'assets', 'sales', 'skills']);
    expect(navItems(container).map(item => item.textContent)).toEqual(['만들기', '작품', '모든 에셋', '판매·정산', '스킬·도구']);
    const expected: Record<string, string> = { works: 'works', assets: 'all-assets', sales: 'sales', skills: 'skills' };
    const destinations = new Map<string, string>();
    for (const nav of ['works', 'assets', 'sales', 'skills', 'new']) {
      const item = container.querySelector<HTMLElement>(`[data-studio="home-nav"][data-nav="${nav}"]`)!;
      const label = item.textContent!;
      await act(async () => { await userEvent.click(item); });
      const route = store.getState().route;
      // 앱 밖(서재·플러그인 영역)이나 Story 로 튀지 않는다: 늘 plugins/studio.
      expect(route).toMatchObject({ name: 'plugins', view: 'studio' });
      const studioView = pluginsRoute(route)?.studioView;
      if (nav === 'new') expect(studioView).toBe('home');
      else {
        expect(studioView).toBe(expected[nav]);
        expect(container.querySelector(`[data-studio="section-card"][data-section="${expected[nav]}"]`)).not.toBeNull();
        // 고른 메뉴가 지금 자리로 표시된다.
        expect(container.querySelector('[data-studio="home-nav"][aria-current="page"]')).toHaveAttribute('data-nav', nav);
      }
      destinations.set(label, String(studioView));
    }
    // 같은 이름이 목적지 둘인 곳이 없다.
    expect(new Set(destinations.keys()).size).toBe(5);
  });

  test('스킬·도구 안의 이동(마켓 › 설치됨)은 Studio 를 떠나지 않는다', async () => {
    const { container, store } = await renderStudio({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'market' });
    const card = container.querySelector<HTMLElement>('[data-studio="section-card"][data-section="skills"]')!;
    expect(within(card).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['설치됨', '도구 마켓', '추가·연결', '실행 기록']);
    await act(async () => { await userEvent.click(await within(card).findByRole('button', { name: '설치됨 관리' })); });
    expect(store.getState().route).toMatchObject({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'installed' });
  });

  test('끼운 화면은 탭과 같은 이름을 쓴다: 마켓 화면 제목과 설치됨의 마켓 단추가 "도구 마켓"이다', async () => {
    const market = await renderStudio({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'market' });
    const marketCard = market.container.querySelector<HTMLElement>('[data-studio="section-card"][data-section="skills"]')!;
    expect(await within(marketCard).findByRole('heading', { level: 1, name: '도구 마켓' })).toBeInTheDocument();
    market.unmount();
    const installed = await renderStudio({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'installed' });
    const installedCard = installed.container.querySelector<HTMLElement>('[data-studio="section-card"][data-section="skills"]')!;
    expect(await within(installedCard).findByRole('button', { name: '도구 마켓' })).toBeInTheDocument();
    expect(within(installedCard).queryByRole('button', { name: '마켓' })).toBeNull();
  });

  test('판매 조각이 있으면(본 앱) 판매·정산은 개요 · 게시한 작품 · 정산 · 작품 파일 등록이고, 지표·정산 자리는 그 조각이 그린다', async () => {
    const { container, store } = await renderStudio({ name: 'plugins', view: 'sales' }, { slots: { sale: SALE }, tools: true });
    const card = container.querySelector<HTMLElement>('[data-studio="section-card"][data-section="sales"]')!;
    expect(within(card).getByRole('heading', { level: 1, name: '판매·정산' })).toBeInTheDocument();
    expect(within(card).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['개요', '게시한 작품', '정산', '작품 파일 등록']);
    expect(within(card).getByTestId('sale-summary')).toHaveTextContent('overview');
    await act(async () => { await userEvent.click(within(card).getByRole('tab', { name: '게시한 작품' })); });
    expect(store.getState().route).toMatchObject({ view: 'studio', studioView: 'sales', studioTab: 'published' });
    expect(within(card).getByTestId('sale-summary')).toHaveTextContent('published');
    await act(async () => { await userEvent.click(within(card).getByRole('tab', { name: '정산' })); });
    expect(within(card).getByTestId('sale-payouts')).toBeInTheDocument();
  });

  test('판매 조각이 없으면(공개 Studio) 같은 자리는 무료 게시: 게시한 작품 · 작품 파일 등록뿐이고 판매 지표·수익 칸·정산이 없다', async () => {
    const { container, store } = await renderStudio({ name: 'plugins', view: 'sales' }, { tools: true });
    expect(navItems(container).map(item => item.textContent)).toEqual(['만들기', '작품', '모든 에셋', '작품 게시', '스킬·도구']);
    expect(navItems(container).some(item => /판매|정산/.test(item.textContent ?? ''))).toBe(false);
    const card = container.querySelector<HTMLElement>('[data-studio="section-card"][data-section="sales"]')!;
    expect(within(card).getByRole('heading', { level: 1, name: '작품 게시' })).toBeInTheDocument();
    expect(within(card).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['게시한 작품', '작품 파일 등록']);
    // 옛 plugins/sales(개요)로 와도 첫 탭(게시한 작품)을 그린다.
    expect(within(card).getByRole('tab', { name: '게시한 작품' })).toHaveAttribute('aria-selected', 'true');
    const table = await within(card).findByRole('table');
    expect(within(table).getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['작품', '등급', '']);
    expect(within(table).getByRole('rowheader', { name: 'Rain' })).toBeInTheDocument();
    // authorSummary 가 금액·구매 수를 주어도 그리지 않는다.
    expect(card.textContent).not.toMatch(/₩|12,000|6,000|판매|정산|구매|작가 몫/);
    expect(card.querySelector('[data-studio="sales-overview"], [data-studio="sales-payouts"], [data-studio="sales-ledger"]')).toBeNull();
    // 정산 탭 경로로 직접 와도 정산을 그리지 않는다.
    await act(async () => { store.getState().navigate({ name: 'plugins', view: 'studio', studioView: 'sales', studioTab: 'payouts' }); });
    expect(within(card).getByRole('tab', { name: '게시한 작품' })).toHaveAttribute('aria-selected', 'true');
    expect(card.querySelector('[data-studio="sales-payouts"]')).toBeNull();
    // 작품 파일 등록은 무료로 올리는 올리기 화면이다.
    await act(async () => { await userEvent.click(within(card).getByRole('tab', { name: '작품 파일 등록' })); });
    expect(await within(card).findByRole('button', { name: 'manifest 편집' })).toBeInTheDocument();
  });

  test('판매 계산 도구가 없는 앱(공개 빌드)에서 판매·정산은 같은 카드 안에 쓸 수 없다는 안내만 둔다', async () => {
    const { container } = await renderStudio({ name: 'plugins', view: 'sales' });
    const card = container.querySelector<HTMLElement>('[data-studio="section-card"][data-section="sales"]')!;
    expect(card).not.toBeNull();
    expect(card.querySelector('[data-studio="sales-unavailable"]')).not.toBeNull();
  });

  test('전환기에서 Story 를 고르면 Studio 는 경로를 직접 바꾸지 않고 본 앱 슬롯에 서재(library)를 연다', async () => {
    const { store, slot, container } = await renderStudio({ name: 'plugins', view: 'studio', studioView: 'works' });
    await act(async () => { await userEvent.click(within(container.querySelector<HTMLElement>('[data-studio="home-switcher"]')!).getByRole('button', { name: 'Story' })); });
    await waitFor(() => expect(slot.opened).toEqual(['library']));
    expect(store.getState().route).toEqual({ name: 'plugins', view: 'studio', studioView: 'works' });
  });

  test('900 미만 폭은 옛 목적지를 그대로 둔다', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 899px)', addEventListener() {}, removeEventListener() {} }));
    const { store, container } = await renderStudio({ name: 'plugins', view: 'studio', studioView: 'home' });
    await act(async () => { await userEvent.click(container.querySelector<HTMLElement>('[data-nav="works"]')!); });
    expect(store.getState().route).toEqual({ name: 'library' });
  });
});

test('홈 사이드바 최근 작품은 폴더 이름 순이 아니라 최근 연 작품이 앞이다: 방금 연 여섯째 작품도 앞 다섯에 든다', async () => {
  const packs = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'].map(id => ({ ...SEOHA, manifest: { ...SEOHA.manifest, id, name: '작품 ' + id } }));
  const store = createStudioStore({ name: 'plugins', view: 'studio', packId: 'w6' });
  const value = { store, engine: studioHost({ packs }), pluginApi: api };
  const { container } = await act(async () => render(<StudioContext.Provider value={value}><AppSlotContext.Provider value={fakeSlot()}><Studio packId="w6" /></AppSlotContext.Provider></StudioContext.Provider>));
  await waitFor(() => expect(container.querySelector('[data-studio="work"]')).not.toBeNull());
  await act(async () => { store.getState().navigate({ name: 'plugins', view: 'studio', studioView: 'home' }); });
  await waitFor(() => expect(container.querySelectorAll('[data-studio="home-work"]')).toHaveLength(5));
  const shown = [...container.querySelectorAll<HTMLElement>('[data-studio="home-work"]')].map(item => item.dataset.work);
  expect(shown).toEqual(['w6', 'w1', 'w2', 'w3', 'w4']);
});

test('플러그인 경로는 Studio 틀 안에서 같은 Studio 화면으로 옮겨진다', () => {
  expect(studioRouteFor({ name: 'plugins', view: 'manage' })).toEqual({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'installed' });
  expect(studioRouteFor({ name: 'plugins', view: 'detail', pluginId: 'p' })).toEqual({ name: 'plugins', view: 'studio', studioView: 'skills', studioTab: 'market', pluginId: 'p' });
  expect(studioRouteFor({ name: 'plugins', view: 'sales' })).toMatchObject({ studioView: 'sales', studioTab: 'overview' });
  expect(studioRouteFor({ name: 'plugins', view: 'author' })).toMatchObject({ studioView: 'sales', studioTab: 'register' });
  expect(studioRouteFor({ name: 'plugins', view: 'author', packId: 'w' })).toMatchObject({ studioView: 'sales', studioTab: 'published', packId: 'w' });
  expect(studioRouteFor({ name: 'plugins', view: 'author', packId: 'w', registerWork: true })).toMatchObject({ studioTab: 'register', packId: 'w', registerWork: true });
  expect(studioRouteFor({ name: 'plugins', view: 'wallet' })).toEqual({ name: 'plugins', view: 'wallet' });
  expect(studioRouteFor({ name: 'library' })).toEqual({ name: 'library' });
});

test('작업 화면 레일은 아이콘 아래 짧은 이름을 달고, 레일 "에셋" 은 사이드바 "모든 에셋" 과 이름이 다르다', async () => {
  const onNav = vi.fn();
  const { container, unmount } = render(<ProductSlotsContext.Provider value={{ sale: SALE }}><WorkRail onNav={onNav} /></ProductSlotsContext.Provider>);
  const items = [...container.querySelectorAll<HTMLElement>('[data-nav]')];
  expect(items.map(item => item.textContent)).toEqual(['만들기', '작품', '에셋', '판매', '도구']);
  await userEvent.click(items[2]!);
  expect(onNav).toHaveBeenCalledWith('assets');
  unmount();
  // 판매 조각이 없는 공개 Studio 는 같은 자리가 '게시'(무료 게시)다.
  const free = render(<WorkRail onNav={onNav} />);
  expect([...free.container.querySelectorAll<HTMLElement>('[data-nav]')].map(item => item.textContent)).toEqual(['만들기', '작품', '에셋', '게시', '도구']);
});

test('Studio 계정 칸의 "AI 연결 필요" 경고색이 사이드바 글자색에 덮이지 않는다', () => {
  const css = Object.values(import.meta.glob<string>('../studio.css', { query: '?raw', import: 'default', eager: true }))[0] ?? '';
  expect(css).toContain('.oc-sv5h-side .oc-account__text small[data-warn] { color: var(--oc-studio-accent-text); }');
});

test('2단 화면의 단추 리셋은 Studio 자기 단추에만 걸리고, 끼운 화면의 제목은 2단 제목보다 작다', () => {
  const css = Object.values(import.meta.glob<string>('./section.css', { query: '?raw', import: 'default', eager: true }))[0] ?? '';
  expect(css).toContain('.oc-sv5s button:where(:not(.oc-sv5s-app *)) {');
  expect(css).not.toMatch(/^\.oc-sv5s button \{/m);
  expect(css).toContain('.oc-sv5s-app h1 { font-size: var(--oc-studio-type-ui);');
});
