import type { Pack } from '@opencharacter/core/studio';
import { expect, test } from 'vitest';
import { packToFlow } from '../../state/flow-graph.ts';
import { EXPRESSION_ORDER, appendStage, applyCharchatField, charchatFields, charchatLook, expressionSet, formatRange, parseRange } from './charchat.ts';

const expressions = { calm: 'img/calm.png', smile: 'img/smile.png', sad: 'img/sad.png', angry: 'img/angry.png', shy: 'img/shy.png', surprise: 'img/surprise.png' };
function chatPack(): Pack {
  return {
    manifest: { id: 'fixture', version: '1.0.0', name: 'fixture', kind: 'character', creator: 'me', rating: 'all', price: 0, license: 'CC-BY-4.0', recommendedProviders: [], tags: [] },
    characters: [{
      id: 'hero', name: 'Hero', persona: 'curious reporter', speech: 'fast and cheerful', greeting: 'Hello there', examples: [], portrait: 'img/portrait.png', expressions,
      arcs: [
        { id: 'a1', var: 'rapport', max: 30, text: 'polite' },
        { id: 'a2', var: 'rapport', min: 30, max: 70, text: 'friendly' },
      ],
    }],
    lore: [{ id: 'l1', keys: ['k'], content: 'c' }],
  };
}
const nodeOf = (pack: Pack, id: string) => packToFlow(pack).nodes.find(n => n.id === id)!;

test('the chat graph holds cast, greeting, stage, variable, expressions and memory nodes', () => {
  const kinds = new Set(packToFlow(chatPack()).nodes.map(n => n.kind));
  for (const k of ['cast', 'greeting', 'stage', 'variable', 'expressions', 'lore']) expect(kinds.has(k as never)).toBe(true);
});

test('ranges read and write as "min~max" text', () => {
  expect(formatRange({ min: 30, max: 70 })).toBe('30~70');
  expect(formatRange({ min: 30 })).toBe('30~');
  expect(formatRange({ max: 30 })).toBe('~30');
  expect(parseRange('30~70')).toEqual({ min: 30, max: 70 });
  expect(parseRange(' 45 ~ ')).toEqual({ min: 45 });
  expect(parseRange('~ 20')).toEqual({ max: 20 });
  expect(parseRange('50')).toEqual({ min: 50 });
  expect(parseRange('80~20')).toBeUndefined();
  expect(parseRange('abc')).toBeUndefined();
});

test('greeting node edits save to character.greeting', () => {
  const pack = chatPack();
  const node = nodeOf(pack, 'greet:hero');
  expect(charchatFields(pack, node).map(f => [f.key, f.value])).toEqual([['greeting', 'Hello there']]);
  const next = applyCharchatField(pack, node.ref, 'greeting', 'Oh, a new face?');
  expect(next.characters[0]?.greeting).toBe('Oh, a new face?');
  expect(pack.characters[0]?.greeting).toBe('Hello there');
});

test('stage node edits save the speech and the advance condition to its arc', () => {
  const pack = chatPack();
  const node = nodeOf(pack, 'stage:a2');
  expect(charchatFields(pack, node).map(f => [f.key, f.value])).toEqual([['text', 'friendly'], ['condition', '30~70']]);
  let next = applyCharchatField(pack, node.ref, 'condition', '40~90');
  next = applyCharchatField(next, node.ref, 'text', 'jokes more');
  expect(next.characters[0]?.arcs?.[1]).toEqual({ id: 'a2', var: 'rapport', min: 40, max: 90, text: 'jokes more' });
});

test('invalid or empty values leave the pack unchanged (schema needs non-empty text and a range)', () => {
  const pack = chatPack();
  const stage = nodeOf(pack, 'stage:a1');
  expect(applyCharchatField(pack, stage.ref, 'condition', 'soon')).toBe(pack);
  expect(applyCharchatField(pack, stage.ref, 'text', '   ')).toBe(pack);
  expect(applyCharchatField(pack, nodeOf(pack, 'greet:hero').ref, 'greeting', '')).toBe(pack);
});

test('cast node edits persona and speech', () => {
  const pack = chatPack();
  const node = nodeOf(pack, 'cast:hero');
  expect(charchatFields(pack, node).map(f => f.key)).toEqual(['persona', 'speech']);
  expect(applyCharchatField(pack, node.ref, 'speech', 'slow').characters[0]?.speech).toBe('slow');
});

test('appending a stage adds an arc after the last one that opens where the last closes', () => {
  const { pack, nodeId } = appendStage(chatPack(), 'hero', 'new stage');
  const arcs = pack.characters[0]?.arcs ?? [];
  expect(arcs).toHaveLength(3);
  expect(arcs[2]).toMatchObject({ var: 'rapport', min: 70, text: 'new stage' });
  expect(nodeId).toBe('stage:' + arcs[2]?.id);
  expect(packToFlow(pack).edges.map(e => e.from + '>' + e.to)).toContain('stage:a2>' + nodeId);
});

test('the first stage of a character without arcs starts at zero', () => {
  const base = chatPack();
  const pack = { ...base, characters: [{ ...base.characters[0]!, arcs: undefined }] };
  const out = appendStage(pack, 'hero', 'first');
  expect(out.pack.characters[0]?.arcs).toEqual([{ id: 'stage-1', var: 'rapport', min: 0, text: 'first' }]);
});

test('expressions come in the fixed six order', () => {
  expect(EXPRESSION_ORDER).toEqual(['calm', 'smile', 'sad', 'angry', 'shy', 'surprise']);
  expect(expressionSet(chatPack().characters[0]!).map(e => e.path)).toEqual(EXPRESSION_ORDER.map(k => expressions[k]));
  expect(expressionSet({ ...chatPack().characters[0]!, expressions: undefined })).toEqual([]);
});

test('look gives greeting the calm face, stages their range, cast the portrait', () => {
  const pack = chatPack();
  const look = charchatLook(pack, path => 'pack://' + path);
  expect(look(nodeOf(pack, 'greet:hero')).image).toBe('pack://img/calm.png');
  expect(look(nodeOf(pack, 'stage:a2')).sub).toBe('rapport 30~70');
  expect(look(nodeOf(pack, 'cast:hero')).image).toBe('pack://img/portrait.png');
  expect(look(nodeOf(pack, 'face:hero')).image).toBe('pack://img/shy.png');
});
