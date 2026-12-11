import { useState, type ComponentType } from 'react';
import type { WorldEditorProps } from './fields.tsx';
import type { WorldGameState } from './game-model.ts';

/** 편집기 하나를 상태와 함께 띄운다. 시험과 미리 보기에서 쓴다. onState 로 바뀐 상태를 받는다. */
export function EditorHarness({ initial, editor: Editor, onState }: {
  readonly initial: WorldGameState;
  readonly editor: ComponentType<WorldEditorProps>;
  readonly onState?: (state: WorldGameState) => void;
}) {
  const [state, setState] = useState(initial);
  return <Editor state={state} onChange={next => { setState(next); onState?.(next); }} />;
}
