import { expect, test } from 'vitest';
import { errorText } from './labels.ts';

test('errorText 는 IPC 접두어를 오류 이름과 상관없이 뗀다', () => {
  expect(errorText(new Error("Error invoking remote method 'opencharacter:plugins': ConnectorError: 요청이 실패했습니다 (HTTP 400)"))).toBe('요청이 실패했습니다 (HTTP 400)');
  expect(errorText(new Error("Error invoking remote method 'opencharacter:plugins': Error: 끊지 못했습니다"))).toBe('끊지 못했습니다');
  expect(errorText(new Error('그냥 오류'))).toBe('그냥 오류');
});
