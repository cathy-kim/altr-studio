// zod 없이 쓰는 검증 문구. 렌더러도 메인이 보낸 이슈를 이 함수로 옮긴다(zod 값은 import 하지 않는다).
// zod 전역 설정(customError)과 ZodError 를 받는 validationErrorText 는 ../validation-error.ts 에 있다.
import type { ZodIssue } from 'zod';
import { getLocale, registerMessages, t } from '../runtime.ts';
import ko from './validation.ko.ts';
import en from './validation.en.ts';
import ja from './validation.ja.ts';
import zhCN from './validation.zh-CN.ts';
import zhTW from './validation.zh-TW.ts';

registerMessages('validation', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });

const custom = new Map(Object.entries(ko).map(([key, message]) => [message, key]));

export function validationMessage(issue: ZodIssue, locale = getLocale()): string {
  const key = custom.get(issue.message);
  if (key) return t('validation.' + key, {}, locale);
  switch (issue.code) {
    case 'invalid_type': {
      // zod 4 는 received 를 이슈에 담지 않고 기본 메시지("... received X")에만 적는다.
      const received = /received (\w+)/.exec(issue.message)?.[1] ?? 'unknown';
      return received === 'undefined'
        ? t('validation.required', {}, locale)
        : t('validation.invalid_type', { expected: issue.expected, received }, locale);
    }
    case 'invalid_value': return issue.values.length === 1
      ? t('validation.invalid_literal', { expected: String(issue.values[0]) }, locale)
      : t('validation.invalid_enum_value', { options: issue.values.map(String).join(', ') }, locale);
    case 'too_small': return t('validation.too_small', { minimum: String(issue.minimum) }, locale);
    case 'too_big': return t('validation.too_big', { maximum: String(issue.maximum) }, locale);
    case 'invalid_key':
    case 'invalid_format': return t('validation.invalid_string', {}, locale);
    // 직접 만든 custom 이슈(표에 없는 문구)는 구체 문구가 정보라서 원문 그대로 보인다.
    case 'custom': return issue.message;
    default: return t('validation.invalid', {}, locale);
  }
}
