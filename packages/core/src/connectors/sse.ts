export interface SseEvent {
  event?: string;
  data: string;
}

/** text/event-stream 본문을 이벤트 단위로 읽는다. */
export async function* parseSse(body: ReadableStream<Uint8Array>): AsyncIterable<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event: string | undefined;
  let data: string[] = [];

  const flush = (): SseEvent | undefined => {
    if (data.length === 0) {
      event = undefined;
      return undefined;
    }
    const out: SseEvent = { ...(event !== undefined ? { event } : {}), data: data.join('\n') };
    event = undefined;
    data = [];
    return out;
  };

  const takeLine = (line: string): SseEvent | undefined => {
    if (line === '') return flush();
    if (line.startsWith(':')) return undefined;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'data') data.push(value);
    else if (field === 'event') event = value;
    return undefined;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        const out = takeLine(line);
        if (out) yield out;
        newline = buffer.indexOf('\n');
      }
      if (done) break;
    }
    if (buffer !== '') takeLine(buffer.replace(/\r$/, ''));
    const last = flush();
    if (last) yield last;
  } finally {
    reader.releaseLock();
  }
}
