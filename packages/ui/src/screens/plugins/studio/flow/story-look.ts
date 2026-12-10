import type { Pack } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { episodeVersions, firstClause } from '../state/node-fields.ts';
import type { FlowNode } from '../state/flow-graph.ts';
import type { FlowNodeLook } from './FlowBoard.tsx';

/**
 * Pictures and one-line notes for story graph nodes: an episode shows its picture and when it moves on,
 * an ending its condition, a person the portrait and the first line of who they are, a state value its range.
 * picked gives the picture version a node shows now (the node form flips it); without one the newest version shows.
 */
export function storyLook(pack: Pack, image: (path: string) => string, picked: (nodeId: string) => number | undefined): (node: FlowNode) => FlowNodeLook {
  return node => {
    const ref = node.ref;
    if (ref.type === 'episode') {
      const episode = pack.story?.episodes.find(e => e.id === ref.id);
      if (!episode) return {};
      const versions = episodeVersions(pack, ref.id);
      const at = Math.min(versions.length - 1, Math.max(0, picked(node.id) ?? versions.length - 1));
      const path = versions[at];
      const cond = firstClause(episode.advanceWhen);
      return { ...(path ? { image: image(path) } : {}), sub: node.kind === 'ending' ? cond : t('plugins-studio.v5NextWhen', { cond }) };
    }
    if (ref.type === 'character') {
      const character = pack.characters.find(c => c.id === ref.id);
      if (!character) return {};
      return { ...(character.portrait ? { image: image(character.portrait) } : {}), sub: firstClause(character.persona) };
    }
    if (ref.type === 'variable') {
      const v = pack.story?.variables.find(x => x.id === ref.id);
      return v ? { sub: t('plugins-studio.v5RangeSub', { min: v.min, max: v.max }) } : {};
    }
    return {};
  };
}
