# @brnd-corp/altr-world-format

ALTR World 세계 문서 형식(`segye.world/1`, `world.json` 하나)의 타입·상한·검사기·정규화 해시와 Studio story 팩 변환기다.
라이선스는 Apache-2.0(`LICENSE`). 바깥 의존이 없고 Node 내장 모듈을 import 하지 않아 브라우저에서도 돈다(해시는 `globalThis.crypto.subtle`).
형식 규칙을 사람이 읽을 글은 `docs/world-format-spec`(CC BY 4.0)에 있다.

- `validateWorld(input, { prev })`: 객체 또는 JSON 문자열을 검사한다. 통과하면 `{ ok: true, world, bytes }`(정규화한 새 문서), 아니면 `{ ok: false, errors: [{ path, code, message }] }`.
  `prev`(지난번에 저장한 문서)를 주면 그 엔진 키 표(`flow.keys`)를 바꾸거나 뺀 것을 거절한다.
- `assignEngineKeys(world, prev)`·`withEngineKeys(world, prev)`: 이미 나눠 준 키를 지키며 새 에피소드·인물에 엔진 키를 매긴다. `withEngineKeys` 는 흐름 칸이나 저장된 표가 있는 세계에만 표를 싣는다.
- `storyPackToWorld(pack, options)`: story 팩(인물·로어·회차·갈림 엔딩·변수·관계·아이템)을 `world.json` 으로 옮기고 옮긴·자른·버린·채운 칸 보고서를 함께 돌려준다.
- `normalizeText`·`hasUrl`·`canonicalJson`·`worldHash`: 글 정규화, 주소 판정, 키 정렬 JSON, 내용 해시(sha256).
- `WORLD_LIMITS`·`FLOW_LIMITS`·`PLAY_LIMITS` 등: 상한과 허용 목록.

```ts
import { storyPackToWorld, validateWorld, worldHash } from '@brnd-corp/altr-world-format';

const { world, report, validation } = storyPackToWorld(pack);
if (!validation.ok) console.log(validation.errors);
const checked = validateWorld(world, { prev: saved });
const hash = checked.ok ? await worldHash(checked.world) : null;
```

## 설치

npm 에는 아직 내지 않는다(준비 중). 배포를 따로 승인받기 전까지 공개 리포에서도 `private: true` 로 남는다.
빌드와 꾸러미 준비는 되어 있다: `pnpm run build` 가 `dist`(ESM `.js`·`.d.ts`)를 만들고, 꾸러미에는 `dist`·`LICENSE`·`NOTICE`·`README.md` 만 들어간다.
배포를 열 때는 package.json 의 `publishConfig` 에 `"access": "public"` 을 넣는다(그러면 공개 리포로 내보낼 때 `private` 이 빠지고 `packages:check` 대상이 된다).

## 문구

`errors[].message` 는 `describeError(code, detail)` 가 짓는 한국어 설명이다. 화면에서 다른 언어로 보일 때는 `path`·`code` 로 번역한다.

## 저작권

Copyright 2026 BRND Creative Inc. Apache License 2.0(`LICENSE`, `NOTICE`).

## 서버와 같은 판정

판정은 ALTR World 서버 검사기와 같아야 한다. 원본 리포의 대조 시험(`src/parity.test.ts`)이 고정 예제(`src/fixtures/cases.ts`)를 두 검사기에 넣어
통과 여부·오류 경로/코드·정규화 결과·해시·상한 값을 견준다. 서버 리포는 비공개라 `ALTR_WORLD_REPO` 가 있을 때만 돌고, 없으면 건너뛴다.

## 경계

`src/boundary.test.ts` 가 이 폴더 밖 경로·패키지·Node 내장 import 와 내부 서비스 도메인 문자열을 막고, 원본 리포의 아키텍처 테스트가 공개 패키지 가드로 한 번 더 본다.

## Studio 에서 쓰는 곳

- 화면: Studio 작품 화면의 내보내기 메뉴 "ALTR World 게임(world.json)" 이 세계관 탭의 World 게임 편집기(`packages/ui/src/screens/plugins/studio/world/game`)를 연다.
  처음 문서는 `storyPackToWorld` 결과이되 변환기가 팩 등급으로 채운 `tier` 는 지워 작가가 직접 고르게 한다. 고칠 때마다 `validateWorld` 로 다시 검사한다.
- 데스크톱: `exportFile(id, 'world', doc)` 이 화면 문서, 없으면 팩의 `world/world.json` 초안,
  그것도 없으면 변환 결과를 다시 검사하고, 등급을 고르지 않았거나(`tier_required`) 오류가 있으면 바이트 없이 거절한다. 내보낸 바이트는 정규화한 문서의 JSON 이다(`bytes` 와 같은 길이).
- 경계: 내보내기 쪽 경계 테스트가 이 패키지와 World 게임 편집기, 데스크톱 내보내기 코드가 Story 엔진·채팅·앱 조립·World 창에 닿거나 내부 주소를 적으면 막는다.
