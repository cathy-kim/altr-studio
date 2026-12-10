// Studio 화면 시험 도우미(공개). 제품 코드에서 import 하지 않는다.
// Studio 를 품는 앱의 시험 도우미는 이것을 다시 내보내고 자기 호스트·렌더 도구를 더해 쓸 수 있다.
import type { ConnectionStatus, Pack, PackSummary, StudioHostApi, StudioHostEvent } from '@opencharacter/core/studio';

export const SEOHA: Pack = {
  manifest: {
    id: 'seoha', version: '0.1.0', name: '비 오는 날의 책방', kind: 'story', creator: 'opencharacter', rating: 'all', price: 0,
    license: 'CC-BY-4.0', recommendedProviders: ['claude'], tags: ['조선', '책방'], tagline: '비를 피해 들어간 책방',
  },
  characters: [{
    id: 'seoha', name: '서하', persona: '조선 후기 한양에서 작은 책방을 꾸리는 주인. 말수가 적지만 다정하다.', speech: '차분한 존댓말.',
    greeting: '*빗소리가 처마를 두드린다.* 어서 오십시오.', examples: [],
  }],
  lore: [],
  story: {
    variables: [{ id: 'affinity', label: '호감도', initial: 0, min: 0, max: 100 }],
    episodes: [{ id: 'rain', title: '비를 피하다', goal: '이야기를 나눈다', advanceWhen: '책을 빌린다' }],
  },
};

export const NIGHT: Pack = {
  manifest: {
    id: 'night', version: '1.0.0', name: '밤의 정원', kind: 'character', creator: 'someone', rating: '19', price: 0,
    license: 'unknown', recommendedProviders: [], tags: ['정원'],
  },
  characters: [
    { id: 'yun', name: '윤', persona: '정원사.', speech: '반말.', greeting: '왔어?', examples: [] },
    { id: 'ha', name: '하', persona: '손님.', speech: '존댓말.', greeting: '안녕하세요.', examples: [] },
  ],
  lore: [],
};

export function summaryOf(pack: Pack): PackSummary {
  return {
    id: pack.manifest.id, name: pack.manifest.name, kind: pack.manifest.kind, rating: pack.manifest.rating, tags: pack.manifest.tags,
    ...(pack.manifest.market !== undefined ? { market: pack.manifest.market } : {}),
    ...(pack.manifest.language !== undefined ? { language: pack.manifest.language } : {}),
    ...(pack.manifest.tagline !== undefined ? { tagline: pack.manifest.tagline } : {}),
    ...(pack.manifest.format !== undefined ? { format: pack.manifest.format } : {}),
    characters: pack.characters.map((c) => ({ id: c.id, name: c.name })), local: true,
  };
}

export const CONNECTED: ConnectionStatus[] = [
  { id: 'chatgpt', connected: true }, { id: 'grok', connected: false }, { id: 'claude', connected: true }, { id: 'openai-compatible', connected: false },
];
export const NONE: ConnectionStatus[] = [
  { id: 'chatgpt', connected: false }, { id: 'grok', connected: false }, { id: 'claude', connected: false, detail: 'Claude Code 가 설치되어 있지 않습니다' },
  { id: 'openai-compatible', connected: false },
];

/** Studio 가 기대는 호스트(StudioHostApi)만 갖춘 메모리 호스트. 대화·기억 같은 엔진 메서드는 없다. emit 으로 호스트 이벤트를 보낸다. */
export function studioHost(o: { packs?: Pack[]; connections?: ConnectionStatus[] } = {}): StudioHostApi & { emit(event: StudioHostEvent): void } {
  const packs = o.packs ?? [SEOHA];
  const listeners = new Set<(event: StudioHostEvent) => void>();
  return {
    connections: async () => o.connections ?? CONNECTED,
    listPacks: async () => packs.map(summaryOf),
    getPack: async (packId) => packs.find((pack) => pack.manifest.id === packId),
    onEvent(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    emit(event) {
      for (const listener of [...listeners]) listener(event);
    },
  };
}
