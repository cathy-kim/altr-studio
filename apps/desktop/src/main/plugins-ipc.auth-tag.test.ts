import { describe, expect, test } from 'vitest';
import { ConnectorError } from '@opencharacter/core/studio';
import { tagAuthError } from './plugins-ipc.ts';

describe('tagAuthError', () => {
  test('인증 오류는 문구 끝에 [auth] 를 붙여 다시 던진다', () => {
    expect(() => tagAuthError(new ConnectorError('auth', '다시 연결해 주세요'))).toThrow('다시 연결해 주세요 [auth]');
  });
  test('다른 오류는 그대로 던진다', () => {
    const error = new ConnectorError('network', '네트워크');
    expect(() => tagAuthError(error)).toThrow(error);
    expect(() => tagAuthError('x')).toThrow();
  });
});
