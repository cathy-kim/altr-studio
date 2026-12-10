import { engineMessages, EngineMessageError } from '../locale/messages/engineMessages.ts';
import type { ToolDef } from '../connectors/types.ts';
import { errorResponse, JsonRpcErrorCode, type JsonRpcMessage, publicToolError, response, validateMessage } from './jsonrpc.ts';
import { compileInputSchema } from './input-schema.ts';
import { MCP_VERSIONS } from './types.ts';

/** MCP 도구 결과의 콘텐츠 블록. 이미지는 base64 데이터다. */
export type McpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

/** 텍스트 하나보다 많은 것을 돌려주는 도구 결과(이미지·구조화 값·MCP Apps 메타). */
export interface McpRichResult {
  blocks: McpContentBlock[];
  structuredContent?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  isError?: false;
}

export type McpToolResult = { content: string; isError: boolean } | McpRichResult;

export interface McpTool extends ToolDef {
  title?: string;
  annotations?: Record<string, unknown>;
  /** tools/list 에 그대로 실린다. MCP Apps 는 `{ ui: { resourceUri } }` 를 쓴다. */
  _meta?: Record<string, unknown>;
  call(args: unknown): Promise<McpToolResult> | McpToolResult;
}

/** resources/list·resources/read 로 내주는 정적 자원(MCP Apps 의 ui:// 화면 등). */
export interface McpResource {
  uri: string;
  name: string;
  mimeType: string;
  description?: string;
  read(): Promise<{ text: string; meta?: Record<string, unknown> }> | { text: string; meta?: Record<string, unknown> };
}

export interface McpServerOptions {
  name: string;
  version?: string;
  protocolVersions?: readonly string[];
  tools?: readonly McpTool[];
  resources?: readonly McpResource[];
  /** initialize 응답의 instructions. */
  instructions?: string;
  pageSize?: number;
  /**
   * 도구가 돌려준 오류 문구를 그대로 보인다. 기본은 끔: 외부 플러그인 오류가 새지 않게 'Tool failed' 로 가린다.
   * 문구를 서버가 직접 쓰는 도구 묶음(작품 연결 등)만 켠다.
   */
  exposeToolErrors?: boolean;
}

export interface McpServer {
  handle(message: JsonRpcMessage, signal?: AbortSignal): Promise<JsonRpcMessage | undefined>;
  close(): Promise<void>;
}

interface InitializeParams {
  protocolVersion?: unknown;
  protocolVersions?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function negotiate(params: unknown, supported: readonly string[]): string | undefined {
  if (!isRecord(params)) return undefined;
  const initialize = params as InitializeParams;
  const requested = typeof initialize.protocolVersion === 'string' ? [initialize.protocolVersion] : [];
  const offered = Array.isArray(initialize.protocolVersions)
    ? initialize.protocolVersions.filter((value): value is string => typeof value === 'string')
    : [];
  return [...requested, ...offered].find((version) => supported.includes(version));
}

export function createMcpServer(options: McpServerOptions): McpServer {
  const supported = options.protocolVersions ?? MCP_VERSIONS;
  const tools = (options.tools ?? []).map(tool => ({ tool, accepts: compileInputSchema(tool.inputSchema) }));
  const resources = options.resources ?? [];
  let initialized = false;
  let closed = false;

  return {
    async handle(message, signal) {
      if (closed) throw new EngineMessageError('mcpServerIsClosed');
      if (signal?.aborted) throw new DOMException(engineMessages('theOperationWasAborted'), 'AbortError');
      validateMessage(message);
      if (message.id === undefined) return;
      const errorFor = (code: number, text: string) => errorResponse(message.id, code, text);
      if (!message.method) return errorFor(JsonRpcErrorCode.INVALID_REQUEST, 'Invalid request');
      if (message.params !== undefined && !isRecord(message.params)) {
        return errorFor(JsonRpcErrorCode.INVALID_PARAMS, 'Invalid parameters');
      }

      if (message.method === 'initialize') {
        const protocolVersion = negotiate(message.params, supported);
        if (!protocolVersion) return errorFor(JsonRpcErrorCode.INVALID_REQUEST, 'No compatible MCP protocol version');
        initialized = true;
        return response(message.id, {
          protocolVersion,
          capabilities: { tools: {}, ...(resources.length > 0 ? { resources: {} } : {}) },
          serverInfo: { name: options.name, ...(options.version === undefined ? {} : { version: options.version }) },
          ...(options.instructions === undefined ? {} : { instructions: options.instructions }),
        });
      }
      if (message.method === 'notifications/initialized') return errorFor(JsonRpcErrorCode.INVALID_REQUEST, 'Expected notification');
      if (!initialized) return errorFor(JsonRpcErrorCode.INVALID_REQUEST, 'Server is not initialized');
      if (message.method === 'ping') return response(message.id, {});
      if (message.method === 'tools/list') {
        const params = message.params;
        const cursor = isRecord(params) && params.cursor !== undefined ? params.cursor : undefined;
        const start = cursor === undefined ? 0 : typeof cursor === 'string' && /^\d+$/.test(cursor) ? Number(cursor) : -1;
        if (start < 0 || start > tools.length) return errorFor(JsonRpcErrorCode.INVALID_PARAMS, 'Invalid tools/list cursor');
        const pageSize = options.pageSize === undefined ? tools.length : Math.max(1, Math.floor(options.pageSize));
        const page = tools.slice(start, start + pageSize).map(({ tool: { call: _call, ...definition } }) => definition);
        const next = start + pageSize < tools.length ? String(start + pageSize) : undefined;
        return response(message.id, { tools: page, ...(next === undefined ? {} : { nextCursor: next }) });
      }
      if (message.method === 'tools/call') {
        const params = message.params;
        if (!isRecord(params) || typeof params.name !== 'string') {
          return errorFor(JsonRpcErrorCode.INVALID_PARAMS, 'tools/call requires a tool name');
        }
        const entry = tools.find(({ tool }) => tool.name === params.name);
        if (!entry) return errorFor(JsonRpcErrorCode.INVALID_PARAMS, 'Unknown tool');
        const args = Object.hasOwn(params, 'arguments') ? params.arguments : {};
        if (!isRecord(args) || !entry.accepts(args)) return errorFor(JsonRpcErrorCode.INVALID_PARAMS, 'Invalid tool arguments');
        try {
          const result = await entry.tool.call(args);
          if ('blocks' in result) {
            return response(message.id, {
              content: result.blocks,
              ...(result.structuredContent === undefined ? {} : { structuredContent: result.structuredContent }),
              ...(result.meta === undefined ? {} : { _meta: result.meta }),
              isError: false,
            });
          }
          return response(message.id, {
            content: [{ type: 'text', text: result.isError && !options.exposeToolErrors ? publicToolError(result.content) : result.content }],
            isError: result.isError,
          });
        } catch {
          return response(message.id, {
            content: [{ type: 'text', text: 'Tool failed' }],
            isError: true,
          });
        }
      }
      if (message.method === 'resources/list') {
        return response(message.id, {
          resources: resources.map(({ uri, name, mimeType, description }) =>
            ({ uri, name, mimeType, ...(description === undefined ? {} : { description }) })),
        });
      }
      if (message.method === 'resources/templates/list') return response(message.id, { resourceTemplates: [] });
      if (message.method === 'resources/read') {
        const params = message.params;
        const resource = isRecord(params) && typeof params.uri === 'string'
          ? resources.find(entry => entry.uri === params.uri) : undefined;
        if (!resource) return errorFor(JsonRpcErrorCode.INVALID_PARAMS, 'Unknown resource');
        try {
          const { text, meta } = await resource.read();
          return response(message.id, {
            contents: [{ uri: resource.uri, mimeType: resource.mimeType, text, ...(meta === undefined ? {} : { _meta: meta }) }],
          });
        } catch {
          return errorFor(JsonRpcErrorCode.INTERNAL_ERROR, 'Resource failed');
        }
      }
      if (message.method === 'prompts/list') return response(message.id, { prompts: [] });
      return errorFor(JsonRpcErrorCode.METHOD_NOT_FOUND, 'Method not found');
    },
    async close() {
      closed = true;
    },
  };
}
