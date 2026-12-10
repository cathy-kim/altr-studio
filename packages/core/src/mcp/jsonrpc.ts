import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { JsonRpcMessage } from './types.ts';

export { MCP_LEGACY_VERSION, MCP_VERSIONS } from './types.ts';
export type { JsonRpcMessage } from './types.ts';

export const JsonRpcErrorCode = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

const publicSkipReasons = new Set([
  'skipped: deny', 'skipped: timeout', 'skipped: aborted', 'skipped: error',
  'skipped: max_steps', 'skipped: repeat', 'skipped: credit_unavailable', 'skipped: cost_budget',
  'skipped: unavailable', 'skipped: insufficient_credit', 'skipped: hold_exceeds_cap',
]);

export function publicToolError(content: unknown): string {
  return typeof content === 'string' && publicSkipReasons.has(content) ? content : 'Tool failed';
}

export class JsonRpcProtocolError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'JsonRpcProtocolError';
    this.code = code;
    this.data = data;
  }
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string | number {
  return typeof value === 'string' || Number.isSafeInteger(value);
}

export function validateMessage(value: unknown): asserts value is JsonRpcMessage {
  if (!isRecord(value) || value.jsonrpc !== '2.0') {
    throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('invalidJsonRpcRequest'));
  }
  if ('id' in value && value.id !== undefined && !isId(value.id)) {
    throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('invalidJsonRpcId'));
  }
  const hasMethod = typeof value.method === 'string';
  const hasResult = 'result' in value;
  const hasError = 'error' in value;
  if (hasMethod === (hasResult || hasError) || (hasResult && hasError)) {
    throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('invalidJsonRpcMessage'));
  }
  if (hasError) {
    const error = value.error;
    if (!isRecord(error) || typeof error.code !== 'number' || typeof error.message !== 'string') {
      throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('invalidJsonRpcError'));
    }
  }
  if (!hasMethod && !('id' in value)) {
    throw new JsonRpcProtocolError(JsonRpcErrorCode.INVALID_REQUEST, engineMessages('responseIsMissingAnId'));
  }
}

export function encodeJsonRpc(message: JsonRpcMessage): string {
  validateMessage(message);
  return JSON.stringify(message);
}

export function decodeJsonRpc(input: string): JsonRpcMessage {
  let value: unknown;
  try {
    value = JSON.parse(input) as unknown;
  } catch {
    throw new JsonRpcProtocolError(JsonRpcErrorCode.PARSE_ERROR, engineMessages('parseError'));
  }
  validateMessage(value);
  return value;
}

export const encodeMessage = encodeJsonRpc;
export const decodeMessage = decodeJsonRpc;

export function request(id: string | number, method: string, params?: unknown): JsonRpcMessage {
  return { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) };
}

export function notification(method: string, params?: unknown): JsonRpcMessage {
  return { jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) };
}

export function response(id: string | number, result: unknown): JsonRpcMessage {
  return { jsonrpc: '2.0', id, result };
}

export function errorResponse(id: string | number | undefined, code: number, message: string): JsonRpcMessage {
  return { jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code, message } };
}
