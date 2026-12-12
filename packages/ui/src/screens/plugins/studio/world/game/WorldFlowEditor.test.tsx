import { fireEvent, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';
import { setLocale } from '../../../../../i18n/index.ts';
import { EditorHarness } from './editor-harness.tsx';
import { chooseTier, createWorldGame, type WorldGameState } from './game-model.ts';
import { WorldFlowEditor } from './WorldFlowEditor.tsx';

const mira = { id: 'mira', name: '미라', age: 24, persona: '서점 주인.', speech: '천천히 말한다.' };
const episode = { id: 'first', name: '첫 만남', cast: ['mira'], premise: '비 오는 밤.', opening: '문이 열린다.' };
const base = { format: 'segye.world/1', name: '등불 거리', lang: 'ko', npcs: [mira], episodes: [episode] };

let latest: WorldGameState;
function renderFlow(doc: object = base) {
  latest = chooseTier(createWorldGame(doc), 'teen');
  render(<EditorHarness initial={latest} editor={WorldFlowEditor} onState={next => { latest = next; }} />);
}

beforeEach(() => { setLocale('ko'); });

test('에피소드 이름을 고치면 문서가 바뀌고 다시 검사한다', () => {
  renderFlow();
  const name = screen.getByLabelText('에피소드 이름');
  fireEvent.change(name, { target: { value: '' } });
  expect(latest.doc.episodes[0]!.name).toBe('');
  expect(latest.exportDisabled).toBe(true);
  expect(name).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(name, { target: { value: '두 번째 밤' } });
  expect(latest.doc.episodes[0]!.name).toBe('두 번째 밤');
  expect(latest.errors).toEqual([]);
});

test('에피소드에 결말을 더하면 결말 칸이 생기고 잘못된 id 는 그 칸 아래에 오류로 보인다', async () => {
  renderFlow();
  const ep = screen.getByRole('region', { name: '에피소드 1' });
  await userEvent.click(within(ep).getByRole('button', { name: '추가: 결말' }));
  expect(latest.doc.episodes[0]!.endings).toHaveLength(1);
  const id = within(screen.getByRole('region', { name: '결말 1' })).getByLabelText('id');
  fireEvent.change(id, { target: { value: 'Bad Id' } });
  expect(id).toHaveAttribute('aria-invalid', 'true');
  expect(latest.errors.some(e => e.path === 'episodes[0].endings[0].id' && e.code === 'bad_id')).toBe(true);
  expect(document.getElementById('wg-episodes-0-endings-0-id-error')).toHaveTextContent('id');
});

test('본편 스위치를 켜고 끄면 main 칸이 생기고 지워진다', async () => {
  renderFlow();
  const ep = screen.getByRole('region', { name: '에피소드 1' });
  const main = within(ep).getByRole('switch', { name: '본편' });
  await userEvent.click(main);
  expect(latest.doc.episodes[0]!.main).toBe(true);
  await userEvent.click(main);
  expect('main' in latest.doc.episodes[0]!).toBe(false);
});

test('상태·세계 엔딩·방향·아이템을 더할 수 있고 흐름 칸을 쓰면 저장할 엔진 키가 보인다', async () => {
  renderFlow();
  await userEvent.click(screen.getByRole('button', { name: '추가: 상태' }));
  expect(latest.doc.states).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: '추가: 세계 엔딩' }));
  expect(latest.doc.endings).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: '추가: 아이템' }));
  expect(latest.doc.items).toHaveLength(1);
  fireEvent.change(screen.getByLabelText('속도(턴)'), { target: { value: '10' } });
  expect(latest.doc.direction).toEqual({ pace: 10 });
  fireEvent.change(screen.getByLabelText('속도(턴)'), { target: { value: '' } });
  expect('direction' in latest.doc).toBe(false);
});

test('세계 엔딩을 지우면 목록 키까지 지운다', async () => {
  renderFlow({ ...base, endings: [{ id: 'dawn', name: '새벽', t: '끝', when: {}, scene: '빛' }] });
  await userEvent.click(screen.getByRole('button', { name: '삭제: 세계 엔딩 1' }));
  expect('endings' in latest.doc).toBe(false);
});

test('아이템 얻는 곳의 종류에 따라 필요한 칸만 보인다', async () => {
  renderFlow({ ...base, items: [{ id: 'key', name: '열쇠', t: '오래된 열쇠', sources: [{ kind: 'gift', npc: 'mira' }], uses: [] }] });
  const source = screen.getByRole('region', { name: '얻는 곳 1' });
  expect(within(source).getByLabelText('인물 id')).toHaveValue('mira');
  expect(within(source).queryByLabelText('에피소드 id')).toBeNull();
});

test('엄격 스위치는 flow.strict 를 켜고, 엔진 키는 검사한 문서에서 읽어 보인다', async () => {
  renderFlow({ ...base, states: [] });
  await userEvent.click(screen.getByRole('switch', { name: '조건을 엄격하게 지키기' }));
  expect(latest.doc.flow?.strict).toBe(true);
  expect(screen.getByText('first → e0')).toBeInTheDocument();
  expect(screen.getByText('mira → n0')).toBeInTheDocument();
});

test('상태 종류를 enum 에서 number 로 바꾸면 값 목록 칸을 지워 숨은 칸 오류가 남지 않는다', async () => {
  renderFlow({ ...base, states: [{ id: 'mood', name: '기분', target: 'player', kind: 'enum', values: ['맑음', '흐림'], init: '맑음' }] });
  const item = screen.getByRole('region', { name: '상태 1' });
  await userEvent.click(within(item).getByRole('button', { name: /값 종류/ }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^수/ }));
  fireEvent.change(within(item).getByLabelText('처음 값'), { target: { value: '0' } });
  expect('values' in latest.doc.states![0]!).toBe(false);
  expect(latest.errors).toEqual([]);
});

test('가져온 문서에서 종류와 맞지 않는 칸에 값이 있으면 숨기지 않고 보여 비울 수 있다', () => {
  renderFlow({ ...base, states: [{ id: 'mood', name: '기분', target: 'player', kind: 'text', values: ['a', 'b'], init: '맑음' }] });
  const values = within(screen.getByRole('region', { name: '상태 1' })).getByLabelText('고를 수 있는 값');
  fireEvent.change(values, { target: { value: '' } });
  expect('values' in latest.doc.states![0]!).toBe(false);
});

test('글 종류 상태의 처음 값은 숫자처럼 보여도 글로 넣는다', () => {
  renderFlow({ ...base, states: [{ id: 'nick', name: '별명', target: 'player', kind: 'text', init: '' }] });
  fireEvent.change(within(screen.getByRole('region', { name: '상태 1' })).getByLabelText('처음 값'), { target: { value: '12' } });
  expect(latest.doc.states![0]!.init).toBe('12');
});

test('아이템 출처 종류를 바꾸면 새 종류가 안 쓰는 칸을 지운다', async () => {
  renderFlow({ ...base, items: [{ id: 'key', name: '열쇠', t: '오래된 열쇠', sources: [{ kind: 'gift', npc: 'mira' }], uses: [] }] });
  const source = screen.getByRole('region', { name: '얻는 곳 1' });
  await userEvent.click(within(source).getByRole('button', { name: /종류/ }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^처음부터/ }));
  expect(latest.doc.items![0]!.sources[0]).toEqual({ kind: 'start' });
});

test('에피소드 목표(글·권장 턴·단계)를 쓰고 비우면 goal 묶음을 지운다', () => {
  renderFlow();
  const ep = screen.getByRole('region', { name: '에피소드 1' });
  const goal = within(ep).getByRole('region', { name: '목표' });
  fireEvent.change(within(goal).getByLabelText('목표 글'), { target: { value: '열쇠를 찾는다' } });
  fireEvent.change(within(goal).getByLabelText('권장 턴'), { target: { value: '10' } });
  fireEvent.change(within(goal).getByLabelText('단계'), { target: { value: '서점에 간다\n열쇠를 찾는다' } });
  expect(latest.doc.episodes[0]!.goal).toEqual({ t: '열쇠를 찾는다', turns: 10, steps: ['서점에 간다', '열쇠를 찾는다'] });
  fireEvent.change(within(goal).getByLabelText('목표 글'), { target: { value: '' } });
  fireEvent.change(within(goal).getByLabelText('권장 턴'), { target: { value: '' } });
  fireEvent.change(within(goal).getByLabelText('단계'), { target: { value: '' } });
  expect('goal' in latest.doc.episodes[0]!).toBe(false);
});

test('그래프 위치가 있으면 개수를 보이고 지울 수 있으며 위치 오류는 그 묶음에 보인다', async () => {
  renderFlow({ ...base, flow: { pos: { 'ep:first': [0, 0], 'BAD KEY': [1, 1] } } });
  const pos = document.getElementById('wg-flow-pos')!;
  expect(pos).toHaveTextContent('2');
  expect(latest.errors.some(e => e.path.startsWith('flow.pos'))).toBe(true);
  expect(pos.querySelector('.wg-field__error')).not.toBeNull();
  await userEvent.click(within(pos).getByRole('button', { name: '위치 정보 지우기' }));
  expect(latest.doc.flow?.pos).toBeUndefined();
  expect(latest.errors.some(e => e.path.startsWith('flow.pos'))).toBe(false);
});

test('세계 엔딩 when.all 의 마지막 항목을 지워도 when 키는 남는다', async () => {
  renderFlow({ ...base, endings: [{ id: 'dawn', name: '새벽', t: '끝', when: { all: [{ ep: 'first' }] }, scene: '빛' }] });
  await userEvent.click(screen.getByRole('button', { name: '삭제: 에피소드 id 1' }));
  expect('when' in latest.doc.endings![0]!).toBe(true);
});

test('고르기 값은 번역 라벨로 보인다(한글 형식 값도 영어 화면에서 영어로)', async () => {
  setLocale('en');
  renderFlow();
  const ep = screen.getByRole('region', { name: 'Episode 1' });
  await userEvent.click(within(ep).getByRole('button', { name: /Episode kind/ }));
  expect(screen.getByRole('menuitemradio', { name: /Dungeon/ })).toBeInTheDocument();
  expect(screen.queryByRole('menuitemradio', { name: /던전/ })).toBeNull();
});

test('출연 인물 id 칸(쉼표 목록)은 고를 수 있는 인물 id 를 칸 아래 글로 알린다', () => {
  renderFlow();
  const cast = screen.getByLabelText('출연 인물 id');
  // 쉼표 목록에 datalist 를 붙이면 브라우저가 칸 전체를 바꾸므로 붙이지 않는다.
  expect(cast).not.toHaveAttribute('list');
  const hint = document.getElementById(cast.getAttribute('aria-describedby')!);
  expect(hint).toHaveTextContent('고를 수 있는 id: 미라 (mira)');
});

test('결말 효과 상태 id 칸은 이미 있는 상태 id 를 제안한다', async () => {
  renderFlow({ ...base, states: [{ id: 'mood', name: '기분', target: 'player', kind: 'number', init: 0 }] });
  const ep = screen.getByRole('region', { name: '에피소드 1' });
  await userEvent.click(within(ep).getByRole('button', { name: '추가: 결말' }));
  await userEvent.click(screen.getByRole('button', { name: '추가: 효과' }));
  const effect = screen.getByRole('region', { name: '효과 1' });
  const stateInput = within(effect).getByLabelText('상태 id');
  const listId = stateInput.getAttribute('list');
  expect(listId).toBeTruthy();
  const datalist = document.getElementById(listId!);
  expect(datalist?.querySelector('option[value="mood"]')).not.toBeNull();
});

test('세계 엔딩 조건의 가진 아이템을 비워도 when 키는 남는다', () => {
  renderFlow({ ...base, items: [{ id: 'key', name: '열쇠', t: '오래된 열쇠', sources: [], uses: [] }], endings: [{ id: 'dawn', name: '새벽', t: '끝', when: { item: ['key'] }, scene: '빛' }] });
  const ending = screen.getByRole('region', { name: '세계 엔딩 1' });
  fireEvent.change(within(ending).getByLabelText('가진 아이템 id'), { target: { value: '' } });
  expect('when' in latest.doc.endings![0]!).toBe(true);
});

test('선행 조건의 끝낸 결말은 고른 에피소드의 결말만 알린다', () => {
  const second = { ...episode, id: 'second', name: '두 번째', endings: [{ id: 'late', t: '늦은 결말' }], requires: { all: [{ ep: 'first' }] } };
  renderFlow({ ...base, episodes: [{ ...episode, endings: [{ id: 'good', t: '좋은 결말' }] }, second] });
  const ends = screen.getAllByLabelText('도달한 결말 id')[0]!;
  const hint = document.getElementById(ends.getAttribute('aria-describedby')!);
  expect(hint).toHaveTextContent('good');
  expect(hint).not.toHaveTextContent('late');
});

test('아이템 쓰임의 ending 칸은 세계 엔딩 id 를 제안한다', () => {
  renderFlow({ ...base, endings: [{ id: 'dawn', name: '새벽', t: '끝', when: {}, scene: '빛' }],
    items: [{ id: 'key', name: '열쇠', t: '오래된 열쇠', sources: [], uses: [{ kind: 'ending', ending: 'dawn' }] }] });
  const use = screen.getByRole('region', { name: '쓰임 1' });
  const field = within(use).getByLabelText('결말 id');
  const list = document.getElementById(field.getAttribute('list')!);
  expect(list?.querySelector('option[value="dawn"]')).not.toBeNull();
});
