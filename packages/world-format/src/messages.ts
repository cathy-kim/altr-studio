/**
 * 오류 코드 → 사람이 읽는 설명. 검사기는 코드와 세부 값만 정하고, 문장은 여기서 만든다.
 * 화면이 다른 언어로 보여 줄 때는 이 표 대신 code·detail 로 번역하면 된다.
 */

/** 문장을 만들 때 쓰는 세부 값. 코드마다 필요한 것만 채운다. */
export interface ErrorDetail {
  /** 문제의 칸 이름·id·값. */
  readonly name?: string;
  /** 고를 수 있는 값 목록. */
  readonly allowed?: readonly string[];
  /** 허용 범위(정수). */
  readonly lo?: number | string;
  readonly hi?: number | string;
  /** 실제로 들어온 개수·글자 수. */
  readonly actual?: number;
  /** 어떤 모양이 와야 하는지('object'·'string'·'array'·'boolean'), 또는 bad_text 의 까닭('control'·'surrogate'). */
  readonly want?: string;
  /** 코드만으로 모자랄 때 붙이는 짧은 설명. */
  readonly note?: string;
}

const SHAPE: Record<string, string> = { object: '{ } 묶음', string: '글', array: '[ ] 목록', boolean: 'true·false' };

const range = (d: ErrorDetail): string => `${String(d.lo)}부터 ${String(d.hi)}까지`;

const FIXED: Record<string, (d: ErrorDetail) => string> = {
  too_large: d => `문서를 JSON 으로 적으면 ${String(d.hi)}바이트보다 큽니다`,
  bad_json: () => '올바른 JSON 문서가 아닙니다',
  type: d => `여기에는 ${SHAPE[d.want ?? ''] ?? d.want ?? '다른 형태'} 형태가 들어갑니다`,
  required: () => '이 칸을 채워 주세요',
  unknown_field: d => `형식에 없는 칸(${String(d.name)})은 넣을 수 없습니다`,
  bad_text: d => d.want === 'surrogate' ? '반쪽짜리 유니코드 글자가 섞여 있습니다' : '줄바꿈·탭이 아닌 보이지 않는 글자가 섞여 있습니다',
  too_long: d => `최대 ${String(d.hi)}자인데 지금 ${String(d.actual)}자입니다`,
  url: () => '웹 주소나 data 주소는 담을 수 없습니다',
  count: d => `개수를 ${range(d)}로 맞춰 주세요(지금 ${String(d.actual)}개)${d.note ? `. ${d.note}` : ''}`,
  count_player: d => `주인공 상태는 ${String(d.hi)}개를 넘길 수 없습니다`,
  count_npc: d => `인물 상태는 ${String(d.hi)}개를 넘길 수 없습니다`,
  bad_id: () => 'id 는 영문 소문자로 시작하고 소문자·숫자·밑줄로 된 2~24자입니다',
  bad_ref: d => `가리키는 ${String(d.name)} 을(를) 이 문서에서 찾지 못했습니다`,
  bad_cast: d => `출연진의 ${String(d.name)} 은(는) 인물 목록에 없습니다`,
  duplicate: d => `${String(d.name)} 이(가) 한 번보다 많이 나옵니다`,
  duplicate_key: d => `엔진 키 ${String(d.name)} 을(를) 두 곳에서 쓰고 있습니다`,
  tier_age: d => `이용 등급이 general·adult 이면 모든 인물이 ${String(d.lo)}세 이상이어야 합니다`,
  cycle: () => '에피소드 잠금 조건을 따라가면 처음 에피소드로 되돌아옵니다',
  key_changed: d => `한 번 저장된 엔진 키 ${String(d.name)} 은(는) 그대로 남아 있어야 합니다`,
  bad_format: d => `format 에는 ${String(d.name)} 만 쓸 수 있습니다`,
  bad_effect: () => '효과 하나에는 add(더하기)나 set(바꾸기) 가운데 하나만 적습니다',
  bad_start: () => '시작 역할은 고를 수 있는 목록(pick) 안에서 정합니다',
  bad_order: () => '관계 단계의 at 은 위 단계보다 커야 합니다',
  bad_key: d => d.note ?? `엔진 키는 ${String(d.name)} 뒤에 번호를 붙인 꼴입니다`,
};

/** 오류 코드와 세부 값으로 설명 문장을 만든다. 표에 없는 bad_* 코드는 세부 값으로 문장을 짓는다. */
export function describeError(code: string, detail: ErrorDetail = {}): string {
  const fixed = FIXED[code];
  if (fixed) return fixed(detail);
  if (detail.note) return detail.note;
  if (detail.allowed) return `${detail.allowed.join(' / ')} 가운데에서 고릅니다`;
  if (detail.lo !== undefined) return `${range(detail)}의 정수만 받습니다`;
  return '받을 수 없는 값입니다';
}
