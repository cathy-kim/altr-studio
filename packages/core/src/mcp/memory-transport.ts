import { engineMessages, EngineMessageError } from '../locale/messages/engineMessages.ts';
import type { McpServer } from './server.ts';
import type { JsonRpcMessage, McpTransport } from './types.ts';

export interface MemoryTransportPair {
  clientTransport: McpTransport;
  serverTransport: McpTransport;
  messages: JsonRpcMessage[];
}

export function createMemoryTransportPair(server: McpServer): MemoryTransportPair {
  let closed = false;
  const messages: JsonRpcMessage[] = [];
  const clientTransport: McpTransport = {
    async send(message, signal) {
      if (closed) throw new EngineMessageError('mcpMemoryTransportIsClosed');
      if (signal?.aborted) throw new DOMException(engineMessages('theOperationWasAborted'), 'AbortError');
      messages.push(message);
      return server.handle(message, signal);
    },
    async close() {
      if (closed) return;
      closed = true;
      await server.close();
    },
  };
  const serverTransport: McpTransport = {
    async send(_message) {
      if (closed) throw new EngineMessageError('mcpMemoryTransportIsClosed');
      return undefined;
    },
    async close() {
      closed = true;
    },
  };
  return { clientTransport, serverTransport, messages };
}

export const createInMemoryTransportPair = createMemoryTransportPair;
