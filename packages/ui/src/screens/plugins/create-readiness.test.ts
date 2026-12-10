import { expect, test } from 'vitest';
import { createReadiness, type ReadinessPlugin } from './create-readiness.ts';

const sheet: ReadinessPlugin = { id: 'character-sheet', command: '/캐릭터시트', enabled: true, name: '캐릭터 시트' };
const base = { text: '비 오는 날마다 편지를 전하는 집배원', workKind: 'character' as const, plugins: [sheet], projectDisabled: [], connected: true };

test('문장만 쓰면 작품 종류에 맞는 기본 도구 명령을 앞에 붙여 보낸다', () => {
  expect(createReadiness(base)).toEqual({ state: 'ready', prefix: '/캐릭터시트 ' });
  const world = { id: 'worldbuilder', command: '/세계관빌더', enabled: true };
  expect(createReadiness({ ...base, workKind: 'story', plugins: [sheet, world] })).toEqual({ state: 'ready', prefix: '/세계관빌더 ' });
});

test('명령을 직접 쓰면 아무것도 붙이지 않는다', () => {
  expect(createReadiness({ ...base, text: '/webtoon-cover 비 오는 책방', plugins: [] })).toEqual({ state: 'ready', prefix: '' });
});

test('AI 연결이 없으면 먼저 연결을 묻는다', () => {
  expect(createReadiness({ ...base, connected: false })).toEqual({ state: 'connect' });
});

test('기본 도구가 없으면 설치, 꺼져 있으면 켜기, 작품에서 꺼 두었으면 스킬·도구로 안내한다', () => {
  expect(createReadiness({ ...base, plugins: [] })).toEqual({ state: 'install', pluginId: 'character-sheet' });
  expect(createReadiness({ ...base, plugins: [{ ...sheet, enabled: false }] })).toEqual({ state: 'enable', pluginId: 'character-sheet', name: '캐릭터 시트' });
  expect(createReadiness({ ...base, projectDisabled: ['/캐릭터시트'] })).toEqual({ state: 'project-off', name: '캐릭터 시트' });
});

test('전역으로 꺼져 있어도 작품에서 꺼 두었으면 켜기 대신 스킬·도구로 안내한다', () => {
  expect(createReadiness({ ...base, plugins: [{ ...sheet, enabled: false }], projectDisabled: ['/캐릭터시트'] })).toEqual({ state: 'project-off', name: '캐릭터 시트' });
});

test("'/' 한 글자는 명령으로 치지 않고 기본 도구를 붙인다", () => {
  expect(createReadiness({ ...base, text: '집배원 /' })).toEqual({ state: 'ready', prefix: '/캐릭터시트 ' });
});
