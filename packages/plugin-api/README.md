# @brnd-corp/altr-plugin-api

ALTR Studio 플러그인 계약이다. 라이선스는 Apache-2.0(`LICENSE`). 외부 플러그인 작가가 앱(AGPL) 코드 없이 이 계약만 가져다 쓸 수 있게 따로 둔다.
의존은 `zod` 와 `@brnd-corp/altr-pack` 뿐이다.

- `PluginManifestSchema`·`parseManifest(raw, { origin })`: `plugin.json` 스키마와 검사. 내장 명령·내장 ID 는 `bundled` 만 쓴다.
- `PluginManifest`·`PluginPermissions`·`PluginPrice`·`TrustLevel` 등 계약 타입.
- `computeTrust`·`installPolicy`: 파일 해시·서명으로 신뢰 단계(`builtin`·`verified`·`local-unsigned`)를 정하고, 그 단계에서 막을 기능을 고른다. 서명 검증은 `@brnd-corp/altr-pack` 의 `verifyManifestSignature` 를 쓴다.
- `packCommand`·`RESERVED_COMMANDS`: 팩 ID 로 대화 명령 이름을 만든다.
- `PAGE_TOKENS`·`pageTokenCss`: 앱이 플러그인 화면 `:root` 에 넣어 주는 CSS 변수 이름 계약. 이름은 뒤에 더하기만 한다(`page-tokens.contract.json` 과 테스트가 막는다).

플러그인 실행 API(`PluginApi`)·권한 검사·`.ocplugin` 읽기는 앱 엔진·마켓과 얽혀 있어 아직 `@opencharacter/core` 에 있다.

원본 리포의 아키텍처 테스트가 이 패키지 소스가 `@opencharacter/*`·패키지 밖 파일·허용하지 않은 의존을 import 하면 실패시킨다.

## 설치

```bash
npm install @brnd-corp/altr-plugin-api
```

ESM 전용이고 Node 22 이상이다. 꾸러미에는 `dist`(빌드한 `.js`·`.d.ts`)와 `LICENSE`·`README.md` 만 들어 있다.
원본 리포에서는 `private: true` 로 실수 배포를 막고, 공개 리포로 내보낼 때만 그 표식을 지운다. 배포는 `pnpm publish` 로만 한다.
