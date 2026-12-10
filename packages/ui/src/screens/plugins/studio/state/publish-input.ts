import { MAX_PACK_GENRES, type Currency, type PackGenre, type PluginPrice } from '@opencharacter/core/studio';

export type Visibility = 'private' | 'unlisted' | 'public';
export type Rating = 'all' | '15' | '19';
export interface PublishInput {
  readonly title: string;
  readonly tagline: string;
  readonly visibility: Visibility;
  readonly priceMode: 'free' | 'once';
  /** Raw text from the price field; starts empty. */
  readonly price: string;
  readonly currency: Currency;
  readonly rating: Rating;
  /** Genres from the fixed list (Story genre chips), 1 to 2. A work that already has genres starts with them picked. */
  readonly genres: readonly PackGenre[];
  /** Source and license consent. */
  readonly consent: boolean;
}
export type PublishField = 'title' | 'tagline' | 'price' | 'visibility' | 'genres' | 'consent';
export type PublishError = 'required' | 'too-long' | 'invalid-price' | 'paid-private';
export interface PublishValue {
  readonly title: string;
  readonly listing: { readonly visibility: Visibility; readonly description?: string };
  readonly price: PluginPrice;
  readonly rating: Rating;
  /** Saved to the pack (manifest.genres) before the bundle goes to the market. */
  readonly genres: PackGenre[];
  /** First paid publish goes through seller step-up and payout account steps. */
  readonly sellerSteps: boolean;
}
export type PublishResult =
  | { readonly ok: true; readonly value: PublishValue }
  | { readonly ok: false; readonly errors: Partial<Record<PublishField, PublishError>> };

export const EMPTY_PUBLISH: PublishInput = { title: '', tagline: '', visibility: 'private', priceMode: 'free', price: '', currency: 'KRW', rating: 'all', genres: [], consent: false };

const MAX_DESCRIPTION = 2000;
const MAX_PRICE = 99_999_999;

function parsePrice(raw: string): number | PublishError {
  const text = raw.replace(/,/g, '').trim();
  if (text === '') return 'required';
  if (!/^\d+$/.test(text)) return 'invalid-price';
  const n = Number(text);
  return n >= 1 && n <= MAX_PRICE ? n : 'invalid-price';
}

/** Checks the publish modal input against the market manifest rules (listing, price, rating, genres). */
export function validatePublish(input: PublishInput): PublishResult {
  const errors: Partial<Record<PublishField, PublishError>> = {};
  const title = input.title.trim();
  const description = input.tagline.trim();
  if (!title) errors.title = 'required';
  if (description.length > MAX_DESCRIPTION) errors.tagline = 'too-long';
  if (input.genres.length < 1 || input.genres.length > MAX_PACK_GENRES || new Set(input.genres).size !== input.genres.length) errors.genres = 'required';
  if (!input.consent) errors.consent = 'required';
  const paid = input.priceMode === 'once';
  const amount = paid ? parsePrice(input.price) : 0;
  if (typeof amount === 'string') errors.price = amount;
  if (paid && input.visibility === 'private') errors.visibility = 'paid-private';
  if (Object.keys(errors).length > 0 || typeof amount === 'string') return { ok: false, errors };
  const price: PluginPrice = paid ? { mode: 'once', prices: { [input.currency]: amount } } : { mode: 'free' };
  return { ok: true, value: {
    title,
    listing: description ? { visibility: input.visibility, description } : { visibility: input.visibility },
    price, rating: input.rating, genres: [...input.genres], sellerSteps: paid,
  } };
}
