import { engineMessages } from '../locale/messages/engineMessages.ts';
import { CHATGPT } from '../auth/chatgpt.ts';
import { isRecord } from '../auth/oauth.ts';
import { parseSse } from './sse.ts';
import {
  ConnectorError, defaultFetch, fetchOk,
  type ChatEvent, type ChatMessage, type ChatRequest, type Connector, type FetchLike, type TokenSource, type ToolCall, type Usage,
} from './types.ts';

function readUsage(response: unknown): Usage | undefined {
  const usage = isRecord(response) ? response.usage : undefined;
  if (!isRecord(usage)) return undefined;
  const { input_tokens: input, output_tokens: output } = usage;
  return {
    ...(typeof input === 'number' ? { input } : {}),
    ...(typeof output === 'number' ? { output } : {}),
  };
}

/** 완료된 function_call 출력 항목을 tool_call 이벤트로 옮긴다. arguments 가 JSON 이 아니면 원문을 input 으로 둔다. */
function readFunctionCall(item: unknown): ChatEvent | undefined {
  if (!isRecord(item) || item.type !== 'function_call') return undefined;
  const { call_id: callId, name, arguments: args } = item;
  if (typeof callId !== 'string' || typeof name !== 'string') return undefined;
  let input: unknown = typeof args === 'string' ? args : {};
  if (typeof args === 'string') {
    try {
      input = args === '' ? {} : JSON.parse(args);
    } catch {
      input = args;
    }
  }
  return { type: 'tool_call', id: callId, name, input };
}

function functionArguments(call: ToolCall): string {
  if (call.rawArguments !== undefined) return call.rawArguments;
  const serialized = JSON.stringify(call.input);
  return serialized === undefined ? 'null' : serialized;
}

function messageItem(message: Extract<ChatMessage, { role: 'user' | 'assistant' }>): Record<string, unknown> {
  return {
    type: 'message',
    role: message.role,
    content: [{ type: message.role === 'user' ? 'input_text' : 'output_text', text: message.content }],
  };
}

function serializeMessage(message: ChatMessage): Record<string, unknown>[] {
  if (message.role === 'tool') {
    return [{ type: 'function_call_output', call_id: message.toolCallId, output: message.content }];
  }
  if (message.role === 'user') return [messageItem(message)];
  const items: Record<string, unknown>[] = [];
  if (message.content !== '' || message.toolCalls === undefined || message.toolCalls.length === 0) {
    items.push(messageItem(message));
  }
  for (const call of message.toolCalls ?? []) {
    items.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: functionArguments(call) });
  }
  return items;
}

/** ChatGPT 구독 백엔드(Responses 형식) 연결부. */
export function createChatGPTConnector(options: { tokens: TokenSource; fetch?: FetchLike }): Connector {
  const fetch = options.fetch ?? defaultFetch();

  return {
    id: 'chatgpt',
    async *stream(req: ChatRequest, signal?: AbortSignal): AsyncIterable<ChatEvent> {
      const { accessToken, accountId } = await options.tokens.get();
      const response = await fetchOk(fetch, `${CHATGPT.baseUrl}/responses`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(accountId !== undefined ? { 'chatgpt-account-id': accountId } : {}),
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'OpenAI-Beta': 'responses=experimental',
          originator: 'codex_cli_rs',
        },
        body: JSON.stringify({
          model: req.model,
          instructions: req.system,
          input: req.messages.flatMap(serializeMessage),
          stream: true,
          store: false,
          ...(req.tools !== undefined && req.tools.length > 0
            ? {
              tools: req.tools.map((tool) => ({
                type: 'function', name: tool.name, description: tool.description, parameters: tool.inputSchema,
              })),
            }
            : {}),
        }),
        ...(signal ? { signal } : {}),
      });
      if (!response.body) throw new ConnectorError('unknown', engineMessages('emptyResponseBody'));

      for await (const event of parseSse(response.body)) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.data);
        } catch {
          continue;
        }
        if (!isRecord(parsed)) continue;
        if (parsed.type === 'response.output_text.delta' && typeof parsed.delta === 'string') {
          yield { type: 'text', delta: parsed.delta };
        } else if (parsed.type === 'response.output_item.done') {
          const call = readFunctionCall(parsed.item);
          if (call) yield call;
        } else if (parsed.type === 'response.completed') {
          const usage = readUsage(parsed.response);
          yield usage ? { type: 'done', usage } : { type: 'done' };
          return;
        } else if (parsed.type === 'response.failed' || parsed.type === 'error') {
          throw new ConnectorError('unknown', engineMessages('chatgptCouldNotFinishItsResponse'));
        }
      }
      throw new ConnectorError('network', engineMessages('theConnectionClosedBeforeChatgptFinishedResponding'));
    },
  };
}
