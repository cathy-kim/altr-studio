import type { ToolDef } from '../connectors/types.ts';
import type { ProviderId } from '@brnd-corp/altr-pack';
import type { StoredToken } from '../auth/token-source.ts';

export const MCP_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const MCP_LEGACY_VERSION = '2024-11-05' as const;
export type JsonRpcMessage = {
  jsonrpc: '2.0';
  id?: string | number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
};
export interface McpTransport {
  send(msg: JsonRpcMessage, signal?: AbortSignal): Promise<JsonRpcMessage | undefined>;
  close(): Promise<void>;
}
export interface McpClient {
  initialize(signal?: AbortSignal): Promise<{ protocolVersion: string; serverInfo: { name: string; version?: string } }>;
  listTools(signal?: AbortSignal): Promise<(ToolDef & { effectHint?: 'read' | 'write' | 'delete' })[]>;
  callTool(name: string, args: unknown, signal?: AbortSignal): Promise<{ content: string; isError: boolean }>;
  ping(): Promise<void>;
  close(): Promise<void>;
}
const notImplemented = (node: string): never => { throw new Error(`NOT_IMPLEMENTED:${node}`); };
export function createMcpClient(transport: McpTransport): McpClient {
  void transport;
  return notImplemented('createMcpClient');
}
export type ClientRegistration =
  | { method: 'dcr'; clientId: string; clientSecret?: string }
  | { method: 'cimd'; clientId: string }
  | { method: 'preregistered'; clientId: string }
  | { method: 'api-key' };
export interface UrlPolicy { allow(url: string): Promise<boolean> | boolean }
export interface McpAuthDiscovery { resource: string; resourceMetadataUrl: string; authorizationServer: string; asMetadata: Record<string, unknown> }
export type SecretKey = ProviderId | `mcp:${string}:${string}`;
export interface McpStoredToken extends StoredToken {
  mcpBinding?: { resource: string; issuer: string; clientId: string };
  mcpConnection?: { id: string; url: string; oauth?: { challenge: string; registration: ClientRegistration } };
}
export interface SecretStore {
  load(key: SecretKey): Promise<McpStoredToken | null>;
  save(key: SecretKey, token: McpStoredToken): Promise<void>;
  /** 한 키의 토큰을 지운다. 없으면 아무것도 하지 않는다. */
  remove(key: SecretKey): Promise<void>;
}
export { discoverMcpAuth, registerClient, mcpAuthorizeUrl, mcpExchangeCode, mcpRefresh, mcpRevoke } from './oauth.ts';
