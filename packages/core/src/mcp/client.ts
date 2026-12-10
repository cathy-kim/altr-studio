import { engineMessages, EngineMessageError } from '../locale/messages/engineMessages.ts';
import { legacyMode, McpHttpError } from './remote-http.ts';
import { JsonRpcErrorCode, JsonRpcProtocolError, notification, publicToolError, request, type JsonRpcMessage } from './jsonrpc.ts';
import { MCP_LEGACY_VERSION, MCP_VERSIONS, type McpClient, type McpTransport } from './types.ts';

export const MCP_TOOL_LIST_LIMITS = { maxPages: 100, maxTools: 1000 } as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function protocolError(message: JsonRpcMessage): never {
  if (message.error) {
    const code = Object.values(JsonRpcErrorCode).find(known => known === message.error?.code) ?? JsonRpcErrorCode.INTERNAL_ERROR;
    throw new JsonRpcProtocolError(code, engineMessages('mcpRequestFailed'));
  }
  throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('invalidMcpResponse'));
}

function readResponse(message: JsonRpcMessage | undefined): JsonRpcMessage {
  if (!message) throw new JsonRpcProtocolError(JsonRpcErrorCode.INTERNAL_ERROR, engineMessages('mcpTransportReturnedNoResponse'));
  if (message.error) protocolError(message);
  if (!('result' in message)) throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpResponseHasNoResult'));
  return message;
}

function resultRecord(message: JsonRpcMessage): Record<string, unknown> {
  if (!isRecord(message.result)) throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpResultIsNotAnObject'));
  return message.result;
}

export function createMcpClient(transport: McpTransport): McpClient {
  let nextId = 1;
  let initialized = false;
  let closed = false;

  async function send(message: JsonRpcMessage, signal?: AbortSignal) {
    try {
      return await transport.send(message, signal);
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw new DOMException(engineMessages('theOperationWasAborted'), 'AbortError');
      }
      const failure = new JsonRpcProtocolError(JsonRpcErrorCode.INTERNAL_ERROR, engineMessages('mcpTransportFailed'));
      if (error instanceof McpHttpError) Object.assign(failure, { status: error.status });
      throw failure;
    }
  }

  const call = async (method: string, params?: unknown, signal?: AbortSignal): Promise<JsonRpcMessage> => {
    if (closed) throw new EngineMessageError('mcpClientIsClosed');
    const id = nextId++;
    const message = await send(request(id, method, params), signal);
    if (message?.id !== id) throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpResponseIdDoesNotMatchRequest'));
    return readResponse(message);
  };

  return {
    async initialize(signal) {
      const message = await call('initialize', {
        protocolVersion: MCP_VERSIONS[0],
        protocolVersions: [...MCP_VERSIONS],
        capabilities: {},
        clientInfo: { name: 'ALTR Studio', version: '0.0.0' },
      }, signal);
      const result = resultRecord(message);
      const protocolVersion = result.protocolVersion;
      const legacy = legacyMode in transport && transport[legacyMode] === true;
      if (typeof protocolVersion !== 'string' || !(legacy ? protocolVersion === MCP_LEGACY_VERSION : MCP_VERSIONS.some(v => v === protocolVersion))) {
        throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpServerSelectedAnUnsupportedProtocolVersion'));
      }
      const serverInfo = result.serverInfo;
      if (!isRecord(serverInfo) || typeof serverInfo.name !== 'string') {
        throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpServerinfoIsMissing'));
      }
      const serverName = serverInfo.name;
      await send(notification('notifications/initialized'), signal);
      initialized = true;
      return {
        protocolVersion,
        serverInfo: { name: serverName, ...(typeof serverInfo.version === 'string' ? { version: serverInfo.version } : {}) },
      };
    },
    async listTools(signal) {
      if (!initialized) throw new EngineMessageError('mcpClientIsNotInitialized');
      const tools: Awaited<ReturnType<McpClient['listTools']>> = [];
      let cursor: string | undefined;
      const seenCursors = new Set<string>();
      let pages = 0;
      do {
        pages += 1;
        if (pages > MCP_TOOL_LIST_LIMITS.maxPages) {
          throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpToolsListPageLimitExceeded'));
        }
        const message = await call('tools/list', cursor === undefined ? {} : { cursor }, signal);
        const result = resultRecord(message);
        if (!Array.isArray(result.tools)) throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpToolsListResultIsInvalid'));
        for (const tool of result.tools) {
          if (!isRecord(tool) || typeof tool.name !== 'string' || !isRecord(tool.inputSchema)) {
            throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpToolDefinitionIsInvalid'));
          }
          const hint = isRecord(tool.annotations) ? tool.annotations : undefined;
          tools.push({ name: tool.name, description: typeof tool.description === 'string' ? tool.description : '', inputSchema: tool.inputSchema,
            ...(hint && { effectHint: hint.readOnlyHint === true ? 'read' : hint.destructiveHint === false ? 'write' : 'delete' }) });
          if (tools.length > MCP_TOOL_LIST_LIMITS.maxTools) {
            throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpToolsListToolLimitExceeded'));
          }
        }
        cursor = typeof result.nextCursor === 'string' ? result.nextCursor : undefined;
        if (cursor !== undefined) {
          if (seenCursors.has(cursor)) throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpToolsListCursorRepeated'));
          seenCursors.add(cursor);
        }
      } while (cursor !== undefined);
      return tools;
    },
    async callTool(name, args, signal) {
      if (!initialized) throw new EngineMessageError('mcpClientIsNotInitialized');
      const message = await call('tools/call', { name, arguments: args }, signal);
      const result = resultRecord(message);
      if (result.isError !== undefined && typeof result.isError !== 'boolean') throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('invalidToolResult'));
      if (result.isError === true) {
        const first = Array.isArray(result.content) && result.content.length === 1 ? result.content[0] : undefined;
        return { content: publicToolError(isRecord(first) && first.type === 'text' ? first.text : undefined), isError: true };
      }
      if (!Array.isArray(result.content)) throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('mcpToolsCallResultIsInvalid'));
      const content = result.content.map((item) => {
        if (!isRecord(item)) return JSON.stringify(item);
        return typeof item.text === 'string' ? item.text : JSON.stringify(item);
      }).join('\n');
      return { content, isError: false };
    },
    async ping() {
      if (!initialized) throw new EngineMessageError('mcpClientIsNotInitialized');
      await call('ping', {});
    },
    async close() {
      if (closed) return;
      await transport.close();
      closed = true;
    },
  };
}
