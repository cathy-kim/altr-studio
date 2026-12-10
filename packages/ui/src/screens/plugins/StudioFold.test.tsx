import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { StudioFold } from './StudioFold.tsx';

test('접힌 줄을 누르면 펼쳐지고 aria-expanded 가 따라간다', async () => {
  render(<StudioFold summary="1. 첫 만남 · 응답 확인"><p>안녕하세요</p></StudioFold>);
  const row = screen.getByText('1. 첫 만남 · 응답 확인');
  expect(row).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText('안녕하세요')).not.toBeVisible();
  await userEvent.click(row);
  await waitFor(() => expect(row).toHaveAttribute('aria-expanded', 'true'));
  expect(screen.getByText('안녕하세요')).toBeVisible();
});

test('open 으로 시작하면 처음부터 펼쳐져 알린다', async () => {
  render(<StudioFold open summary="호감도 0~100"><p>이름</p></StudioFold>);
  await waitFor(() => expect(screen.getByText('호감도 0~100')).toHaveAttribute('aria-expanded', 'true'));
  expect(screen.getByText('이름')).toBeVisible();
});

test('줄 클릭을 바깥이 받아 기본 펼침을 막을 수 있고 기본 삼각형 대신 StudioFold 표식을 단다', () => {
  const onSummaryClick = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
  const { container } = render(<StudioFold className="narrative-details" open={false} summary="에피소드 · 미디어 편집" onSummaryClick={onSummaryClick}><p>본문</p></StudioFold>);
  expect(container.querySelector('details')).toHaveClass('studio-fold', 'narrative-details');
  fireEvent.click(screen.getByText('에피소드 · 미디어 편집'));
  expect(onSummaryClick).toHaveBeenCalledTimes(1);
  expect(container.querySelector('details')).not.toHaveAttribute('open');
});
