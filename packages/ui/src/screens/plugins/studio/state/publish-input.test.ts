import { expect, test } from 'vitest';
import { EMPTY_PUBLISH, validatePublish, type PublishInput } from './publish-input.ts';

const base: PublishInput = { ...EMPTY_PUBLISH, title: 'My work', genres: ['romance'], consent: true };

test('price field starts empty and the form starts free and private', () => {
  expect(EMPTY_PUBLISH).toMatchObject({ price: '', priceMode: 'free', visibility: 'private', rating: 'all', genres: [], consent: false });
});

test('a free private work is valid without a price', () => {
  const r = validatePublish(base);
  expect(r).toEqual({ ok: true, value: { title: 'My work', listing: { visibility: 'private' }, price: { mode: 'free' }, rating: 'all', genres: ['romance'], sellerSteps: false } });
});

test('a paid public work needs a whole positive price and opens seller steps', () => {
  const r = validatePublish({ ...base, visibility: 'public', priceMode: 'once', price: '2,500', currency: 'KRW', rating: '15', tagline: ' short ' });
  expect(r).toEqual({ ok: true, value: {
    title: 'My work', listing: { visibility: 'public', description: 'short' },
    price: { mode: 'once', prices: { KRW: 2500 } }, rating: '15', genres: ['romance'], sellerSteps: true,
  } });
});

test('missing title, consent and price are reported together', () => {
  const r = validatePublish({ ...EMPTY_PUBLISH, title: '  ', visibility: 'public', priceMode: 'once' });
  expect(r).toEqual({ ok: false, errors: { title: 'required', genres: 'required', consent: 'required', price: 'required' } });
});

test('bad prices are rejected', () => {
  for (const price of ['0', '-5', '1.5', 'abc', '100000000']) {
    const r = validatePublish({ ...base, visibility: 'public', priceMode: 'once', price });
    expect(r.ok, price).toBe(false);
  }
});

test('a paid work cannot be private', () => {
  const r = validatePublish({ ...base, priceMode: 'once', price: '1000' });
  expect(r).toEqual({ ok: false, errors: { visibility: 'paid-private' } });
});

test('a long tagline is rejected', () => {
  const r = validatePublish({ ...base, tagline: 'x'.repeat(2001) });
  expect(r).toEqual({ ok: false, errors: { tagline: 'too-long' } });
});

test('genres are required: 1 to 2 picks, no repeats', () => {
  expect(validatePublish({ ...base, genres: [] })).toEqual({ ok: false, errors: { genres: 'required' } });
  expect(validatePublish({ ...base, genres: ['romance', 'rofan', 'bl'] })).toEqual({ ok: false, errors: { genres: 'required' } });
  expect(validatePublish({ ...base, genres: ['romance', 'romance'] })).toEqual({ ok: false, errors: { genres: 'required' } });
  const two = validatePublish({ ...base, genres: ['romance', 'rofan'] });
  expect(two.ok && two.value.genres).toEqual(['romance', 'rofan']);
});
