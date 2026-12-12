import { useEffect, useState, type KeyboardEvent } from 'react';
import { ChoiceField, TextField, WorldGameScope, m, type WorldEditorProps } from './fields.tsx';
import { WORLD_SECTIONS, jumpTarget, sectionOf, type WorldGameState, type WorldSection } from './game-model.ts';
import { WorldCastEditor } from './WorldCastEditor.tsx';
import { WorldCheck } from './WorldCheck.tsx';
import { WorldFlowEditor } from './WorldFlowEditor.tsx';
import { WorldPlayEditor } from './WorldPlayEditor.tsx';
import { WorldPublishBar, type WorldPublishApi } from '../WorldPublishBar.tsx';

const SECTION_LABEL: Record<WorldSection, string> = {
  basics: 'sectionBasics', flow: 'sectionFlow', cast: 'sectionCast', play: 'sectionPlay', check: 'sectionCheck',
};

/** 세계 칸: 이름·한 줄 소개·언어·세계 설명·배경 무대. */
function WorldBasicsEditor({ state, onChange }: WorldEditorProps) {
  return <WorldGameScope state={state} onChange={onChange}>
    <div className="wg-editor" role="group" aria-label={m('sectionBasics')}>
      <TextField path="name" label={m('name')} />
      <TextField path="tagline" label={m('tagline')} optional />
      <ChoiceField path="lang" label={m('lang')} group="lang" optional={false} />
      <TextField path="lore" label={m('lore')} optional multiline />
      <ChoiceField path="base" label={m('base')} group="base" />
    </div>
  </WorldGameScope>;
}

export interface WorldGameEditorProps {
  readonly initial: WorldGameState;
  /** 고칠 때마다 다시 검사한 상태. 저장·내보내기 쪽이 받는다. */
  readonly onState?: (state: WorldGameState) => void;
  /** world.json 내보내기. 등급 미선택이거나 오류가 있으면 버튼이 막힌다. */
  readonly onExport?: (state: WorldGameState) => void | Promise<void>;
  /**
   * ALTR World 올리기 줄(로그인·시험 플레이·공개 신청). 검사 칸의 내보내기 아래에 놓는다. 없으면(연결이 없는 화면) 그리지 않는다.
   * 막는 규칙은 내보내기와 같다: 등급 미선택·검사 오류면 공개 신청이 막히고, 시험 플레이는 등급 말고 다른 오류가 있으면 막힌다.
   */
  readonly publish?: { readonly api: WorldPublishApi; readonly workId: string } | undefined;
  /** 처음 보여 줄 구역. 없으면 세계(basics). */
  readonly initialSection?: WorldSection | undefined;
  /** 이 구역을 보여 달라는 한 번짜리 요청(at 이 바뀔 때만 따른다). 내보내기 메뉴로 열면 등급·검사(check). */
  readonly sectionAsk?: { readonly section: WorldSection; readonly at: number } | undefined;
  /** 요청한 구역을 보인 뒤 부른다(요청을 지우게). */
  readonly onSectionShown?: (() => void) | undefined;
}

/** Studio 세계 게임 편집기: 구역 탭(세계·흐름·인물·플레이어·등급·검사)과 오류로 옮겨 가기. */
export function WorldGameEditor({ initial, onState, onExport, publish, initialSection, sectionAsk, onSectionShown }: WorldGameEditorProps) {
  const [state, setState] = useState(initial);
  const [section, setSection] = useState<WorldSection>(sectionAsk?.section ?? initialSection ?? 'basics');
  // 요청이 오면 그 구역으로 옮기고 요청을 지운다(같은 요청으로 다시 그려져도 다시 옮기지 않는다).
  useEffect(() => {
    if (!sectionAsk) return;
    setSection(sectionAsk.section);
    onSectionShown?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 새 요청(at)일 때만
  }, [sectionAsk?.at]);
  const [jump, setJump] = useState<string | null>(null);
  // 검사 칸을 한 번 열었는지. 연 뒤에만 올리기 줄을 숨긴 채 남긴다(열기 전에는 World 연결 상태를 묻지 않는다).
  const [checkSeen, setCheckSeen] = useState(false);
  if (section === 'check' && !checkSeen) setCheckSeen(true);
  const change = (next: WorldGameState) => { setState(next); onState?.(next); };
  const counts = Object.fromEntries(WORLD_SECTIONS.map(name => [name, state.errors.filter(error => sectionOf(error.path) === name).length])) as Record<WorldSection, number>;

  useEffect(() => {
    if (jump === null) return;
    const id = jumpTarget(jump, candidate => document.getElementById(candidate) !== null);
    const box = id ? document.getElementById(id) : null;
    // 고르기·스위치는 감싼 상자에 id 가 있다. 키보드 사용자가 바로 바꿀 수 있게 안쪽 컨트롤에 초점을 준다.
    const target = box?.classList.contains('wg-focus') ? box.querySelector<HTMLElement>('button, input, textarea') ?? box : box;
    target?.focus();
    target?.scrollIntoView?.({ block: 'center' });
    setJump(null);
  }, [jump, section]);

  const goTo = (path: string) => { setSection(sectionOf(path)); setJump(path); };
  /** 탭 목록 키보드 이동(왼쪽·오른쪽 화살표, Home·End). 고른 탭만 Tab 순서에 둔다. */
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = WORLD_SECTIONS.indexOf(section);
    const last = WORLD_SECTIONS.length - 1;
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const name = WORLD_SECTIONS[next]!;
    setSection(name);
    document.getElementById(`wg-tab-${name}`)?.focus();
  };
  const props = { state, onChange: change };
  return <div className="wg-root">
    <header className="wg-root__head"><b>{m('title')}</b></header>
    <div role="tablist" aria-label={m('title')} className="wg-tabs" onKeyDown={onTabKey}>
      {WORLD_SECTIONS.map(name => <button key={name} type="button" role="tab" id={`wg-tab-${name}`} aria-controls="wg-panel"
        aria-selected={section === name} tabIndex={section === name ? 0 : -1} data-on={section === name || undefined} onClick={() => setSection(name)}>
        {m(SECTION_LABEL[name])}{counts[name] > 0 && <span className="wg-count"> {counts[name]}</span>}
      </button>)}
    </div>
    <div id="wg-panel" role="tabpanel" aria-labelledby={`wg-tab-${section}`} className="wg-panel">
      {section === 'basics' && <WorldBasicsEditor {...props} />}
      {section === 'flow' && <WorldFlowEditor {...props} />}
      {section === 'cast' && <WorldCastEditor {...props} />}
      {section === 'play' && <WorldPlayEditor {...props} />}
      {/* 올리기 줄이 있으면 검사 칸을 한 번 연 뒤로는 다른 구역에서도 숨긴 채 남겨 둔다: 진행 중 로그인·확인·제출 목록·안내가 탭을 오가도 남는다. */}
      {(section === 'check' || (publish && checkSeen)) && <div hidden={section !== 'check'} data-studio="world-check-panel">
        <WorldCheck {...props} onJump={goTo} {...(onExport && { onExport: () => onExport(state) })}>
          {publish && <WorldPublishBar api={publish.api} workId={publish.workId} state={state} onJump={goTo} />}
        </WorldCheck>
      </div>}
    </div>
  </div>;
}
