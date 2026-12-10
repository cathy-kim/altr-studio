import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import type { ReactElement } from 'react';
import { ProductSlotsContext, type SaleSlots } from '../../../../product-slots.tsx';
import { EMPTY_PUBLISH, type PublishValue } from '../state/publish-input.ts';
import { PublishModal, type PublishCheck } from './PublishModal.tsx';

// 유료 판매 조각(본 앱이 끼운다)의 가짜. 판매자 인증·정산 단계만 본다.
const SALE: SaleSlots = {
  quoteOnce: () => ({ gross: 0, platform: 0, creator: 0, royalty: 0 }),
  creditTurnEstimate: () => ({ platform: 0, creator: 0, creatorMilli: 0 }),
  MILLIWON_PER_KRW: 1000,
  SellerStepUp: ({ onDone, onCancel }) => <div data-testid="seller">
    <button type="button" onClick={onDone}>verify done</button><button type="button" onClick={onCancel}>verify cancel</button>
  </div>,
  PayoutConnect: () => <div data-testid="payout" />,
  WorkRevenue: () => null, SalesSummary: () => null, SalesPayouts: () => null,
};
const renderPaid = (ui: ReactElement) => render(<ProductSlotsContext.Provider value={{ sale: SALE }}>{ui}</ProductSlotsContext.Provider>);

afterEach(() => { setLocale('ko'); });

const sel = (name: string) => document.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const pick = (group: string, value: string) => document.querySelector<HTMLElement>('[data-studio="' + group + '"] [data-value="' + value + '"]')!;
const checks: PublishCheck[] = [
  { id: 'cover', label: 'cover ok', ok: true },
  { id: 'preview', label: 'previewed', ok: false, preview: true },
];
const handlers = () => ({ onPublish: vi.fn(async (_value: PublishValue) => ({})), onCopyLink: vi.fn(), onOpenPreview: vi.fn(), onInvite: vi.fn(), onClose: vi.fn() });

test('starts with nothing approved: empty price, unchecked consent, and no publish without consent', async () => {
  setLocale('en');
  const h = handlers();
  renderPaid(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: [] }} live={false} checks={checks} {...h} />);
  expect(sel('publish-consent')).not.toBeChecked();
  await userEvent.click(pick('publish-sale', 'once'));
  expect(sel('publish-price')).toHaveValue('');
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).not.toHaveBeenCalled();
  expect(sel('publish-consent')).toHaveAttribute('aria-invalid', 'true');
  expect(sel('publish-price')).toHaveAttribute('aria-invalid', 'true');
  expect(sel('publish-genres')).toHaveAttribute('aria-invalid', 'true');
  assertNoHangul(screen.getByRole('dialog').querySelector('.oc-sv5m__head')!, 'en');
});

test('free publish maps scope, rating and tagline onto the listing and shows the done screen', async () => {
  setLocale('en');
  const h = handlers();
  h.onPublish.mockResolvedValue({ link: 'https://example.test/p/w' });
  render(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'] }} live={false} checks={checks} {...h} />);
  await userEvent.type(sel('publish-tagline')!, 'One line');
  await userEvent.click(pick('publish-scope', 'unlisted'));
  expect(pick('publish-scope', 'unlisted')).toHaveAttribute('aria-checked', 'true');
  await userEvent.click(pick('publish-age', '15'));
  await userEvent.click(sel('publish-consent')!);
  expect(sel('publish-submit')).toHaveTextContent('Publish');
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).toHaveBeenCalledWith({ title: 'Work', listing: { visibility: 'unlisted', description: 'One line' }, price: { mode: 'free' }, rating: '15', genres: ['romance'], sellerSteps: false });
  expect(await screen.findByText('Work')).toBeInTheDocument();
  expect(sel('publish-done')).toBeInTheDocument();
  await userEvent.click(sel('publish-copy-link')!);
  expect(h.onCopyLink).toHaveBeenCalledWith('https://example.test/p/w');
  await userEvent.click(screen.getByRole('button', { name: /invite/i }));
  expect(h.onInvite).toHaveBeenCalledOnce();
});

test('a first paid publish goes through seller verification and the payout step before done', async () => {
  const h = handlers();
  h.onPublish.mockRejectedValueOnce(new Error('step_up_required')).mockResolvedValueOnce({});
  renderPaid(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'] }} live={false} checks={checks} {...h} />);
  await userEvent.click(pick('publish-scope', 'public'));
  await userEvent.click(pick('publish-sale', 'once'));
  await userEvent.type(sel('publish-price')!, '2000');
  await userEvent.click(sel('publish-consent')!);
  await userEvent.click(sel('publish-submit')!);
  expect(await screen.findByTestId('seller')).toBeInTheDocument();
  expect(sel('publish-step')).toHaveAttribute('data-step', 'seller');
  await userEvent.click(screen.getByText('verify done'));
  expect(h.onPublish).toHaveBeenCalledTimes(2);
  expect(h.onPublish).toHaveBeenLastCalledWith({ title: 'Work', listing: { visibility: 'public' }, price: { mode: 'once', prices: { KRW: 2000 } }, rating: 'all', genres: ['romance'], sellerSteps: true });
  expect(await screen.findByTestId('payout')).toBeInTheDocument();
  await userEvent.click(sel('publish-next')!);
  expect(sel('publish-done')).toBeInTheDocument();
});

test('cancelling seller verification returns to the form without publishing again', async () => {
  const h = handlers();
  h.onPublish.mockRejectedValueOnce(new Error('step_up_required'));
  renderPaid(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'], visibility: 'public', priceMode: 'once', price: '1000', consent: true }} live={false} checks={checks} {...h} />);
  await userEvent.click(sel('publish-submit')!);
  await userEvent.click(await screen.findByText('verify cancel'));
  expect(sel('publish-step')).toHaveAttribute('data-step', 'form');
  expect(h.onPublish).toHaveBeenCalledOnce();
});

test('paid private is refused, a 19 rating needs the adult consent, and server errors stay on the form', async () => {
  const h = handlers();
  h.onPublish.mockRejectedValueOnce(new Error('server down'));
  renderPaid(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'], priceMode: 'once', price: '1000', consent: true }} live={false} checks={checks} {...h} />);
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).not.toHaveBeenCalled();
  await userEvent.click(pick('publish-scope', 'public'));
  await userEvent.click(pick('publish-age', '19'));
  expect(sel('publish-adult-consent')).not.toBeChecked();
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).not.toHaveBeenCalled();
  expect(sel('publish-adult-consent')).toHaveAttribute('aria-invalid', 'true');
  await userEvent.click(sel('publish-adult-consent')!);
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).toHaveBeenCalledOnce();
  expect(await screen.findByRole('alert')).toHaveTextContent('server down');
  expect(sel('publish-step')).toHaveAttribute('data-step', 'form');
});

test('without the paid sale part (open-source Studio) it publishes free only: no sale choice, no adults-only rating', async () => {
  setLocale('en');
  const h = handlers();
  render(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'], priceMode: 'once', price: '1000', rating: '19' }} live={false} checks={checks} {...h} />);
  expect(sel('publish-sale')).toBeNull();
  expect(sel('publish-price')).toBeNull();
  expect(pick('publish-age', 'all')).toHaveAttribute('aria-checked', 'true');
  expect(document.querySelector('[data-studio="publish-age"] [data-value="19"]')).toBeNull();
  await userEvent.click(pick('publish-scope', 'public'));
  await userEvent.click(sel('publish-consent')!);
  expect(sel('publish-submit')).toHaveTextContent('Publish');
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).toHaveBeenCalledWith({ title: 'Work', listing: { visibility: 'public' }, price: { mode: 'free' }, rating: 'all', genres: ['romance'], sellerSteps: false });
  expect(await screen.findByText('Work')).toBeInTheDocument();
  expect(sel('publish-done')).toBeInTheDocument();
  expect(screen.queryByTestId('payout')).toBeNull();
});

test('an update says so, and the unfinished preview check opens the preview tab', async () => {
  setLocale('en');
  const h = handlers();
  render(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'] }} live checks={checks} {...h} />);
  expect(sel('publish-submit')).toHaveTextContent('Publish update');
  await userEvent.click(screen.getByRole('button', { name: 'Open preview' }));
  expect(h.onClose).toHaveBeenCalledOnce();
  expect(h.onOpenPreview).toHaveBeenCalledOnce();
});

test('on a remote client publishing is denied and nothing is sent', async () => {
  const h = handlers();
  render(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['romance'], consent: true }} live={false} checks={checks} remote {...h} />);
  expect(sel('remote-denied')).toBeInTheDocument();
  expect(sel('publish-submit')).toBeNull();
  expect(h.onPublish).not.toHaveBeenCalled();
});

test('genre is required: 1 to 2 from the fixed list, the third waits, and the picks are published', async () => {
  setLocale('en');
  const h = handlers();
  render(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', consent: true }} live={false} checks={checks} {...h} />);
  const genres = sel('publish-genres')!;
  expect(genres.querySelectorAll('button')).toHaveLength(13);
  expect(pick('publish-genres', 'rofan')).toHaveTextContent('Romance fantasy');
  expect(sel('publish-genre-hint')).toHaveTextContent('Pick 1 or 2');
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).not.toHaveBeenCalled();
  expect(genres).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('Pick at least one genre');
  await userEvent.click(pick('publish-genres', 'romance'));
  expect(genres).not.toHaveAttribute('aria-invalid');
  await userEvent.click(pick('publish-genres', 'rofan'));
  expect(pick('publish-genres', 'romance')).toHaveAttribute('aria-pressed', 'true');
  expect(pick('publish-genres', 'bl')).toBeDisabled();
  await userEvent.click(pick('publish-genres', 'romance'));
  expect(pick('publish-genres', 'bl')).toBeEnabled();
  await userEvent.click(pick('publish-genres', 'bl'));
  await userEvent.click(sel('publish-submit')!);
  expect(h.onPublish).toHaveBeenCalledWith(expect.objectContaining({ genres: ['rofan', 'bl'] }));
});

test('a work that already has genres starts with them picked, in every language', async () => {
  for (const [locale, label] of [['ko', '로판'], ['ja', 'ロマンスファンタジー'], ['zh-CN', '浪漫奇幻'], ['zh-TW', '浪漫奇幻'], ['en', 'Romance fantasy']] as const) {
    setLocale(locale);
    const h = handlers();
    const view = render(<PublishModal initial={{ ...EMPTY_PUBLISH, title: 'Work', genres: ['rofan'], consent: true }} live checks={checks} {...h} />);
    expect(pick('publish-genres', 'rofan')).toHaveAttribute('aria-pressed', 'true');
    expect(pick('publish-genres', 'rofan')).toHaveTextContent(label);
    expect(pick('publish-genres', 'romance')).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(sel('publish-submit')!);
    expect(h.onPublish).toHaveBeenCalledWith(expect.objectContaining({ genres: ['rofan'] }));
    view.unmount();
  }
});
