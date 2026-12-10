import type { PluginApi, ProviderId, RunEvent, StudioDrawInput, StudioDrawTarget } from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';

/** 그림 도구 실행에 쓰는 플러그인 API 조각. */
export type DrawPlugins = Pick<PluginApi, 'list' | 'plan' | 'run' | 'cancel' | 'onEvent'>;
export interface DrawHost {
  readonly plugins?: DrawPlugins;
  importImage(id: string, dataUrl: string): Promise<string>;
  /** 대상이 있는 그림을 그 대상의 버전 목록에 쌓는다(작업 상태). */
  recordImage?(packId: string, target: StudioDrawTarget, path: string): Promise<void>;
}

const PURPOSE: Record<StudioDrawTarget['kind'], string> = { character: 'character portrait', cover: 'cover image', scene: 'scene background' };

/** 그리기 입력의 글: 작가의 설명 뒤에 그림 용도(대상)·화풍·비율을 붙인다. */
export function drawPrompt(input: StudioDrawInput): string {
  const lines = [input.prompt.trim()];
  if (input.target) lines.push('Purpose: ' + PURPOSE[input.target.kind] + (input.target.kind === 'character' && input.target.expression ? ' (' + input.target.expression + ')' : ''));
  if (input.style?.trim()) lines.push('Art style: ' + input.style.trim());
  if (input.aspect) lines.push('Aspect ratio: ' + input.aspect);
  return lines.join('\n');
}

/** 팩 갤러리에 그림을 넣는 단계(studio-images.ts withGallerySave). 이 단계의 결과가 저장한 팩 경로다. */
const SAVE_TOOL = 'studio.save_image';
/** e2e 가짜 그림: 1x1 PNG. */
const FAKE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/** 실행 기록에서 실패 이유를 꺼낸다: 실패한 도구의 글, 공급자 오류 종류, 멈춘 까닭 순. */
function failure(events: readonly RunEvent[]): string {
  const tool = events.find((e): e is Extract<RunEvent, { type: 'tool' }> => e.type === 'tool' && e.result.status !== 'ok');
  if (tool?.result.content.trim()) return tool.result.content.trim();
  const done = events.find((e): e is Extract<RunEvent, { type: 'done' }> => e.type === 'done');
  return done?.record.connectorError?.kind ?? done?.stop ?? desktopMessages('couldNotPrepareImageGeneration');
}

/**
 * Studio 그림 그리기: 설치된 그림 플러그인(장면 이미지·표지·MCP 그림 도구)을 계획·실행해 팩 assets 에 넣는다.
 * 저장은 studio-images.ts 의 갤러리 저장 단계가 권한·확인을 거쳐 한다. 공급자가 못 그리면 그 이유 그대로 실패한다.
 * e2e 는 fake 로 공급자 없이 작은 PNG 를 넣는다(prompt 에 '!' 가 있으면 실패).
 */
export function createStudioDraw(host: DrawHost, options: { fake?: { ms: number } } = {}) {
  const runs = new Map<string, { abort(): void }>();
  async function fake(input: StudioDrawInput, signal: AbortSignal): Promise<string> {
    await wait(options.fake?.ms ?? 0, signal);
    signal.throwIfAborted();
    if (input.prompt.includes('!')) throw new Error(desktopMessages('couldNotPrepareImageGeneration'));
    return host.importImage(input.packId, FAKE_PNG);
  }
  async function real(input: StudioDrawInput, signal: AbortSignal): Promise<string> {
    const plugins = host.plugins;
    if (!plugins) throw new Error(desktopMessages('couldNotPrepareImageGeneration'));
    const installed = (await plugins.list()).filter(p => p.enabled && p.command);
    const tool = installed.find(p => p.imageTools?.length) ?? installed.find(p => p.id === 'scene-image');
    if (!tool?.command) throw new Error(desktopMessages('couldNotPrepareImageGeneration'));
    const plan = await plugins.plan({ text: tool.command + ' ' + drawPrompt(input), projectId: input.packId, refs: [], mentions: [],
      // ChatProviderId 중 그림 도구를 쓰는 연결은 ProviderId 다. 아니면 계획 단계가 그 이유로 거절한다.
      connection: input.provider as ProviderId, ...(tool.imageTools?.[0] ? { imageTool: tool.imageTools[0] } : {}) });
    // 계획하는 사이에 멈췄으면 그림을 그리지 않는다. 이후 멈추면 같은 신호가 플러그인 실행을 멈춘다.
    const stop = () => { void plugins.cancel(plan.runId).catch(() => undefined); };
    if (signal.aborted) { stop(); signal.throwIfAborted(); }
    signal.addEventListener('abort', stop, { once: true });
    const events: RunEvent[] = [];
    let off: () => void = () => undefined;
    try {
      const done = new Promise<void>(resolve => {
        off = plugins.onEvent(event => {
          if (event.runId !== plan.runId) return;
          events.push(event);
          if (event.type === 'done') resolve();
        });
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
      await plugins.run(plan, plan.steps.map(step => step.stepId));
      await done;
    } finally {
      // 실행이 거절(throw)돼도 구독을 남기지 않는다.
      off();
      signal.removeEventListener('abort', stop);
    }
    signal.throwIfAborted();
    const saved = events.find((e): e is Extract<RunEvent, { type: 'tool' }> => e.type === 'tool' && e.call.name === SAVE_TOOL && e.result.status === 'ok');
    if (!saved) throw new Error(failure(events));
    return saved.result.content;
  }
  return {
    async cancel(runId: string) { runs.get(runId)?.abort(); },
    async run(input: StudioDrawInput): Promise<string> {
      const controller = new AbortController();
      runs.set(input.runId, controller);
      try {
        const path = options.fake ? await fake(input, controller.signal) : await real(input, controller.signal);
        if (input.target && host.recordImage) await host.recordImage(input.packId, input.target, path);
        return path;
      } finally {
        runs.delete(input.runId);
      }
    },
  };
}
