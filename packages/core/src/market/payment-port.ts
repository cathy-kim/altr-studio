import type { Money } from './currency.ts';
import type { Krw } from './currency.ts';

export type CheckoutRequest =
  /** withdrawalAck: 결제 전에 청약철회 제한 고지를 확인했다는 표시. 1회 구매에만 있다. */
  | { kind: 'once'; pluginId: string; coupon?: string; expected?: Money; expectedKrw?: number; withdrawalAck?: true }
  | { kind: 'topup'; krw: Krw }
  | { kind: 'topup'; credits: number; expected: Money };
export interface CheckoutSession { sessionId: string; url: string }
export interface PaymentEvent { id: string; type: string; payload: unknown }
export type WebhookStatus = 'received' | 'processed' | 'deferred' | 'rejected';
export interface WebhookInboxRecord {
  eventId: string;
  status: WebhookStatus;
  eventType: string;
  resourceId: string;
  receivedAt: number;
  processedAt?: number;
  payloadRef?: { eventId: string; eventType: string; resourceId: string };
}
export interface PaymentProviderRate { pluginId: string; tool: string; rateKrw: Krw; capKrw?: Krw }
export interface PaymentProvider<Resource = PaymentEvent | null> {
  createCheckout(request: CheckoutRequest, idempotencyKey: string): Promise<CheckoutSession>;
  verifyWebhook(rawBody: string, signature: string, now: number): Promise<PaymentEvent>;
  lookupEvent?(eventId: string): Promise<PaymentEvent | null>;
  lookupResource(resourceId: string): Promise<Resource>;
}
