import type { FlowNodeKind } from '../../state/flow-graph.ts';

/** The texts a node form can edit. Which of them a node has depends on its kind. */
export type NodeFieldKey = 'prompt' | 'summary' | 'script' | 'cond' | 'choice' | 'range';
export type NodeFieldValues = Partial<Readonly<Record<NodeFieldKey, string>>>;

const ORDER: readonly NodeFieldKey[] = ['prompt', 'summary', 'script', 'cond', 'choice'];

const BY_KIND: Readonly<Record<FlowNodeKind, readonly NodeFieldKey[]>> = {
  episode: ORDER,
  ending: ORDER,
  cast: ['prompt', 'summary', 'script'],
  greeting: ['script'],
  stage: ['summary', 'script', 'cond'],
  variable: ['range'],
  expressions: ['summary'],
  lore: ['summary'],
};

/** The fields a node of this kind can carry, in the order the form shows them. */
export function fieldsFor(kind: FlowNodeKind): readonly NodeFieldKey[] {
  return BY_KIND[kind];
}

/** The fields the form shows: the ones the kind carries and the owner gave a value for (an empty string still shows). */
export function shownFields(kind: FlowNodeKind, values: NodeFieldValues): readonly NodeFieldKey[] {
  return fieldsFor(kind).filter(key => values[key] !== undefined);
}

/** Message key of a field label. The script field reads as speech on a person, the first line on a greeting. */
export function fieldLabelKey(kind: FlowNodeKind, key: NodeFieldKey): string {
  switch (key) {
    case 'prompt': return 'plugins-studio.v5FieldImagePrompt';
    case 'summary': return 'plugins-studio.v5FieldSummary';
    case 'cond': return 'plugins-studio.v5FieldAdvance';
    case 'choice': return 'plugins-studio.v5FieldChoice';
    case 'range': return 'plugins-studio.v5FieldRange';
    case 'script': return scriptLabelKey(kind);
  }
}

function scriptLabelKey(kind: FlowNodeKind): string {
  if (kind === 'cast') return 'plugins-studio.v5FieldSpeech';
  if (kind === 'greeting') return 'plugins-studio.v5FieldGreeting';
  if (kind === 'stage') return 'plugins-studio.v5FieldStageSpeech';
  return 'plugins-studio.v5FieldScript';
}

/** An episode asks how to fix "this episode"; every other node asks about "this item". */
export function askPlaceholderKey(kind: FlowNodeKind): string {
  return kind === 'episode' ? 'plugins-studio.v5AskEpisode' : 'plugins-studio.v5AskItem';
}
