export interface ImageStatus {
  balance: number;
  price: number;
  adultVerified: boolean;
  adultEnabled: boolean;
}

export interface ImageRequest {
  projectId?: string;
  conversationId?: string;
  prompt: string;
  adult: boolean;
  pluginId?: string;
  idempotencyKey: string;
  readOnly?: true;
}

export interface GeneratedImage extends ImageRequest {
  image: string;
  price: number;
}

export interface HostedImages {
  status(): Promise<ImageStatus>;
  preference(adultEnabled: boolean): Promise<ImageStatus>;
  /** Stripe Identity 성인 인증을 시작하고 인증 화면 주소(https://verify.stripe.com/...)를 돌려준다. */
  verifyAdult?(): Promise<string>;
  generate(input: ImageRequest): Promise<{ image: string; balance: number } | { error: string; status: number; billing?: 'refunded' | 'not_charged' }>;
}
