import type { ReactNode } from 'react';
import { useMobileViewport } from '../../../../layout/mobile-viewport.ts';

export interface TableColumn<Row> {
  readonly key: string;
  readonly header: string;
  readonly cell: (row: Row) => ReactNode;
  /** compact: 좁은 데스크톱(1100)에서 숨기는 열. */
  readonly hide?: 'compact';
  /** 카드(390)에서 제목 줄로 쓰는 열. */
  readonly primary?: boolean;
  /** 머리글을 화면에서 숨기고 읽기 도구에만 둔다(카드에서는 머리를 그리지 않는다). */
  readonly srOnly?: boolean;
}

interface WorkspaceTableProps<Row> {
  readonly label: string;
  readonly columns: readonly TableColumn<Row>[];
  readonly rows: readonly Row[];
  readonly rowKey: (row: Row) => string;
  /** 표 행·카드에 붙는 data-studio 값(테스트·QA). */
  readonly name: string;
}

/**
 * 팀 홈 작품 표와 멤버 표가 같이 쓰는 표. 넓은 폭은 표, 1100 은 compact 열을 숨기고, 900 미만(390)은 카드 목록:
 * primary 열이 카드 제목, 나머지 열은 "머리: 값" 줄이다.
 */
export function WorkspaceTable<Row>({ label, columns, rows, rowKey, name }: WorkspaceTableProps<Row>) {
  const cards = useMobileViewport();
  if (cards) {
    const primary = columns.find(column => column.primary) ?? columns[0]!;
    return <ul className="oc-ws-cards" aria-label={label}>
      {rows.map(row => <li key={rowKey(row)} className="oc-ws-card" data-studio={name} data-row={rowKey(row)}>
        <div className="oc-ws-card__head">{primary.cell(row)}</div>
        <dl>{columns.filter(column => column !== primary).map(column => <div key={column.key} data-col={column.key}>
          {column.header && !column.srOnly ? <dt>{column.header}</dt> : null}<dd>{column.cell(row)}</dd>
        </div>)}</dl>
      </li>)}
    </ul>;
  }
  return <table className="oc-ws-table" aria-label={label}>
    <thead><tr>{columns.map(column => <th key={column.key} scope="col" data-col={column.key} data-hide={column.hide}>{column.srOnly ? <span className="sr-only">{column.header}</span> : column.header}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={rowKey(row)} data-studio={name} data-row={rowKey(row)}>
      {columns.map(column => <td key={column.key} data-col={column.key} data-hide={column.hide}>{column.cell(row)}</td>)}
    </tr>)}</tbody>
  </table>;
}
