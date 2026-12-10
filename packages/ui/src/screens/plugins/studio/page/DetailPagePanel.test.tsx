import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Pack } from '@opencharacter/core/studio';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { codeLines } from './code-view.ts';
import { DetailPagePanel, type DetailPagePanelProps } from './DetailPagePanel.tsx';

const pack: Pack = {
  manifest: { id: 'shop', version: '1', name: '한양 뒷골목 책방', kind: 'story', creator: '서하당', rating: 'all', price: 0, license: 'unknown', recommendedProviders: [], tags: ['로맨스'], tagline: '비 오는 날에만 문을 여는 책방' },
  characters: [{ id: 'seoha', name: '서하', persona: '책방 주인', speech: '', greeting: '어서 오십시오.', examples: [] }],
  lore: [],
  story: { variables: [], episodes: [{ id: 'e1', title: '비 오는 날', goal: 'g', advanceWhen: 'a' }] },
};
const HTML = '<style>h2{color:#c90}</style><section data-section="title" data-label="타이틀 카드"><h2>비 오는 날에만</h2></section>'
  + '<section data-section="profile" data-label="인물 프로필 카드"><p>서하 · 26세</p><img src="assets/seoha.png" alt="서하"></section>';
const shadowOf = () => screen.getByRole('region', { name: '독자 화면 미리보기' }).querySelector('[data-detail-html] > div')?.shadowRoot ?? null;
const panel = (props: Partial<DetailPagePanelProps> = {}) => render(<DetailPagePanel pack={pack} html={HTML} assetUrl={path => '/pack/' + path}
  generating={false} picked={null} versions={[]} address="studio.example.com/p/shop" {...props} />);

describe('DetailPagePanel', () => {
  test('공개 Studio(본 앱 조각 없음)는 HTML 간이 미리보기: 이름·작가 머리 아래에 정화한 상세 설명만 그리고, 탭·입력칸은 없다', () => {
    panel({ html: HTML + '<script>window.hacked = 1</script><p onclick="window.hacked = 2">x</p>' });
    expect(screen.getByRole('heading', { level: 1, name: '한양 뒷골목 책방' })).toBeInTheDocument();
    expect(screen.getByText('서하당')).toBeInTheDocument();
    expect(document.querySelector('[data-studio="page-simple"]')).not.toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    const root = shadowOf()!;
    expect(root.querySelector('h2')?.textContent).toBe('비 오는 날에만');
    expect(root.querySelector('img')?.getAttribute('src')).toBe('/pack/assets/seoha.png');
    expect(root.querySelector('script')).toBeNull();
    expect(root.innerHTML).not.toContain('onclick');
    expect(document.querySelector('textarea, input[type="text"], [contenteditable="true"]')).toBeNull();
    expect((window as { hacked?: number }).hacked).toBeUndefined();
  });

  test('구역을 누르면 그 구역을 알리고, 고른 구역은 실선 표시가 붙는다. 만드는 중에는 짚을 수 없다', () => {
    const onPick = vi.fn();
    const view = panel({ onPick });
    act(() => { (shadowOf()!.querySelector('section[data-section="profile"] p') as HTMLElement).click(); });
    expect(onPick).toHaveBeenCalledWith({ id: 'profile', label: '인물 프로필 카드' });
    view.rerender(<DetailPagePanel pack={pack} html={HTML} assetUrl={path => '/pack/' + path} generating={false} picked="profile" versions={[]} address="a" onPick={onPick} />);
    expect(shadowOf()!.querySelector('section[data-section="profile"]')?.hasAttribute('data-oc-picked')).toBe(true);
    view.rerender(<DetailPagePanel pack={pack} html={HTML} assetUrl={path => '/pack/' + path} generating picked={null} versions={[]} address="a" onPick={onPick} />);
    expect(screen.getByRole('status')).toHaveTextContent('만드는 중');
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    act(() => { (shadowOf()!.querySelector('section[data-section="title"] h2') as HTMLElement).click(); });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  test('코드 보기는 줄 번호가 붙은 읽기 전용이고 복사할 수 있다', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    panel();
    fireEvent.click(screen.getByRole('button', { name: /코드/, pressed: false }));
    const code = screen.getByRole('region', { name: '코드' });
    expect(within(code).getByText('읽기 전용')).toBeInTheDocument();
    expect(within(code).getAllByRole('listitem').length).toBeGreaterThan(3);
    expect(code.querySelector('textarea, input')).toBeNull();
    await act(async () => { fireEvent.click(within(code).getByRole('button', { name: /복사/ })); });
    expect(writeText).toHaveBeenCalledWith(HTML);
    expect(within(code).getByRole('button', { name: /복사됨/ })).toBeInTheDocument();
  });

  test('판 목록은 지금 판을 표시하고 이전 판으로 되돌린다', () => {
    const onRestore = vi.fn();
    panel({ versions: [{ html: '', label: '' }, { html: HTML, label: '상세 설명 만들어 줘' }], onRestore });
    fireEvent.click(screen.getByRole('button', { name: /판 2/ }));
    const rows = screen.getAllByText(/^판 \d$/).map(el => el.textContent);
    expect(rows).toEqual(['판 2', '판 2', '판 1']);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '되돌리기' }));
    expect(onRestore).toHaveBeenCalledWith('');
  });

  test('상세 설명이 없으면 채팅으로 만들라는 안내를 보인다', () => {
    panel({ html: '' });
    expect(screen.getByText(/채팅에 "상세 설명 만들어 줘"/)).toBeInTheDocument();
  });

  test('코드 보기 줄 나누기: 블록 요소마다 한 줄, 태그·속성·값 조각', () => {
    const lines = codeLines('<section data-section="a"><h2>T</h2><p>x</p></section>');
    expect(lines.map(l => l.map(p => p.text).join(''))).toEqual(['<section data-section="a">', '  <h2>T</h2>', '  <p>x</p>', '</section>']);
    expect(lines[0]!.map(p => p.kind)).toEqual(['text', 'tag', 'attr', 'value', 'tag']);
  });
  test('넓은 폭(독자 화면 열기 없음): "독자 화면" 은 Studio 를 떠나지 않고 같은 탭을 폰 폭 미리보기로 바꾼다', async () => {
    const { container } = panel();
    await userEvent.click(container.querySelector<HTMLElement>('[data-studio="page-mode-code"]')!);
    const reader = container.querySelector<HTMLElement>('[data-studio="page-reader"]')!;
    expect(reader).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(reader);
    expect(container.querySelector('[data-studio="page-preview"]')).toHaveAttribute('data-width', 'mobile');
    expect(reader).toHaveAttribute('aria-pressed', 'true');
  });

  test('900 미만(독자 화면 열기 있음): "독자 화면" 은 넘겨받은 이동을 부른다', async () => {
    const onOpenReader = vi.fn();
    const { container } = panel({ onOpenReader });
    await userEvent.click(container.querySelector<HTMLElement>('[data-studio="page-reader"]')!);
    expect(onOpenReader).toHaveBeenCalledOnce();
    expect(container.querySelector('[data-studio="page-preview"]')).toHaveAttribute('data-width', 'desktop');
  });
});
