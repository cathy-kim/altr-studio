import { describe, expect, test } from 'vitest';
import { marketHttpError } from './plugin-market.ts';

describe('marketHttpError', () => {
  test('서버가 준 사유를 상태 숫자 뒤에 붙인다', async () => {
    const response = new Response(JSON.stringify({ error: { code: 'adult_verification_required', message: '성인 인증이 필요합니다.' } }), { status: 403 });
    expect((await marketHttpError(response)).message).toMatch(/\(HTTP 403: 성인 인증이 필요합니다\.\)$/u);
  });

  test('본문이 JSON 이 아니면 예전처럼 숫자만 둔다', async () => {
    expect((await marketHttpError(new Response('<html>', { status: 403 }))).message).toMatch(/\(HTTP 403\)$/u);
  });

  test('응답 본문은 그대로 다시 읽을 수 있다', async () => {
    const response = new Response(JSON.stringify({ error: { code: 'x', message: 'y' } }), { status: 409 });
    await marketHttpError(response);
    expect(await response.json()).toEqual({ error: { code: 'x', message: 'y' } });
  });

  test('본문을 이미 읽은 응답도 숫자만으로 오류를 만든다', async () => {
    const response = new Response(JSON.stringify({ error: { code: 'x', message: 'y' } }), { status: 403 });
    await response.json();
    expect((await marketHttpError(response)).message).toMatch(/\(HTTP 403\)$/u);
  });
});
