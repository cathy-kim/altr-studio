// 서비스 커넥터 카탈로그 값(zod 없음). 화면(렌더러)은 이름을 읽는다. 형식 검사는 connectors-catalog.ts 가 모듈을 읽을 때 한다.
import type { ServiceConnector } from './connectors-catalog.ts';

export const SERVICE_CONNECTORS: readonly ServiceConnector[] = Object.freeze([
  { id: 'notion', name: 'Notion', mcpUrl: 'https://mcp.notion.com/mcp', auth: 'oauth', access: 'read-write',
    accountLabel: 'Notion workspace', hosts: ['mcp.notion.com'] },
]);
