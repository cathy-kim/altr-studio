import type { ChatProviderId, DraftMessage, DraftRevision, Pack, StudioChatChange, StudioChatDepth, StudioChatInput, StudioChatReply, StudioChatStep, StudioChatStepEvent, StudioDrawInput } from '@opencharacter/core/studio';
import { DETAIL_HTML_PATH, detailSections, readStudioText, sectionChipLabel } from '@opencharacter/core/studio';
import { characterField, detailHtmlText, detailImages, type PackRevision } from './draft-model.ts';

interface ChatHost {
  getPack(id: string): Promise<Pack | null | undefined>;
  /** 팩 전체 고치기(화·인물·설정·로어·결말·상태값). 있으면 이 길을 쓴다. */
  revisePack?(id: string, provider: ChatProviderId, messages: DraftMessage[], focus?: string[], signal?: AbortSignal, depth?: StudioChatDepth): Promise<PackRevision>;
  /** 모델이 그려 달라고 한 그림을 그린다(그림 도구 길, studio-draw). 없으면 그림 단계를 건너뛴다. */
  draw?(input: StudioDrawInput): Promise<string>;
  cancelDraw?(runId: string): Promise<void>;
  /** 옛 길(인물 세 칸). revisePack 이 없는 편집기에서만 쓴다. */
  revise?(id: string, characterId: string, provider: ChatProviderId, messages: DraftMessage[]): Promise<DraftRevision>;
}

const FIELDS = ['persona', 'speech', 'greeting'] as const;

function request(input: StudioChatInput): string {
  const lines = [...input.input];
  if (input.context.length) lines.push('(' + input.context.join(', ') + ')');
  return lines.join('\n');
}

/**
 * 맥락 칩 이름이 가리키는 팩 항목(episodes/<id>, characters/<id>). 칩 이름은 "2화 · 책방 안에서" 처럼 화면 말로 오므로
 * 회차 제목·인물 이름이 들어 있는지로 찾는다. 긴 이름부터 맞춰 짧은 이름이 긴 이름 안에서 잘못 걸리지 않게 한다.
 */
export function focusOf(pack: Pack, context: readonly string[]): string[] {
  const named = [
    ...(pack.story?.episodes ?? []).map(e => ({ name: e.title, path: 'episodes/' + e.id })),
    ...pack.characters.map(c => ({ name: c.name, path: 'characters/' + c.id })),
  ].sort((a, b) => b.name.length - a.name.length);
  const out: string[] = [];
  // 미리보기에서 짚은 상세 설명 구역은 칩 이름이 구역 이름(data-label)과 같다. 인물 이름이 들어 있어도 구역이 먼저다.
  const sections = detailSections(pack.detailHtml ?? '');
  for (const label of context) {
    const section = sections.find(s => s.label === label || sectionChipLabel(s, true) === label);
    if (section) { if (!out.includes(DETAIL_HTML_PATH + '#' + section.id)) out.push(DETAIL_HTML_PATH + '#' + section.id); continue; }
    const hit = named.find(n => n.name && label.includes(n.name));
    if (hit && !out.includes(hit.path)) out.push(hit.path);
  }
  return out;
}

function changesOf(pack: Pack, characterId: string, revision: DraftRevision): StudioChatChange[] {
  const character = pack.characters.find(c => c.id === characterId);
  if (!character || !revision.changes) return [];
  return FIELDS.flatMap(field => {
    const after = revision.changes?.[field];
    const before = character[field] ?? '';
    const path = 'characters/' + characterId + '/' + field;
    return typeof after === 'string' && after !== before ? [{ path, characterId, field, before, after }] : [];
  });
}

function abortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/** e2e 가짜 변경 자리: 맥락이 가리키는 회차면 그 회차 요약(goal), 아니면 첫 인물 소개(persona). */
function fakeChangePath(pack: Pack, focus: readonly string[]): string | undefined {
  const episode = focus.find(p => p.startsWith('episodes/'));
  if (episode) return episode + '/goal';
  const character = focus.find(p => p.startsWith('characters/')) ?? (pack.characters[0] ? 'characters/' + pack.characters[0].id : undefined);
  return character && character + '/persona';
}

/**
 * e2e 가짜 상세 설명: 작품 정보로 만든 잡지형 여섯 구역. 일부러 스크립트·이벤트 속성·바깥 그림을 섞어 정화가 빼는지 본다.
 * 구역 하나를 짚었으면 그 구역에 요청 글을 한 줄 더한 HTML 을 돌려준다(실제 모델처럼 구역만 다시 쓴다).
 */
function fakeDetailHtml(pack: Pack, request: string, focus: readonly string[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const section = focus.find(f => f.startsWith(DETAIL_HTML_PATH + '#'))?.slice(DETAIL_HTML_PATH.length + 1);
  if (section) {
    const label = detailSections(pack.detailHtml ?? '').find(s => s.id === section)?.label ?? section;
    return '<section data-section="' + section + '" data-label="' + esc(label) + '"><p class="stop">STOP</p><h2>' + esc(label) + '</h2><p class="note">' + esc(request) + '</p></section>';
  }
  const hero = pack.characters[0];
  const image = detailImages(pack)[0];
  const episodes = pack.story?.episodes ?? [];
  return '<style>.oc{background:#5b3d1f;color:#f5e6c8;padding:32px;border-radius:8px}.card{border:1px solid #c9973f;padding:24px;text-align:center}'
    + '.kicker{letter-spacing:.3em;color:#e8a33d;font-size:12px}h1{color:#f0b44c;font-size:34px}.mission{background:#f0b44c;color:#2a1b0b;padding:10px 16px;font-weight:700}'
    + '.stop{display:inline-block;background:#f0b44c;color:#2a1b0b;padding:2px 10px;border-radius:999px;font-weight:700}ol.timeline li{margin:6px 0}'
    + '.chips span{background:#7a5326;margin-right:6px;padding:2px 8px}.quote{background:#3d2913;border:1px solid #c9973f;padding:8px 14px;display:inline-block}</style>'
    + '<script>window.__ocDetailHacked = 1</script><div class="oc">'
    + '<section data-section="title" data-label="타이틀 카드"><div class="card"><p class="kicker">RAINY DAY</p><h1>' + esc(pack.manifest.name) + '</h1>'
    + '<p><em>' + esc(pack.manifest.tagline ?? '') + '</em></p></div><p class="mission">MISSION · ' + esc(hero ? hero.name + ' 의 이름을 물어볼 것' : '끝까지 읽을 것') + '</p></section>'
    + '<section data-section="night" data-label="그날 밤 시간표"><h2><em>That night</em></h2><ol class="timeline"><li><time>21:40</time> 처마 끝에서 빗줄기가 굵어진다.</li><li><time>21:52</time> 등불 하나 걸린 문이 열린다.</li></ol>'
    + (image ? '<figure><img src="' + image + '" alt="장면" onerror="window.__ocDetailHacked = 2"><figcaption>그날 밤</figcaption></figure>' : '') + '<img src="https://evil.example/track.png" alt="바깥"></section>'
    + '<section data-section="profile" data-label="인물 프로필 카드"><p class="stop">STOP 01</p><h2>' + esc(hero?.name ?? '') + '</h2><div class="chips"><span>과묵함</span><span>다정함</span></div>'
    + '<p onclick="window.__ocDetailHacked = 3">' + esc((hero?.persona ?? '').slice(0, 80)) + '</p></section>'
    + '<section data-section="talk" data-label="대사와 비밀 상자"><p class="stop">STOP 02</p><p class="quote">"찾으시던 것은 아니겠지만."</p><details><summary>CLASSIFIED</summary><p>아직 말할 수 없는 비밀.</p></details></section>'
    + '<section data-section="start" data-label="시작 설정"><h2>시작 설정</h2><ol>' + episodes.slice(0, 3).map(e => '<li>' + esc(e.title) + '</li>').join('') + '</ol>'
    + '<a href="javascript:alert(1)">나쁜 링크</a></section>'
    + '<section data-section="tags" data-label="추천 태그"><h2><em>Recommended</em></h2><p>' + pack.manifest.tags.map(tag => '#' + esc(tag)).join(' ') + '</p></section></div>';
}

/**
 * Studio 채팅 턴. 연결한 모델이 팩 전체(화·인물·설정·로어·결말·상태값)를 고치고, 바뀐 값만 돌려준다.
 * 팩에 쓰는 일은 화면이 한다(되돌리기·다시 적용이 같은 길을 쓴다). 멈추면 빈 답을 돌려준다.
 * fake 는 e2e 전용(OPENCHARACTER_E2E_STUDIO_CHAT): ms 동안 돈 뒤 "?" 면 질문 두 장, "$" 면 승인, "+" 면 맥락 항목(없으면 첫 인물)에 변경 하나,
 * "#" 면 모델이 그림을 요청한 것처럼 그림 도구로 한 장 그려 images 로 돌려준다. "상세 설명" 이면 상세 HTML(detail/html)을 만든다(짚은 구역이 있으면 그 구역만).
 */
export function createStudioChat(host: ChatHost, options: { fake?: { ms: number } } = {}) {
  const runs = new Map<string, AbortController>();
  // The plan progress card: every turn says which steps it will take and which one it is on.
  const listeners = new Set<(event: StudioChatStepEvent) => void>();
  const step = (runId: string, steps: StudioChatStep[], current: number) => { for (const fn of listeners) fn({ runId, steps, current }); };
  async function fakeTurn(input: StudioChatInput, signal: AbortSignal): Promise<StudioChatReply> {
    const half = (options.fake?.ms ?? 0) / 2;
    step(input.runId, ['read', 'edit'], 0);
    await abortable(half, signal);
    step(input.runId, ['read', 'edit'], 1);
    await abortable(half, signal);
    const text = input.input.join('\n');
    const reply: StudioChatReply = { steps: ['read', 'edit'], answer: '' };
    if (text.includes('?')) reply.questions = ['scope', 'redraw'];
    else if (input.plan) reply.questions = ['scope'];
    if (text.includes('$')) reply.approve = { count: 1, credits: 0 };
    if (text.includes('+')) {
      const pack = await host.getPack(input.packId);
      const path = pack && fakeChangePath(pack, focusOf(pack, input.context));
      const before = pack && path ? readStudioText(pack, path) : undefined;
      if (path && before !== undefined) reply.changes = [{ path, before, after: before + '\n' + text, ...characterField(path) }];
    }
    if (text.includes('상세 설명')) {
      const pack = await host.getPack(input.packId);
      if (pack) {
        const focus = focusOf(pack, input.context);
        const before = pack.detailHtml ?? '';
        const after = detailHtmlText(before, fakeDetailHtml(pack, input.input.at(-1) ?? text, focus), focus);
        if (after !== null && after !== before) reply.changes = [...reply.changes ?? [], { path: DETAIL_HTML_PATH, before, after }];
      }
    }
    if (text.includes('#') && host.draw) {
      const image = await host.draw({ runId: input.runId + '-draw-0', packId: input.packId, provider: input.provider, prompt: text });
      return { ...reply, steps: [...reply.steps, 'draw'], images: [image] };
    }
    return reply;
  }
  async function modelTurn(input: StudioChatInput, signal: AbortSignal): Promise<StudioChatReply> {
    const pack = await host.getPack(input.packId);
    if (!pack) return { steps: ['read'], answer: '' };
    const messages: DraftMessage[] = [{ role: 'user', content: request(input) }];
    const planned: StudioChatStep[] = input.plan ? ['read'] : ['read', 'edit'];
    step(input.runId, planned, 0);
    let answer: string;
    let changes: StudioChatChange[];
    let draws: string[] = [];
    let usage: StudioChatReply['usage'];
    const stopped: StudioChatReply = { steps: ['read'], answer: '' };
    try {
      if (host.revisePack) {
        // 멈추면 모델 요청도 끊는다(signal).
        // 생각 깊이도 모델 요청에 싣는다.
        const result = await host.revisePack(input.packId, input.provider, messages, focusOf(pack, input.context), signal, input.depth);
        answer = result.reply;
        changes = result.changes;
        draws = result.draw ?? [];
        usage = result.usage;
      } else {
        const character = pack.characters.find(c => input.context.includes(c.name)) ?? pack.characters[0];
        if (!character || !host.revise) return stopped;
        const revision = await host.revise(input.packId, character.id, input.provider, messages);
        answer = revision.reply;
        changes = changesOf(pack, character.id, revision);
      }
    } catch (error) {
      if (signal.aborted) return stopped;
      throw error;
    }
    if (signal.aborted) return stopped;
    const tokens = usage ? { usage } : {};
    // A plan turn changes nothing: it lays out the plan and asks the scope first.
    if (input.plan) return { steps: ['read'], answer, questions: ['scope'], ...tokens };
    const drawing = draws.length > 0 && host.draw !== undefined;
    const steps: StudioChatStep[] = drawing ? ['read', 'edit', 'draw'] : planned;
    step(input.runId, steps, 1);
    const reply: StudioChatReply = { steps: changes.length ? ['read', 'edit'] : ['read'], answer, ...(changes.length ? { changes } : {}), ...tokens };
    if (!drawing || !host.draw) return reply;
    // 모델이 그려 달라고 한 그림: 같은 그림 도구 길로 그려 팩에 넣고 경로를 돌려준다. 실패하면 다시 그리기 질문을 띄운다.
    step(input.runId, steps, 2);
    const images: string[] = [];
    for (const [index, prompt] of draws.entries()) {
      const runId = input.runId + '-draw-' + index;
      const stop = () => { void host.cancelDraw?.(runId).catch(() => undefined); };
      signal.addEventListener('abort', stop, { once: true });
      try {
        images.push(await host.draw({ runId, packId: input.packId, provider: input.provider, prompt }));
      } catch (error) {
        if (signal.aborted) break;
        return { ...reply, steps: [...reply.steps, 'draw'], ...(images.length ? { images } : {}), questions: ['redraw'] };
      } finally {
        signal.removeEventListener('abort', stop);
      }
    }
    if (signal.aborted && !images.length) return reply;
    return { ...reply, steps: [...reply.steps, 'draw'], ...(images.length ? { images } : {}) };
  }
  return {
    onStep(listener: (event: StudioChatStepEvent) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async cancel(runId: string) { runs.get(runId)?.abort(); },
    async run(input: StudioChatInput): Promise<StudioChatReply> {
      const controller = new AbortController();
      runs.set(input.runId, controller);
      try {
        return options.fake ? await fakeTurn(input, controller.signal) : await modelTurn(input, controller.signal);
      } finally {
        runs.delete(input.runId);
      }
    },
  };
}
