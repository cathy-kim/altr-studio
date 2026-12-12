/**
 * 흐름 노드 위 다른 사람 표시. 보고만 있으면 노드 오른쪽 위 바깥에 커서 화살표와 그 옆 이름표, 편집 중이면 노드 왼쪽 위에 "○○ 편집 중" 표.
 * 화면 읽기에는 이름과 상태를 한 줄로 읽힌다.
 */
export function PresenceCursor({ name, editing, label }: { readonly name: string; readonly editing: boolean; readonly label: string }) {
  if (editing) return <span className="oc-sv5f-peer" data-studio="node-peer" data-editing="" role="note" aria-label={label}><span aria-hidden="true">{label}</span></span>;
  return <span className="oc-sv5f-cursor" data-studio="node-peer" role="note" aria-label={label}>
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 2l17 8.5-7.2 1.8L9.5 20z" /></svg>
    <span aria-hidden="true">{name}</span>
  </span>;
}
