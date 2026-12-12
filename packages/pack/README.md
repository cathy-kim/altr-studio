# @brnd-corp/altr-pack

ALTR 팩 포맷(`pack.json`·`.ocpack`)을 읽고 검사하고, 매니페스트 서명을 검증하는 SDK다. 라이선스는 Apache-2.0(`LICENSE`).
Node 표준과 순수 의존(`zod`·`fflate`)만 쓰고 Node 내장 모듈을 import 하지 않아 브라우저에서도 돈다.

- `PackManifestSchema`·`CharacterSchema` 등: 팩 스키마(zod)와 타입.
- `readOcpack(zip, hash)`: `.ocpack` 을 한도·경로 검사 → `files` 해시 대조 → `signature` 제거 순서로 푼다. `parsePackJson` 은 `pack.json` 만 읽는다.
- `readZip`·`canonicalJson`·`signingPayload`·`hashFiles`: zip 읽기와 서명 대상 바이트(서명 칸을 뺀 정규 JSON).
- `verifyManifestSignature(manifest, keys, verify)`: ed25519 서명 검증. 믿을 공개 키 목록과 검증 함수는 부르는 쪽이 넘긴다.
- `imageInfo`·`assetInfo`: 그림·소리 파일 머리만 읽어 형식과 크기를 알아낸다.
- `LOCALES`·`MARKETS`(`@brnd-corp/altr-pack/languages`): 팩이 받는 언어·시장 목록.

이 패키지에 없는 것: `.ocpack` 만들기(`buildOcpack`·`deterministicZip`), 서명 발급·키 보관·운영 키 고정. 앞의 것은 `@opencharacter/core`, 뒤의 것은 서버·데스크톱 앱에 있다.

## 문구

사람이 읽을 문구는 갖지 않는다. 오류와 검사 결과는 키(`PackMessageKey`)와 값으로 나오고, 번역은 `@brnd-corp/altr-pack/messages` 의 `setPackMessages` 로 끼운다(앱 시작 때 한 번, 패키지 진입점에는 없다).
끼우지 않으면 키를 그대로 보인다(`hashMismatch`, `tooManyEntriesMaximum {"count":3,"entries":2}`). `ArchiveError.key`·`PackMessageError.key` 로 키를 바로 읽을 수도 있다.

```ts
import { readOcpack } from '@brnd-corp/altr-pack';
import { setPackMessages } from '@brnd-corp/altr-pack/messages';

setPackMessages({ message: (key, params) => myTranslate(key, params), issue: (issue) => issue.message });
const read = await readOcpack(bytes, async (b) => `sha256-${base64(await crypto.subtle.digest('SHA-256', b))}`);
```

## 경계

원본 리포의 아키텍처 테스트가 이 패키지 소스가 `@opencharacter/*` 나 패키지 밖 파일, 허용하지 않은 의존(`zod`·`fflate` 밖)을 import 하면 실패시킨다.

## 설치

```bash
npm install @brnd-corp/altr-pack
```

ESM 전용이고 Node 22 이상이다. 꾸러미에는 `dist`(빌드한 `.js`·`.d.ts`)와 `LICENSE`·`README.md` 만 들어 있다.
원본 리포에서는 `private: true` 로 실수 배포를 막고, 공개 리포로 내보낼 때만 그 표식을 지운다. 배포는 `pnpm publish` 로만 한다.
