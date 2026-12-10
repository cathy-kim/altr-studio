import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WorkShell } from './WorkShell.tsx';

afterEach(() => { setLocale('ko'); vi.unstubAllGlobals(); });

const narrow = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 899px)', addEventListener() {}, removeEventListener() {} }));

const sel = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const tabs = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-studio="tab"]')].map(tab => tab.dataset.panel);

test('넓은 폭: 일곱 탭이 구성 · 그림 · 확인 묶음으로 늘 보이고 닫기 · "+" 메뉴가 없다', async () => {
  const { container } = render(<WorkShell thread="작품" panels={{ docs: <p>문서 본문</p>, page: <p>상세 본문</p> }} />);
  expect(tabs(container)).toEqual(['flow', 'world', 'docs', 'canvas', 'assets', 'preview', 'page']);
  const groups = [...container.querySelectorAll<HTMLElement>('[data-studio="tab-group"]')];
  expect(groups.map(group => group.querySelector('.oc-sv5-tabgroup__label')?.textContent)).toEqual(['구성', '그림', '확인']);
  expect(groups.map(group => [...group.querySelectorAll<HTMLElement>('[data-studio="tab"]')].map(tab => tab.dataset.panel)))
    .toEqual([['flow', 'world', 'docs'], ['canvas', 'assets'], ['preview', 'page']]);
  expect(sel(container, 'tab-add')).toBeNull();
  expect(sel(container, 'tab-close')).toBeNull();
  await userEvent.click(screen.getByRole('tab', { name: '상세 페이지' }));
  expect(sel(container, 'body')).toHaveTextContent('상세 본문');
  await userEvent.click(screen.getByRole('tab', { name: '문서' }));
  expect(sel(container, 'body')).toHaveTextContent('문서 본문');
  // 다른 탭을 눌러도 탭 자리는 그대로다
  expect(tabs(container)).toEqual(['flow', 'world', 'docs', 'canvas', 'assets', 'preview', 'page']);
});

test('넓은 폭: 대화 칸은 탭 카드 오른쪽, 크게 보기 때는 오른쪽 접힌 막대이고 누르면 대화 칸으로 돌아온다', async () => {
  const { container } = render(<WorkShell thread="작품" chat={<p>대화 본문</p>} />);
  const body = sel(container, 'work')!;
  expect(body).toHaveAttribute('data-wide', 'true');
  // 탭 카드 다음에 대화 칸이 놓인다(grid 열 2)
  expect(sel(container, 'chat')).toHaveTextContent('대화 본문');
  await userEvent.click(sel(container, 'maximize')!);
  // 세로 글자의 'AI' 는 한 칸에 가로로 묶는다
  expect(sel(container, 'chat-bar')!.querySelector('.oc-sv5-chatbar__combine')).toHaveTextContent('AI');
  expect(sel(container, 'chat')).toBeNull();
  expect(sel(container, 'chat-float')).toBeNull();
  expect(sel(container, 'chat-pill')).toBeNull();
  await userEvent.click(sel(container, 'chat-bar')!);
  expect(body).not.toHaveAttribute('data-max');
  expect(sel(container, 'chat')).toHaveTextContent('대화 본문');
});

test('넓은 폭 대화 칸은 오른쪽 360 고정, 크게 보기 막대는 폭 40(CSS 계약)', () => {
  const css = Object.values(import.meta.glob<string>('../studio.css', { query: '?raw', import: 'default', eager: true }))[0] ?? '';
  expect(css).toContain('.oc-sv5-body[data-wide] { grid-template-columns: minmax(0, 1fr) 360px; }');
  expect(css).toContain('.oc-sv5-body[data-wide] > .oc-sv5-chat { grid-column: 2; grid-row: 1; }');
  expect(css).toContain('.oc-sv5-body[data-wide][data-max] { grid-template-columns: minmax(0, 1fr) 40px; }');
});

describe('900 미만은 예전 탭 줄(열고 닫기 · + 메뉴)', () => {
  test('크게 보기 때 대화는 떠 있는 창, 접으면 알약(예전 그대로)', async () => {
    const { container } = render(<WorkShell thread="작품" chat={<p>대화 본문</p>} />);
    expect(sel(container, 'work')).not.toHaveAttribute('data-wide');
    await userEvent.click(sel(container, 'maximize')!);
    expect(sel(container, 'chat-float')).not.toBeNull();
    await userEvent.click(sel(container, 'chat-fold')!);
    expect(sel(container, 'chat-pill')).not.toBeNull();
    expect(sel(container, 'chat-bar')).toBeNull();
  });

  beforeEach(narrow);
  test('opens flow, canvas and preview; + adds a closed panel; x closes the active tab', async () => {
    setLocale('en');
    const { container } = render(<WorkShell thread="Thread"
      panels={{ flow: <p>flow body</p>, docs: <p>docs body</p> }} />);
    expect(tabs(container)).toEqual(['flow', 'canvas', 'preview']);
    expect(sel(container, 'body')).toHaveTextContent('flow body');
    expect(screen.getByRole('tab', { name: 'Flow' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(sel(container, 'tab-add')!);
    const menu = screen.getByRole('menu');
    expect([...menu.querySelectorAll<HTMLElement>('[role=menuitem]')].map(i => i.dataset.panel)).toEqual(['world', 'assets', 'docs', 'page']);
    await userEvent.click(menu.querySelector<HTMLElement>('[data-panel="docs"]')!);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(tabs(container)).toEqual(['flow', 'canvas', 'preview', 'docs']);
    expect(sel(container, 'body')).toHaveAttribute('data-panel', 'docs');
    expect(sel(container, 'body')).toHaveTextContent('docs body');

    await userEvent.click(sel(container, 'tab-close')!);
    expect(tabs(container)).toEqual(['flow', 'canvas', 'preview']);
    expect(sel(container, 'body')).toHaveAttribute('data-panel', 'flow');
    assertNoHangul(container, 'en');
  });

  test('focus brings a panel forward each time it changes, opening it if it was closed', () => {
    const { container, rerender } = render(<WorkShell thread="Thread" />);
    expect(sel(container, 'body')).toHaveAttribute('data-panel', 'flow');
    rerender(<WorkShell thread="Thread" focus={{ panel: 'preview', at: 1 }} />);
    expect(sel(container, 'body')).toHaveAttribute('data-panel', 'preview');
    rerender(<WorkShell thread="Thread" focus={{ panel: 'assets', at: 2 }} />);
    expect(tabs(container)).toEqual(['flow', 'canvas', 'preview', 'assets']);
    expect(sel(container, 'body')).toHaveAttribute('data-panel', 'assets');
  });

  test('the add menu says all panels are open, and Escape closes it', async () => {
    setLocale('en');
    const { container } = render(<WorkShell thread="Thread"
      initialTabs={{ open: ['flow', 'canvas', 'preview', 'world', 'assets', 'docs', 'page'], active: 'assets' }} />);
    await userEvent.click(sel(container, 'tab-add')!);
    expect(screen.getByRole('menu')).toHaveTextContent('All panels are open');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  test('the last tab has no close button', () => {
    const { container } = render(<WorkShell thread="Thread" initialTabs={{ open: ['canvas'], active: 'canvas' }} />);
    expect(sel(container, 'tab-close')).toBeNull();
  });

  test('maximize floats the chat over the card; fold leaves a pill; dock restores the column', async () => {
    const { container } = render(<WorkShell thread="Thread" chat={<p>chat log</p>} />);
    expect(sel(container, 'chat')).toHaveTextContent('chat log');
    expect(sel(container, 'chat-float')).toBeNull();

    await userEvent.click(sel(container, 'maximize')!);
    expect(sel(container, 'work')).toHaveAttribute('data-max');
    expect(sel(container, 'maximize')).toHaveAttribute('aria-pressed', 'true');
    expect(sel(container, 'chat')).toBeNull();
    expect(sel(container, 'chat-float')).toHaveTextContent('chat log');

    await userEvent.click(sel(container, 'chat-fold')!);
    expect(sel(container, 'chat-float')).toBeNull();
    await userEvent.click(sel(container, 'chat-pill')!);
    expect(sel(container, 'chat-float')).toHaveTextContent('Thread');

    await userEvent.click(sel(container, 'chat-dock')!);
    expect(sel(container, 'work')).not.toHaveAttribute('data-max');
    expect(sel(container, 'chat')).toHaveTextContent('chat log');
  });
});
