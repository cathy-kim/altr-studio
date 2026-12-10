import { t } from './i18n/index.ts';
import type { ImageRequest } from './hosted-images.ts';

export interface ImageTarget { nodeId: string; replaceId?: string }
export interface ApprovedImage {
  context: string;
  input: ImageRequest;
  price: number;
  draft: string;
  target?: ImageTarget;
}

function storageKey(conversationId?: string) {
  return 'opencharacter:approved-images:' + JSON.stringify(conversationId ?? null);
}

export function approvedImages(conversationId?: string): ApprovedImage[] {
  return JSON.parse(localStorage.getItem(storageKey(conversationId)) ?? '[]');
}

export function saveApproval(order: ApprovedImage) {
  const orders = approvedImages(order.input.conversationId);
  const previous = orders.find(item => item.context === order.context);
  if (previous && previous.input.idempotencyKey !== order.input.idempotencyKey) throw new Error(t('screenShell.pendingImage'));
  if (!previous) localStorage.setItem(storageKey(order.input.conversationId), JSON.stringify([...orders, order]));
}

export function forgetApproval(input: ImageRequest) {
  const key = storageKey(input.conversationId);
  const remaining = approvedImages(input.conversationId).filter(item => item.input.idempotencyKey !== input.idempotencyKey);
  localStorage.setItem(key, JSON.stringify(remaining));
}
