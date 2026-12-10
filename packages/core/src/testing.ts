// 테스트 전용 도우미. 제품 코드에서 import 하지 않는다.
import type { PackFs } from './pack/load.ts';

export function memPackFs(files: Record<string, string>): PackFs {
  return {
    async readText(path) {
      return files[path] ?? null;
    },
    async list(dir) {
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      return Object.keys(files)
        .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
        .map((p) => p.slice(prefix.length))
        .sort();
    },
  };
}

export const SEOHA_FILES: Record<string, string> = {
  'p/pack.json': JSON.stringify({
    id: 'seoha', version: '0.1.0', name: '비 오는 날의 책방', kind: 'story', creator: 'opencharacter',
    rating: 'all', price: 0, license: 'CC-BY-4.0', recommendedProviders: ['chatgpt'],
  }),
  'p/character.yaml': [
    'id: seoha', 'name: 서하', 'persona: 책방 주인. 말수가 적지만 다정하다.', 'speech: 차분한 존댓말.',
    'greeting: "어서 오십시오."', 'examples:', '  - user: 무슨 책을 파나요?', '    character: 소설이 많습니다.',
  ].join('\n'),
  'p/lorebook/hanyang.yaml': [
    '- id: hanyang', '  keys: [한양, 도성]', '  content: 한양은 세책점이 유행이다.',
    '- id: bookshop', '  keys: [책방, 세책]', '  content: 책방은 운종가 뒷골목에 있다.',
  ].join('\n'),
  'p/story/episodes.yaml': [
    'variables:', '  - { id: affinity, label: 호감도, initial: 0, min: 0, max: 100 }',
    'episodes:', '  - { id: rain, title: 비를 피하다, goal: 처음 이야기를 나눈다, advanceWhen: 책을 빌린다 }',
    '  - { id: return, title: 다시 찾은 책방, goal: 책을 돌려준다, advanceWhen: 자기 이야기를 한다 }',
  ].join('\n'),
};

/** 조각 문자열들을 본문으로 갖는 가짜 스트리밍 응답. */
export function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status });
}

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/** 호출을 기록하고 정해 둔 응답을 차례로 돌려주는 가짜 fetch. */
export function fakeFetch(responses: Array<Response | Error>): {
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Response>;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let index = 0;
  return {
    calls,
    async fetch(url, init) {
      calls.push({ url, method: init.method, headers: init.headers, ...(init.body !== undefined ? { body: init.body } : {}) });
      const next = responses[Math.min(index, responses.length - 1)];
      index += 1;
      if (next instanceof Error) throw next;
      if (!next) throw new Error('fakeFetch: no response configured');
      return next;
    },
  };
}

export async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}
