import { expect, test } from 'vitest';
import { z } from 'zod';
import { SERVICE_CONNECTORS, serviceConnectorSchema } from './connectors-catalog.ts';
import { SERVICE_CONNECTORS as CATALOG_VALUES } from './service-connectors.ts';

test('1차 카탈로그는 Notion 하나이고 https MCP 주소만 쓴다', () => {
  expect(SERVICE_CONNECTORS.map(c => [c.id, c.name, c.mcpUrl])).toEqual([['notion', 'Notion', 'https://mcp.notion.com/mcp']]);
  for (const c of SERVICE_CONNECTORS) expect(new URL(c.mcpUrl).protocol).toBe('https:');
});

test('Google 계열 호스트와 https 가 아닌 주소는 스키마가 거절한다', () => {
  for (const c of SERVICE_CONNECTORS) expect(c.hosts.some(h => /google|gmail|youtube|gstatic/i.test(h))).toBe(false);
  const base = { id: 'x', name: 'X', mcpUrl: 'https://mcp.example.com/mcp', auth: 'oauth', access: 'read', accountLabel: 'X', hosts: ['mcp.example.com'] };
  expect(serviceConnectorSchema.safeParse(base).success).toBe(true);
  expect(serviceConnectorSchema.safeParse({ ...base, mcpUrl: 'http://mcp.example.com/mcp' }).success).toBe(false);
  expect(serviceConnectorSchema.safeParse({ ...base, hosts: ['drive.googleapis.com'] }).success).toBe(false);
  expect(serviceConnectorSchema.safeParse({ ...base, hosts: ['mail.google.com'] }).success).toBe(false);
});

test('화면이 읽는 zod 없는 카탈로그 값은 검사한 카탈로그와 같은 값이고 스키마를 통과한다', () => {
  expect(CATALOG_VALUES).toBe(SERVICE_CONNECTORS);
  expect(Object.isFrozen(CATALOG_VALUES)).toBe(true);
  expect(z.array(serviceConnectorSchema).safeParse(CATALOG_VALUES).success).toBe(true);
});
