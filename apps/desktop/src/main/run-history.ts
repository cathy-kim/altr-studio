import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PluginRunSummary, PluginUsage, StopReason } from '@opencharacter/core/studio';

const stops: readonly StopReason[] = ['completed', 'aborted', 'error', 'max_steps', 'repeat', 'token_budget'];
const isStop = (value: unknown): value is StopReason => stops.some(stop => value === stop);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function summarize(value: unknown, modified: number): PluginRunSummary | undefined {
  if (!isObject(value) || typeof value.runId !== 'string' || !Array.isArray(value.steps)) return;
  const milliwon = isObject(value.budgetAfter) ? value.budgetAfter.milliwon : undefined;
  let creditCostMilli = 0;
  const tools = new Set<string>();
  const usage: PluginUsage = { texts: 0, images: 0, credits: 0, songs: 0 };
  let pluginId = typeof value.pluginId === 'string' ? value.pluginId : undefined;
  for (const step of value.steps) {
    if (!isObject(step) || typeof step.tool !== 'string') continue;
    tools.add(step.tool);
    const hosted = ['hosted_music', 'hosted_tts', 'hosted_sfx'].includes(step.tool) && typeof value.mediaRequestKey === 'string';
    if (hosted) pluginId ??= step.tool === 'hosted_music' ? 'bgm' : 'voice';
    if (step.status !== 'ok') continue;
    if (step.tool === value.subscriptionImageTool ||
      (pluginId === 'scene-image' && step.tool === 'scene_image') || (pluginId === 'cover' && step.tool === 'cover') ||
      (pluginId === 'builtin_webtoon-cover' && step.tool === 'webtoon_cover')) usage.images++;
    if (pluginId === 'bgm' && step.tool === 'bgm') usage.songs++;
    const actual = typeof step.costMilliwon === 'number' && Number.isSafeInteger(step.costMilliwon) && step.costMilliwon >= 0 ? step.costMilliwon : 0;
    const charged = typeof step.chargedCredits === 'number' && Number.isFinite(step.chargedCredits) && step.chargedCredits >= 0;
    const legacyCredit = hosted || (pluginId === 'voice' && ['voice_credit', 'hosted_tts', 'hosted_sfx'].includes(step.tool)) ||
      (pluginId === 'builtin_webtoon-cover' && step.tool === 'webtoon_cover_credit') || (pluginId === 'bgm' && step.tool === 'hosted_music');
    if (charged || legacyCredit) {
      usage.credits += charged ? Number(step.chargedCredits) : actual / 1000;
      creditCostMilli += actual;
    }
  }
  const legacyText = pluginId && ['humanize', 'worldbuilder', 'character-sheet', 'first-scene', 'translate', 'review', 'builtin_webnovel'].includes(pluginId);
  if (value.stop === 'completed' && (value.subscriptionText ?? legacyText)) usage.texts++;
  return {
    runId: value.runId,
    ...(pluginId && { pluginId }),
    ...(Object.values(usage).some(n => n > 0) && { usage }),
    ...(isStop(value.stop) && { stop: value.stop }),
    at: typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : modified,
    steps: value.steps.length, tools: [...tools],
    milliwon: typeof milliwon === 'number' && Number.isSafeInteger(milliwon) ? Math.max(0, milliwon - creditCostMilli) : 0,
  };
}

export async function readRunHistory(home: string): Promise<PluginRunSummary[]> {
  const dir = join(home, 'plugins', 'runs');
  const files = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const rows: PluginRunSummary[] = [];
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.json')) continue;
    try {
      const handle = await open(join(dir, file.name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 1024 * 1024) continue;
        const row = summarize(JSON.parse(await handle.readFile('utf8')), stat.mtimeMs);
        if (row && file.name === row.runId + '.json') rows.push(row);
      } finally { await handle.close(); }
    } catch (error) {
      if (error instanceof SyntaxError || ['ENOENT', 'ELOOP'].includes((error as NodeJS.ErrnoException).code ?? '')) continue;
      throw error;
    }
  }
  return rows.sort((a, b) => b.at - a.at || a.runId.localeCompare(b.runId));
}
