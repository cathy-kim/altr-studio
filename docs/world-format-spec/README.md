# segye.world/1 세계 문서 형식

ALTR World 에 올리는 세계 게임 하나를 JSON 문서 하나(`world.json`)로 적는 형식이다.
이 문서는 형식의 규칙을 사람이 읽을 수 있게 적은 것이고, 규칙을 그대로 실행하는 검사기는 Apache-2.0 패키지
`@brnd-corp/altr-world-format`(`packages/world-format`)의 `validateWorld` 다. 둘이 어긋나면 검사기가 맞고 이 문서를 고친다.

이 폴더의 글과 예시는 [CC BY 4.0](LICENSE)(Creative Commons Attribution 4.0 International)으로 공개한다.
출처를 밝히면 상업적 이용을 포함해 공유하고 고쳐 쓸 수 있다. 저작권자는 BRND Creative Inc. 이고, 출처는
"segye.world/1 세계 문서 형식, BRND Creative Inc., CC BY 4.0" 처럼 적는다.

## 한눈에

- 문서 하나에 세계 하나. UTF-8 JSON 객체이고, 직렬화한 크기가 32,768바이트(32KB)를 넘지 않는다.
- `format` 은 항상 `"segye.world/1"` 이다.
- 그림·3D 모델·소리 파일과 그 주소는 받지 않는다. 어느 글 칸에도 `http://`·`https://`·`data:` 주소를 쓸 수 없다.
- 모든 인물은 성인이다(18세 이상, 등급이 general·adult 면 19세 이상).
- 형식에 없는 칸은 거절한다. 칸을 더하려면 형식 버전이 바뀐다.

## 글 칸의 공통 규칙

| 규칙 | 내용 |
|---|---|
| 정규화 | 줄바꿈을 `\n` 으로 맞추고(CRLF·CR → LF) 유니코드 NFC 로 합친 뒤 앞뒤 공백을 지운다. 검사기는 정규화한 값을 돌려준다. |
| 글자 수 | 코드 포인트로 센다(이모지 하나 = 1자). 상한은 정규화한 뒤의 길이다. |
| 필수 칸 | 공백만 있는 글은 빈 글로 본다. |
| 쓸 수 없는 글자 | 줄바꿈·탭을 뺀 제어 문자, 짝 없는 서로게이트. |
| 주소 | 전각 문자를 반각으로 접어(NFKC) 본다. `h t t p s : / /` 처럼 띄어 써도 주소다. `data:` 는 미디어 타입·`,`·`;base64` 가 바로 뒤따를 때만 주소로 보고, 산문 속 `data: 이번 주` 는 통과한다. |

## id

인물·에피소드·결말·상태·세계 엔딩·아이템·역할·페르소나 항목·기억의 id 는 영문 소문자로 시작하는 2~24자이고 소문자·숫자·`_` 만 쓴다(`^[a-z][a-z0-9_]{1,23}$`).
같은 목록 안에서 겹칠 수 없다. 플레이어 역할 id 는 인물 id 와 같은 이름공간이다.

## 최상위 칸

| 칸 | 필수 | 내용 |
|---|---|---|
| `format` | 예 | `"segye.world/1"` |
| `name` | 예 | 세계 이름, 40자 |
| `tagline` | | 한 줄 소개, 120자 |
| `lang` | 예 | `ko`·`en`·`ja` |
| `lore` | | 세계 설정 글, 4,000자 |
| `npcs` | 예 | 인물 1~6명 |
| `episodes` | | 에피소드 0~8개 |
| `base` | | 빌려 쓸 기본 세계 그림: `deungbul`·`seoripo`·`neon` |
| `acts` | | 플레이어 행동 메뉴 0~5개 |
| `sky` | | 시간·계절·날씨 |
| `tier` | | 이용 등급 `teen`·`general`·`adult`. 없으면 `teen` 과 같이 다룬다. |
| `states`·`endings`·`direction`·`items`·`flow` | | 흐름 칸(아래) |
| `roles`·`play`·`persona` | | 플레이어 칸(아래) |

## 인물 `npcs[]`

| 칸 | 필수 | 내용 |
|---|---|---|
| `id` | 예 | id |
| `name` | 예 | 30자 |
| `age` | 예 | 18~120 정수. `tier` 가 general·adult 면 19 이상 |
| `persona` | 예 | 성격·배경, 1,500자 |
| `speech` | | 말투, 400자 |
| `role` | | 역할 이름, 30자 |
| `greeting` | | 첫 인사, 300자 |
| `suggest` | | 플레이어에게 보일 추천 말 0~3개, 각 80자 |
| `goal` | | `{t, at}`: 목표 글 40자, 달성 호감 `at` 20~100 정수 |
| `leave` | | 무례에 대한 기질 `{temper, hurt, block}`: `temper` 는 `high`·`normal`·`low`, `hurt` 는 건드리면 아픈 말 0~8개(각 20자), `block` 은 대화를 막는 시간 30~1,440분 |
| `requires`·`arc`·`stages`·`memories` | | 흐름 칸(아래) |

## 에피소드 `episodes[]`

| 칸 | 필수 | 내용 |
|---|---|---|
| `id` | 예 | id |
| `name` | 예 | 40자 |
| `cast` | 예 | 출연 인물 id 1~6개, 모두 `npcs` 에 있고 겹치지 않는다 |
| `premise` | | 전제, 1,500자 |
| `opening` | 예 | 첫 장면 글, 1,500자 |
| `kind` | | `에피소드`·`던전` |
| `beats` | | 진행 메모, 1,500자 |
| `goal` | | `{t, turns, steps?}`: 목표 글 60자, 권장 턴 5~30 정수, 단계 2~4개(각 40자) |
| `endings`·`requires`·`main` | | 흐름 칸(아래) |
| `ask` | | 플레이어 칸(아래) |

## 행동·하늘

- `acts[]`: `{kind, label, desc}`. `kind` 는 `kiss`·`hug`·`hand`·`slap`·`push` 가운데 하나이고 목록 안에서 겹치지 않는다. `label` 12자, `desc` 60자.
- `sky`: 모두 선택. `time`(`realtime`·`compressed`·`fixed`), `dayMinutes`(10~1,440), `at`(`HH:MM`, 00:00~23:59), `season`(`progress`·`realtime`·`fixed`),
  `seasonAt`(`spring`·`summer`·`autumn`·`winter`), `seasonTurns`(5~500), `weather`(`auto`·`clear`·`cloudy`·`rain`·`off`). 빈 칸은 엔진 기본값을 쓴다.

## 흐름 칸

에피소드 사이의 순서, 결말, 수치, 엔딩, 물건을 적는다. 모든 참조는 문서 안에 실제로 있는 id 여야 한다.

### 조건 `requires`

에피소드·인물 대화를 여는 조건이자 세계 엔딩·기억의 도달 조건이다. 모양은 `{all?, state?, item?}`.

- `all`: 0~8개 `{ep, ends?}`. 에피소드 `ep` 를 마쳤는지, `ends`(1~4개)가 있으면 그 결말로 마쳤는지.
- `state`: 0~4개 `{id, npc?, op, value}`. `op` 는 `eq`·`ne`·`gte`·`lte`. 크기 비교(`gte`·`lte`)는 숫자 상태에만 쓴다. 인물 상태는 `npc` 가 필요하고 주인공 상태에는 쓰지 않는다.
- `item`: 0~4개 아이템 id.
- 에피소드 `requires.all` 이 자기 자신을 포함해 돌아오면(순환) 거절한다.

### 에피소드 결말·본편

- `episodes[].endings`: 0~4개 `{id, name 30자, t 80자, effects?}`. `effects` 는 0~4개 `{state, npc?, add | set}`. `add`(−1,000~1,000 정수)는 숫자 상태에만, `set` 은 상태의 종류에 맞는 값이다.
- `episodes[].main`: 본편 여부(참·거짓).

### 상태 `states[]`

주인공 상태(`target: player`)는 5개, 인물 상태(`target: npc`, 정의 하나가 인물마다 따로 값을 갖는다)는 3개까지 정의한다.
`{id, name 20자, target, kind, init, values?, min?, max?, rule?, main?, show?}`.

| kind | 값 |
|---|---|
| `number` | `min`·`max` 는 −1,000~1,000 정수이고 `min < max`(없으면 0·100). 값은 그 안의 정수 |
| `enum` | `values` 2~6개(각 20자, `:`·`[`·`]` 금지, 겹침 금지). 값은 그 가운데 하나 |
| `text` | 40자 이하 글(`:`·`[`·`]`·주소·제어 문자 금지) |

`init` 은 필수이고 종류에 맞아야 한다. `rule` 은 200자.

### 세계 엔딩·방향

- `endings[]`: 0개 또는 2~4개 `{id, name 30자, t 80자, when, scene 1,500자}`. `when` 은 `requires` 모양이고 필수다. id 로 `nearest` 는 쓸 수 없다.
- `direction`: `{target?, strength?, pace?}`. `target` 은 세계 엔딩 id 또는 `nearest`, `strength` 는 `soft`·`mid`·`strong`, `pace` 는 3~30 정수.

### 아이템 `items[]`

12개까지 `{id, name 20자, t 80자, rarity? 1~3, icon?, sources, uses}`. `icon` 은 영문 소문자로 시작하는 스프라이트 키(이모지 금지).

| 얻는 곳 `sources[].kind` | 칸(모두 필수) |
|---|---|
| `start` | 없음 |
| `episode` | `ep` |
| `ending` | `ep`, `ending`(그 에피소드의 결말) |
| `gift` | `npc` |

| 쓰임 `uses[].kind` | 칸 |
|---|---|
| `like` | `npc`, `n`(−3~3, 0 아님) |
| `clue` | `npc`, `t`(80자) |
| `key` | `ep` 또는 `npc` 가운데 하나만 |
| `ending` | `ending`(세계 엔딩) |
| `state` | `state`(숫자 상태), `add`, 인물 상태면 `npc` |

`sources`·`uses` 는 각 4개까지이고, 종류에 없는 칸은 거절한다.

### 인물의 흐름 칸

- `npcs[].requires`: 대화를 여는 조건.
- `npcs[].arc`: 0~4개 `{ending, t 80자}`, 세계 엔딩마다 그 인물이 맡는 일.
- `npcs[].stages`: 0~3개 `{state, at, name 20자, speech 400자}`. 모두 같은 인물 숫자 상태를 쓰고 `at` 은 그 범위 안에서 앞 단계보다 크다.
- `npcs[].memories`: 0~6개 `{id, t 120자, when?}`.

### 그래프와 엔진 키 `flow`

- `strict`: 본편 순서를 강제할지(참·거짓).
- `pos`: 편집 화면의 노드 좌표, 64개까지. 키는 `start`·`ep:<id>`·`end:<ep>:<결말>`·`wend:<id>`·`item:<id>`·`npc:<id>` 꼴, 값은 `[x, y]`(−10,000~10,000 정수).
- `keys`: `{ep: {<에피소드 id>: "e<번호>"}, npc: {<인물 id>: "n<번호>"}}`, 각 64개까지. 한 표 안에서 같은 엔진 키를 두 번 쓸 수 없다.

## 엔진 키 고정

World 엔진은 에피소드를 e0·e1…, 인물을 n0·n1… 같은 짧은 키로 부르고 플레이 기록이 그 키에 묶인다. 고친 문서를 다시 올릴 때는 지난번에 저장한 문서(`prev`)와 키 표를 맞춰 본다.

- `prev` 의 `flow.keys` 에 있던 키는 새 문서에서도 같은 값이어야 한다. 바꾸거나 지우면 `key_changed`.
- 에피소드를 지워도 그 키는 표에 남겨 둔다. 다른 에피소드가 같은 키를 쓰면 `duplicate_key` 다.
- 처음 저장(`prev` 없음)은 이 검사를 하지 않는다.
- 표에 아직 없는 에피소드·인물은 그동안 쓴 번호를 피해 이어지는 번호를 받는다(`assignEngineKeys`). 흐름 칸도 저장된 표도 없는 세계는 표를 싣지 않는다(`withEngineKeys`).

## 플레이어 칸

- `roles[]`: 0~4개 플레이어 전용 역할 `{id, name 30자, persona 1,500자, speech? 400자, intro? 300자}`. id 는 인물 id 와 겹치지 않고 `n1`·`e0` 같은 엔진 키 꼴을 쓸 수 없다.
- `play`: `{start?, pick?}`. `pick` 은 플레이어가 고를 수 있는 인물·역할 id 1~10개(겹침 금지), `start` 는 시작 역할이고 `pick` 이 있으면 그 안에 있다.
- `persona[]`: 0~6개, 플레이어가 게임 안에서 채우는 항목 `{id, label 20자, kind, visibility, values?, npcs?, ask? 120자, required?}`.
  `kind` 는 `text`·`enum`(`values` 2~6개는 enum 에만), `visibility` 는 `all`·`npcs`·`none`(`npcs` 1~6개는 visibility 가 `npcs` 일 때만 쓰고 그때는 필수).
- `episodes[].ask`: 그 에피소드 시작에 물을 페르소나 항목 id 0~6개(겹침 금지).

## 검사 결과

통과하면 `{ok: true, world, bytes}` 다. `world` 는 정규화한 새 문서(빈 선택 글은 `""`, 숫자 상태의 빠진 범위는 0·100)이고 입력은 바꾸지 않는다.
실패하면 `{ok: false, errors}` 이고 오류는 30개까지 `{path, code, message}` 다. `path` 는 `npcs[0].age` 같은 칸 경로(문서 전체면 `""`), `message` 는 사람이 읽는 설명이다(검사기 구현의 문장이라 형식에 들지 않는다. 화면은 `code` 로 번역한다).

| code | 뜻 |
|---|---|
| `too_large`·`bad_json`·`type` | 32KB 초과·JSON 아님·모양이 틀림 |
| `required`·`unknown_field`·`count` | 필수 칸 없음·모르는 칸·개수 범위 밖 |
| `too_long`·`url`·`bad_text` | 글자 수 초과·주소·쓸 수 없는 글자 |
| `bad_id`·`duplicate`·`bad_ref`·`bad_cast` | id 형식·겹침·없는 대상·출연진에 없는 인물 |
| `bad_<칸>` | 허용 목록·범위 밖 값(`bad_age`·`bad_tier`·`bad_kind`·`bad_value`·`bad_pos` 등) |
| `tier_age` | general·adult 세계에 19세 미만 인물 |
| `cycle` | 에피소드 선행 조건 순환 |
| `count_player`·`count_npc` | 주인공·인물 상태 개수 초과 |
| `key_changed`·`duplicate_key`·`bad_key` | 엔진 키 고정 위반·같은 키 두 번·키 형식 |

## 내용 해시

같은 세계인지 견줄 때는 정규화한 `world` 의 객체 키를 사전순으로 정렬한 JSON 을 UTF-8 로 sha256 한다(`worldHash`). 키 순서와 무관하고 배열 순서는 따진다.

## 버전

형식이 바뀌면 `format` 의 번호가 오른다. 검사기는 다른 `format` 을 `bad_format` 으로 거절한다.
