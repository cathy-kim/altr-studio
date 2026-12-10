import type { BillingAccount, ClaudeModel, ConnectionId, ConnectionStatus, CostClass, PluginKind, PluginPermissions, PluginPrice, Rating, StopReason, TrustLevel } from '@opencharacter/core/studio';
import { formatMoney, priceFor, formatNumber, t, type Currency } from './i18n/index.ts';

export const COST_LABELS: Record<CostClass, string> = {
  get subscription() { return t('screenLabels.subscription'); },
  get external() { return t('screenLabels.externalCost'); },
  get credit() { return t('screenLabels.credits'); },
};
export const STOP_LABELS: Record<StopReason, string> = {
  get completed() { return t('screenLabels.completed'); },
  get aborted() { return t('screenLabels.aborted'); },
  get error() { return t('screenLabels.error'); },
  get max_steps() { return t('screenLabels.steps'); },
  get token_budget() { return t('screenLabels.tokens'); },
  get repeat() { return t('screenLabels.repeat'); },
};
export { formatMoney };

export function costText({ krw, credits }: { krw: number; credits?: number | undefined }): string {
  if (credits === undefined) return formatMoney(krw);
  const quantity = t('money.credits', { count: credits });
  return krw === 0 ? quantity : formatMoney(krw) + ' · ' + quantity;
}

export function toolCostText(cost: CostClass, amount: number): string {
  return cost === 'credit' ? costText({ krw: 0, credits: amount }) : formatMoney(amount);
}

export function billingBalanceText({ balance, unit }: BillingAccount): string {
  if (unit === 'USD') return formatMoney(Math.round(balance * 100), 'USD');
  if (unit === 'JPY') return formatMoney(balance, 'JPY');
  if (unit === '원' || unit === 'KRW') return formatMoney(balance, 'KRW');
  return formatNumber(balance) + ' ' + (unit === '크레딧' ? COST_LABELS.credit : unit);
}

/** Claude Code 모델 별칭의 표시 이름(제품명이라 번역하지 않는다). */
export const CLAUDE_MODEL_LABELS: Record<ClaudeModel, string> = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
/** 고를 수 있는 Claude 모델 별칭. 위 표의 키라서 core 의 ClaudeModel 이 바뀌면 타입 검사가 함께 고치게 한다(UI 는 core 값을 가져오지 않는다). */
export const CLAUDE_MODELS = Object.keys(CLAUDE_MODEL_LABELS) as ClaudeModel[];
export function isClaudeModel(value: unknown): value is ClaudeModel {
  return typeof value === 'string' && (CLAUDE_MODELS as readonly string[]).includes(value);
}

export const PROVIDER_LABELS: Record<ConnectionId, string> = {
  chatgpt: 'ChatGPT', grok: 'Grok', claude: 'Claude', get 'openai-compatible'() { return t('screenLabels.directApi'); },
};

export function connectedProviderLabel(row: ConnectionStatus) {
  return row.id === 'openai-compatible' && row.detail?.startsWith('Gemini') ? 'Gemini' : PROVIDER_LABELS[row.id];
}

export const PROVIDER_ORDER: readonly ConnectionId[] = ['chatgpt', 'grok', 'claude', 'openai-compatible'];
export const GEMINI_DEFAULT_MODEL = 'gemini-3-flash-preview';

export const RATING_LABELS: Record<Rating, string> = {
  get all() { return t('ratings.all'); },
  get '15'() { return t('ratings.15'); },
  get '19'() { return t('ratings.19'); },
};

export function adultAvailability() {
  return t('screenLabels.adultUnavailable', { adult: RATING_LABELS['19'] });
}

export const KIND_LABELS: Record<'character' | 'story', string> = {
  get character() { return t('screenLabels.character'); },
  get story() { return t('screenLabels.story'); },
};

export const PLUGIN_KIND_LABELS: Record<PluginKind, string> = {
  get skill() { return t('screenLabels.skill'); },
  get 'remote-mcp'() { return t('screenLabels.remote'); },
  get 'local-mcp'() { return t('screenLabels.local'); },
  get chat() { return t('screenLabels.chatPlugin'); },
};

export const TRUST_LABELS: Record<TrustLevel, string> = {
  get builtin() { return t('screenLabels.builtin'); },
  get verified() { return t('screenLabels.verified'); },
  get 'local-unsigned'() { return t('screenLabels.unsigned'); },
};

export function pluginPriceText(price: PluginPrice, currency: Currency = 'KRW'): string {
  if (price.mode === 'free') return t('money.free');
  if (price.mode === 'once') {
    const amount = priceFor(price, currency);
    return amount === undefined ? '—' : formatMoney(amount, currency);
  }
  const credits = formatNumber(price.perTurnCredits ?? 0);
  return t('money.perTurn', {count: credits});
}

export function permissionText(permissions: PluginPermissions): string[] {
  const values: string[] = [];
  if (permissions.fs.read.length > 0) values.push(t('screenLabels.readFiles', { value: permissions.fs.read.join(', ') }));
  if (permissions.fs.write.length > 0) values.push(t('screenLabels.writeFiles', { value: permissions.fs.write.join(', ') }));
  if (permissions.net.length > 0) values.push(t('screenLabels.network', { value: permissions.net.join(', ') }));
  if (permissions.accounts.length > 0) values.push(t('screenLabels.accounts', { value: permissions.accounts.join(', ') }));
  values.push(t('screenLabels.costCap', { cost: permissions.cost }));
  if (permissions.adult) values.push(t('screenLabels.adult'));
  return values;
}

const ERROR_CODE_SUFFIX = / \[([a-z_]+)\]$/;
export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Electron IPC 가 붙인 "Error invoking remote method '채널': <이름>Error: " 접두어를 뗀다(ConnectorError 등 이름과 상관없이).
  return message.replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '').replace(ERROR_CODE_SUFFIX, '');
}
/** 데스크톱이 문구 끝에 덧붙인 서버 오류 코드(' [adult_verification_required]'). IPC 를 지나면 오류 종류가 사라져 문구로만 전한다. */
export function errorCode(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message : String(error);
  return ERROR_CODE_SUFFIX.exec(message)?.[1];
}
