import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { errorFromStatus, type FetchLike } from '@opencharacter/core/studio';
import { createNodeMcpNetwork } from './mcp-network.ts';

export interface VoiceRest {
  voiceId: string;
  apiKey(): Promise<string>;
  fetch?: FetchLike;
}

// https://elevenlabs.io/docs/api-reference/text-to-speech/convert
export function voiceUrl(voiceId: string) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(voiceId)) throw new Error(nodeMessages('invalidVoiceId'));
  return 'https://api.elevenlabs.io/v1/text-to-speech/' + voiceId;
}

export async function synthesizeVoice(config: VoiceRest, url: string, text: string, signal: AbortSignal) {
  if (url !== voiceUrl(config.voiceId)) throw new Error(nodeMessages('speechSynthesisDestinationMismatch'));
  const key = await config.apiKey();
  if (!key) throw new Error(nodeMessages('anElevenlabsKeyIsRequired'));
  signal.throwIfAborted();
  const fetch = config.fetch ?? createNodeMcpNetwork().fetch;
  const response = await fetch(url, { method: 'POST', signal,
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body: JSON.stringify({ text }),
  });
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0] !== 'audio/mpeg') {
    await response.body?.cancel();
    throw errorFromStatus(response.status);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > 5 * 1024 * 1024) throw new Error(nodeMessages('synthesizedAudioIsTooLarge'));
      chunks.push(chunk.value);
    }
  } finally { await reader.cancel(); }
  if (!size) throw new Error(nodeMessages('emptyAudioResponse'));
  return { content: 'data:audio/mpeg;base64,' + Buffer.concat(chunks).toString('base64') };
}
