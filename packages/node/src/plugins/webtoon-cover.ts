import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { basename } from 'node:path';
import { coverPrompt, coverTool, getLocale, type CoverOptions, type PluginManifest, type SkillDoc, type ToolHandler } from '@opencharacter/core/studio';
import { codexImage, type ImageExec } from './codex-image.ts';
import type { CoverImage } from '../refs/import.ts';
import type { CoverCreditPort } from './cover-credit-port.ts';

export interface CoverPorts {
  onCoverGenerated?(path: string): void;
  image?: { exec?: ImageExec };
  coverRefs?: { scope: string; readImage(id: string): Promise<CoverImage> };
  coverCredit?: CoverCreditPort;
}

function coverInput(value: unknown, locale = getLocale()) {
  if (!value || typeof value !== 'object' || !('text' in value) || typeof value.text !== 'string' || value.text.length > 64_000) {
    throw new Error(nodeMessages('invalidCoverRequest'));
  }
  const refs: unknown = 'refs' in value ? value.refs : [];
  if (!Array.isArray(refs) || refs.length > 4 || !refs.every((id): id is string => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))) {
    throw new Error(nodeMessages('selectUpToFourStyleReferences'));
  }
  const options = 'cover' in value ? value.cover as CoverOptions | undefined : undefined;
  const prompt = coverPrompt(value.text, options, locale);
  return { ...prompt, tool: coverTool(options), refs: [...new Set(refs)] };
}

export function createCoverHandler(pluginId: string, skill: SkillDoc, tool: PluginManifest['tools'][number], ports: CoverPorts, locale = getLocale()): ToolHandler | undefined {
  const credit = tool.cost === 'credit';
  const provider = credit ? ports.coverCredit : undefined;
  if (credit && !provider) return;
  return {
    ...(credit && { billingPluginId: '@builtin/webtoon-cover' }),
    spec: { ...tool, pluginId, description: skill.description,
      inputSchema: { type: 'object', properties: { text: { type: 'string' }, refs: { type: 'array', items: { type: 'string' } }, cover: { type: 'object' } }, required: ['text'] } },
    estimateMilliwon(input) {
      if (coverInput(input).tool !== tool.name) throw new Error(nodeMessages('selectedGeneratorDoesNotMatchTheTool'));
      return provider?.priceMilliwon ?? 0;
    },
    resources(input) {
      const { refs } = coverInput(input);
      if (refs.length && !ports.coverRefs) throw new Error(nodeMessages('couldNotOpenTheStyleReference'));
      return refs.map(id => ({ kind: 'fs' as const, scope: 'read', path: 'refs/' + ports.coverRefs!.scope + '/' + id }));
    },
    async run(input, signal, targets = [], holdId) {
      if (provider && !holdId) throw new Error(nodeMessages('anApprovedCreditHoldIsRequired'));
      const plan = coverInput(input, locale);
      const images: CoverImage[] = [];
      for (const [index, id] of plan.refs.entries()) {
        const target = targets[index];
        if (!ports.coverRefs || target?.kind !== 'fs' || basename(target.path) !== id || basename(target.path.slice(0, -(id.length + 1))) !== ports.coverRefs.scope) {
          throw new Error(nodeMessages('anApprovedStyleReferenceIsRequired'));
        }
        images.push(await ports.coverRefs.readImage(id));
      }
      signal.throwIfAborted();
      let content: string;
      if (provider && holdId) {
        content = await provider.generate(skill.body + '\n' + plan.prompt, images, plan.format, signal, holdId);
      } else {
        content = await codexImage(skill.body, plan.prompt, signal, ports.image?.exec, images);
      }
      ports.onCoverGenerated?.(content);
      return { content: plan.summary + '\n' + content, costMilliwon: provider?.priceMilliwon ?? 0 };
    },
  };
}
