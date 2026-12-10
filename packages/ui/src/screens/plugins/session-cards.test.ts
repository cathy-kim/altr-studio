import { describe, expect, test } from 'vitest';
import { STOP_LABELS } from '../../labels.ts';
import type { StudioReply } from './project-runs.ts';
import { cardsFromReply, pointerRequest, regionWords, type SessionPointer } from './session-cards.ts';

const reply = (extra: Partial<StudioReply> = {}): StudioReply => ({ id: 'r1', goal: '/humanize 비가 그친 뒤', result: '', scene: '', status: STOP_LABELS.completed, ...extra });
const sources = { projectId: 'p1', packAsset: (id: string, file: string) => `asset://${id}/${file}` };

describe('session-cards · 실행 기록에서 결과 카드 만들기', () => {
  test('완료된 글 결과는 문서 카드 하나가 된다', () => {
    const cards = cardsFromReply(reply(), { ...sources, text: '첫 문단\n\n둘째 문단' });
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: 'doc', id: 'doc:r1', runId: 'r1', text: '첫 문단\n\n둘째 문단' });
    expect(cards[0]!.sub).toContain('문단 2');
  });

  test('끝나지 않았거나 비어 있으면 카드가 없다', () => {
    expect(cardsFromReply(reply({ status: STOP_LABELS.aborted }), { ...sources, text: '글' })).toEqual([]);
    expect(cardsFromReply(reply(), { ...sources, text: '  ' })).toEqual([]);
  });

  test('저장한 그림이 있으면 이미지 카드고, 다시 그린 판은 원본과 따로 카드가 된다', () => {
    const [card] = cardsFromReply(reply({ image: 'a.png', about: '기본 초상', intent: { kind: 'edit-image', card: 'img:r0' } }), { ...sources, text: 'a.png' });
    expect(card).toMatchObject({ kind: 'image', id: 'img:r1', file: 'a.png', src: 'asset://p1/a.png', title: '기본 초상 · 다시 그린 판' });
    expect(card!.sub).toContain('원본은 그대로');
  });

  test('표지·음악·음성 실행의 경로 요약은 문서로 고칠 글이 아니다', () => {
    for (const tool of ['cover', 'builtin_webtoon-cover', 'bgm', 'voice']) {
      expect(cardsFromReply(reply({ tools: [tool] }), { ...sources, text: '/var/tmp/x.png' })).toEqual([]);
    }
  });

  test('글 고치기 답은 도착 때 정해진 결과대로만 카드가 된다(나중에 문서를 고쳐도 바뀌지 않는다)', () => {
    const edit = (outcome?: 'proposed' | 'card' | 'none') => reply({ about: '문서', intent: { kind: 'edit-doc', card: 'doc:r0', blocks: [] }, ...(outcome && { outcome }) });
    expect(cardsFromReply(edit('proposed'), { ...sources, text: '가\n\n나' })).toEqual([]);
    expect(cardsFromReply(edit('none'), { ...sources, text: '가' })).toEqual([]);
    expect(cardsFromReply(edit(), { ...sources, text: '가' })).toEqual([]);
    const [card] = cardsFromReply(edit('card'), { ...sources, text: '가\n\n나\n\n다' });
    expect(card).toMatchObject({ kind: 'doc', title: '문서 · 고친 판' });
  });

  test('다시 그린 그림은 앞머리가 겹겹이 쌓이지 않고 원래 요청만 prompt 로 남는다', () => {
    const lead = '「기본 초상」 그림을 같은 설명으로 다시 그려 줘. 원래 요청: 단발 소녀. 바꿀 곳: 그림의 왼쪽 위. 그 밖에는 그대로 두고 아래 요청만 반영해.';
    const [card] = cardsFromReply(reply({ image: 'b.png', about: '기본 초상 · 다시 그린 판', goal: lead + '\n고칠 점: 표정', intent: { kind: 'edit-image', card: 'img:r0' } }), { ...sources, text: 'b.png' });
    expect(card!.prompt).toBe('단발 소녀');
    expect(card!.title).toBe('기본 초상 · 다시 그린 판');
  });
});

describe('session-cards · 가리켜 말하기', () => {
  test('가리킨 것이 없으면 아무것도 붙지 않는다', () => {
    expect(pointerRequest([])).toEqual({ lead: '' });
  });

  test('문단을 가리키면 그 문단만 고치도록 의도와 앞머리가 붙는다', () => {
    const pointer: SessionPointer = { id: 'k1', cardId: 'doc:r1', kind: 'doc', title: '인물 설정', text: '고칠 문단', blockIds: ['b2'] };
    const request = pointerRequest([pointer]);
    expect(request.intent).toEqual({ kind: 'edit-doc', card: 'doc:r1', blocks: ['b2'] });
    expect(request.lead).toContain('고칠 문단');
    expect(request.lead).toContain('인물 설정');
  });

  test('그림을 가리키면 표시한 곳을 말로 풀어 쓰고 원본은 그대로 둔다고 적는다', () => {
    const pointer: SessionPointer = { id: 'k2', cardId: 'img:r1', kind: 'image', title: '기본 초상', prompt: '단발 소녀', region: { x: 0.05, y: 0.05, w: 0.2, h: 0.2 } };
    const request = pointerRequest([pointer]);
    expect(request.intent).toEqual({ kind: 'edit-image', card: 'img:r1' });
    expect(request.about).toBe('기본 초상');
    expect(request.lead).toContain('왼쪽 위');
    expect(request.lead).toContain('단발 소녀');
  });

  test('영역 표시는 위치와 크기를 말로 바꾼다', () => {
    expect(regionWords({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 })).toBe('그림의 가운데');
    expect(regionWords({ x: 0.7, y: 0.7, w: 0.25, h: 0.25 })).toBe('그림의 오른쪽 아래');
    expect(regionWords({ x: 0, y: 0, w: 1, h: 1 })).toContain('넓은 영역');
  });
});
