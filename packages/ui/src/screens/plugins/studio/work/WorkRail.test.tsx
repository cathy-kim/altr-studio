import { setLocale } from '@opencharacter/core/locale';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { WorkRail } from './WorkRail.tsx';

afterEach(() => { setLocale('ko'); });

test('맨 위는 전환기 자리 하나, + 는 없고 만들기는 메뉴 첫 아이콘으로 간다', async () => {
  setLocale('en');
  const onNav = vi.fn(), onOpenWork = vi.fn();
  const { container } = render(<WorkRail onNav={onNav} onOpenWork={onOpenWork} switcher={<button type="button">switcher</button>}
    account={<button type="button">account</button>} works={[{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }]} activeWork="b" />);
  const rail = container.querySelector<HTMLElement>('[data-studio="rail"]')!;
  // 첫 칸은 전환기 자리이고, 그 안에는 전환기만 있다.
  const slot = rail.firstElementChild as HTMLElement;
  expect(slot).toHaveClass('oc-switch-slot');
  expect(slot.querySelectorAll('button')).toHaveLength(1);
  expect(slot).toHaveTextContent('switcher');
  // 계정 칸은 맨 아래.
  expect(rail.lastElementChild).toHaveTextContent('account');
  expect([...rail.querySelectorAll<HTMLElement>('[data-nav]')].map(item => item.dataset.nav)).toEqual(['new', 'works', 'assets', 'sales', 'skills']);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="rail-new"]')!);
  expect(onNav).toHaveBeenCalledWith('new');
  await userEvent.click(screen.getByRole('button', { name: 'Alpha' }));
  expect(onOpenWork).toHaveBeenCalledWith('a');
  expect(screen.getByRole('button', { name: 'Beta' })).toHaveAttribute('aria-current', 'page');
});
