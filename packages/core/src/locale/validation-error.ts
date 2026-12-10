// zod 검증 오류를 문구로 옮긴다. 이 모듈을 가져오면 zod 전역 설정(customError)이 걸린다.
// zod 로 검사하고 이슈를 validationMessage 로 옮기는 모듈은 validationMessage 를 여기서 가져와 설정이 먼저 걸리게 한다.
import { z, ZodError } from 'zod';
import ko from './messages/validation.ko.ts';
import { validationMessage } from './messages/validation.ts';

export { validationMessage };

// zod 4 는 enum·literal 이 비었을 때도 invalid_value 라서 값 없음과 잘못된 값을 이슈만으로 가를 수 없다.
// 원본 이슈에는 input 이 있으므로 비었을 때만 "필수" 문구를 메시지로 심고, validationMessage 의 custom 표가 required 로 되돌린다.
z.config({ customError: issue => (issue.code === 'invalid_value' && issue.input === undefined ? ko.required : undefined) });

export function validationErrorText(error: unknown): string | undefined {
  if (!(error instanceof ZodError)) return undefined;
  return error.issues.map(issue => {
    const path = issue.path.join('.');
    const message = validationMessage(issue);
    return path ? path + ': ' + message : message;
  }).join('\n');
}
