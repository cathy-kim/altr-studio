// @brnd-corp/altr-pack 은 문구 키만 낸다. core 가 불릴 때 그 키를 엔진 문구(engineMessages)와 검증 문구(validationMessage)로 옮기도록 끼운다.
// @brnd-corp/altr-pack 의 문구를 내는 함수(readZip·readOcpack·parsePackJson·canonicalJson)를 core 안에서 쓰는 모듈은 이 파일을 거쳐 가져온다.
import { setPackMessages } from '@brnd-corp/altr-pack/messages';
import { engineMessages } from '../locale/messages/engineMessages.ts';
// validation-error.ts 가 아니라 문구 모듈에서 가져온다: 렌더러가 zod 를 값으로 끌고 오지 않게(데스크톱 번들 경계 시험이 막는다).
import { validationMessage } from '../locale/messages/validation.ts';

setPackMessages({ message: (key, params) => engineMessages(key, params), issue: (issue) => validationMessage(issue) });
