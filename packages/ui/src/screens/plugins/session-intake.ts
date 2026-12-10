import { replyStatus } from './project-runs.ts';
import { STOP_LABELS } from '../../labels.ts';
import type { ReplyOutcome, StudioReply } from './project-runs.ts';
import type { SessionCard, SessionPointer } from './session-cards.ts';
import { blocksText, proposalsFromReply, readDoc, setProposal, storedDoc, writeDoc } from './session-docs.ts';

/** 카드 한 장을 '가리킨 결과물'로 바꾼다. 문서는 지금 고치고 있는 글 전체를, 이미지는 만든 요청을 담는다. */
export function pointerForCard(card: SessionCard, projectId: string): SessionPointer {
  if (card.kind === 'image') return { id: card.id, cardId: card.id, kind: 'image', title: card.title, ...(card.prompt && { prompt: card.prompt }) };
  // 제안이 돌아올 때 어느 문단에 붙일지 알아야 하므로, 가리키는 순간 문서를 저장해 문단 번호를 고정한다.
  const doc = readDoc(projectId, card.id, card.text ?? '');
  if (!storedDoc(projectId, card.id)) writeDoc(projectId, card.id, doc);
  return { id: card.id, cardId: card.id, kind: 'doc', title: card.title, text: blocksText(doc.blocks), blockIds: [] };
}

/**
 * 문서를 고쳐 달라고 한 실행이 끝나면 답이 어디로 가는지 정한다. 문단에 맞으면 제안으로 저장하고(글도 작품도 바꾸지 않는다 —
 * 문서 패널에서 문단마다 적용해야 바뀐다), 전체 문서 답의 문단 수가 맞지 않으면 새 '고친 판' 카드가 된다.
 * 결과는 답이 도착한 때 한 번 정해 기록에 남기므로 나중에 문서를 고쳐도 과거 답이 바뀌지 않는다.
 */
export function intakeEdit(projectId: string, reply: StudioReply, text: string): ReplyOutcome {
  const intent = reply.intent;
  if (intent?.kind !== 'edit-doc' || replyStatus(reply) !== STOP_LABELS.completed) return 'none';
  const stored = storedDoc(projectId, intent.card);
  if (!stored) return 'none';
  let doc = stored;
  const ids = intent.blocks.length ? intent.blocks.filter(id => doc.blocks.some(block => block.id === id)) : doc.blocks.map(block => block.id);
  const { matched, whole } = proposalsFromReply(text, ids);
  const entries = Object.entries(matched);
  if (!entries.length) return whole && intent.blocks.length === 0 ? 'card' : 'none';
  for (const [id, value] of entries) doc = setProposal(doc, id, value);
  writeDoc(projectId, intent.card, doc);
  return 'proposed';
}
