import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { approvePlan, canonicalJson, createPlan, createToolGateway, type InstalledPlugin,
  type MediaInput, type MediaOrder, type MediaQuote, type RunAllowance, type ToolHandler } from '@opencharacter/core/studio';

interface MediaService {
  quote(input: MediaInput): Promise<MediaQuote>;
  generate(order: MediaOrder): Promise<{ audio: string }>;
}

interface Reservation {
  order: MediaOrder;
  plugin: InstalledPlugin;
  result?: Promise<{ audio: string }>;
  running?: boolean;
}

export function hostedMediaRuns(home: string, service: MediaService, authorize: (input: MediaInput) => Promise<InstalledPlugin>,
  current: (id: string) => InstalledPlugin | undefined, beforeRun?: (plugin: InstalledPlugin, signal: AbortSignal, run: RunAllowance) => Promise<void>) {
  const quotes = new Map<string, Reservation>();
  async function execute({ order, plugin }: Reservation) {
    const controller = new AbortController();
    await beforeRun?.(plugin, controller.signal, { model: order.quote.model, operation:order.kind,
      quantity: order.kind === 'music' ? desktopMessages('upToOneMusicTrack') : desktopMessages('upToOneAudioFile'), capKrw: 0, capCredits: order.quote.total });
    const runId = randomUUID(), tool = 'hosted_' + order.kind;
    const estimate = order.quote.total * 1000;
    const handler: ToolHandler = {
      spec: { pluginId: plugin.id, name: tool, description: desktopMessages('opencharacterHosting'), cost: 'credit', effect: 'write', inputSchema: {} },
      resources: () => [], estimateMilliwon: () => estimate,
      async run() {
        await authorize(order);
        try {
          const result = await service.generate(order);
          return { content: result.audio, costMilliwon: estimate };
        } catch (cause) {
          return { content: cause instanceof Error ? cause.message : desktopMessages('couldNotConnectToTheMediaServer'), isError: true };
        }
      },
    };
    const handlers = new Map([[tool, handler]]);
    const plan = createPlan(runId, tool, [{ tool, input: {} }], handlers);
    const gateway = createToolGateway({
      plugins: () => {
        const installed = current(plugin.id);
        return installed?.enabled && installed.installedAt === plugin.installedAt &&
          canonicalJson(installed.granted) === canonicalJson(plugin.granted) ? [installed] : [];
      },
      handlers, serverBilledHandler: handler, now: Date.now,
      budget: { maxSteps: 1, maxRepeat: 2, maxInputTokens: 4000, deadlineMs: 150_000, capMilliwon: estimate },
      connection: { canRun: (id, connection) => id === plugin.id && connection === 'oc-hosted' },
      entitlements: { has: id => id === plugin.id }, checkFs: () => ({ ok: false }), checkNet: async () => ({ ok: false }),
      approvals: { request: async req => ({ requestId: req.id, decision:
        req.runId === runId && req.pluginId === plugin.id && req.stepId === plan.steps[0]?.stepId &&
        req.tool === tool && req.cost === 'credit' && req.capMilliwon === estimate ? 'approve' : 'deny' }) },
    });
    const ctx = gateway.assignStep({ runId, plugin, plan: approvePlan(plan, [], Date.now()), connection: 'oc-hosted' }, tool);
    const result = await gateway.call(ctx, { id: ctx.idempotencyKey, name: tool, input: {} }, controller.signal);
    const record = gateway.finish!(runId, result.status === 'ok' ? 'completed' : 'error');
    const dir = join(home, 'plugins', 'runs');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(join(dir, runId + '.json'), JSON.stringify({ ...record, at: Date.now(), pluginId: plugin.id,
      mediaRequestKey: order.idempotencyKey }), { mode: 0o600, flag: 'wx' });
    if (result.status !== 'ok') throw new Error(desktopMessages('hostedExecutionFailed') + result.content);
    return { audio: result.content };
  }
  return {
    async mediaQuote(input: MediaInput) {
      const plugin = await authorize(input);
      const order = { ...input, quote: await service.quote(input), idempotencyKey: randomUUID() };
      if (order.quote.kind !== input.kind || !order.quote.model?.trim()) throw new Error(desktopMessages('reviewTheHostedQuoteWithTheSpecifiedModelAnd'));
      if (quotes.size >= 32) {
        const oldest = [...quotes].find(([, entry]) => !entry.running);
        if (!oldest) throw new Error(desktopMessages('tooManyMediaRequestsInProgress'));
        quotes.delete(oldest[0]);
      }
      quotes.set(order.idempotencyKey, { plugin, order });
      return structuredClone(order);
    },
    async mediaGenerate(input: MediaOrder) {
      const saved = quotes.get(input.idempotencyKey);
      if (!saved || canonicalJson(input) !== canonicalJson(saved.order)) throw new Error(desktopMessages('reviewTheDisplayedHostingQuote'));
      await authorize(saved.order);
      if (!saved.result) {
        saved.running = true;
        saved.result = execute(saved).catch(error => { saved.result = undefined; throw error; })
          .finally(() => { saved.running = false; });
      }
      return saved.result;
    },
  };
}
