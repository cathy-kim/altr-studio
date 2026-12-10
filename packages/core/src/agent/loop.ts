import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import type { ChatMessage, Connector, ToolCall } from '../connectors/types.ts';
import { ConnectorError } from '../connectors/types.ts';
import { abortable } from '../mcp/remote-http.ts';
import { timedSignal } from './gateway.ts';
import type { Executor, RunRecord, StopReason } from './types.ts';

export function createLoopExecutor(connector: Connector): Executor {
  return { kind: 'loop', async *run({ plan, gateway, system, messages, model }, parent) {
    const { runId } = plan;
    if (!gateway.plugins || !gateway.admitInput || !gateway.remainingMs || !gateway.rejectCall || !gateway.finish)
      throw new EngineMessageError('nativeLoopRequiresInstalledPluginsRunBudgetsAndCall');
    const deadline = timedSignal(parent, gateway.remainingMs(runId));
    const { signal } = deadline;
    let history: ChatMessage[] = [...messages];
    let stop: StopReason = 'aborted';
    let record: RunRecord;
    let error: RunRecord['connectorError'];
    try {
      turns: while (!signal.aborted) {
        const plugins = gateway.plugins();
        const tools = plugins.flatMap(plugin => gateway.tools({ runId, plugin, connection: connector.id }));
        const request = { model, system, messages: history, tools };
        const tokens = Math.ceil(JSON.stringify(request).length / 3);
        const limit = gateway.admitInput(runId, tokens);
        if (limit) { stop = limit; break; }
        const calls: ToolCall[] = [];
        let content = '';
        let complete = false;
        const stream = connector.stream(request, signal)[Symbol.asyncIterator]();
        try {
          while (!signal.aborted) {
            const next = await abortable(signal, () => stream.next());
            if (next.done) break;
            const event = next.value;
            if (event.type === 'done') { complete = true; break; }
            if (event.type === 'tool_call') {
              calls.push({ id: event.id, name: event.name, input: event.input });
            } else {
              content += event.delta;
              yield event;
            }
          }
        } finally { void stream.return?.().catch(() => {}); }
        if (!complete || signal.aborted) { stop = 'error'; break; }
        if (!calls.length) { stop = 'completed'; break; }
        if (new Set(calls.map(c => c.id)).size !== calls.length) { stop = 'error'; break; }
        history = [...history, { role: 'assistant', content, toolCalls: calls }];
        for (const call of calls) {
          const spec = tools.find(t => t.name === call.name);
          const plugin = plugins.find(p => p.id === spec?.pluginId);
          if (signal.aborted) break turns;
          const result = plugin
            ? await gateway.call(gateway.assignStep({ runId, plugin, plan, connection: connector.id }, call.name), call, signal)
            : await gateway.rejectCall(runId, call, signal);
          history.push({ role: 'tool', toolCallId: call.id, name: call.name, content: result.content, isError: result.isError });
          yield { type: 'tool', call, result };
          const reason = gateway.log(runId).stop;
          if (reason) { stop = reason; break turns; }
        }
      }
    } catch (cause) {
      if (cause instanceof ConnectorError) error = { kind: cause.kind, resetAt: cause.resetAt };
      stop = 'error';
    } finally {
      deadline.close();
      if (signal.aborted) stop = 'aborted';
      record = gateway.finish(runId, stop, error);
    }
    yield { type: 'done', stop: record.stop ?? stop, record };
  } };
}
