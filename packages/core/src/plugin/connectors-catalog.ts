import { z } from 'zod';
import { SERVICE_CONNECTORS } from './service-connectors.ts';
export { SERVICE_CONNECTORS } from './service-connectors.ts';

// 서비스 커넥터(데스크톱 로컬 OAuth 로 붙는 원격 MCP). LLM 공급자 연결("connector")과 다른 개념이라 ServiceConnector 로 부른다.
// 1차 결정(2026-12-07): Notion 하나, Google 계열 제외. 토큰은 데스크톱 밖으로 나가지 않는다.
const GOOGLE_HOST = /(^|\.)(google|googleapis|googleusercontent|gstatic|gmail|youtube)\.com$/i;

export const serviceConnectorSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  mcpUrl: z.string().url().refine(url => new URL(url).protocol === 'https:', 'mcpUrl must be https'),
  auth: z.enum(['oauth', 'api-key']),
  access: z.enum(['read', 'read-write']),
  accountLabel: z.string().min(1),
  hosts: z.array(z.string().min(1).refine(host => !GOOGLE_HOST.test(host), 'Google hosts are excluded')).min(1),
  /** 있으면 이 도구만 설치한다. 없으면 서버가 알려 준 도구 전부. */
  toolAllowlist: z.array(z.string().min(1)).min(1).optional(),
}).strict();

export type ServiceConnector = z.infer<typeof serviceConnectorSchema>;

/** 화면에 보내는 연결 상태. 토큰 값은 넣지 않는다. needsSetup 이 있으면 이 기기에서 연결할 수 없다. */
export interface ServiceConnectorStatus { id: string; connected: boolean; needsSetup?: 'keychain_required' | 'client_registration_required' }
/** 연결 동의 화면에 보이는 정보. 외부 호출 없이 카탈로그에서만 만든다. */
export interface ServiceConnectorPreview { id: string; name: string; net: string[]; accountLabel: string; access: ServiceConnector['access'] }
/** 한 번에 연결한 결과. 설치했거나 이미 설치돼 있던 플러그인 id 를 돌려준다. 토큰은 넣지 않는다. */
export interface ServiceConnectorConnectResult extends ServiceConnectorStatus { pluginId?: string }

// 카탈로그 값은 zod 없는 service-connectors.ts 에 있다(화면이 이름을 읽는다). 이 모듈을 읽을 때 형식을 검사해, 잘못 적으면 바로 실패한다.
z.array(serviceConnectorSchema).parse(SERVICE_CONNECTORS);
