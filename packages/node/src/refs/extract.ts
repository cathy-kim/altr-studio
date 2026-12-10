import { getLocale } from '@opencharacter/core/locale';
import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { Worker } from 'node:worker_threads';

export interface Extraction {
  kind: 'pdf' | 'docx' | 'link';
  bytes: Uint8Array;
  maxPages: number;
  maxBytes: number;
}

export async function extractPages(job: Extraction, signal: AbortSignal, workerUrl = new URL('./worker-entry.mjs', import.meta.url)): Promise<string[]> {
  signal.throwIfAborted();
  const worker = new Worker(workerUrl, { workerData: { ...job, locale: getLocale() }, resourceLimits: { maxOldGenerationSizeMb: 128 } });
  const listeners = new AbortController();
  try {
    return await new Promise<string[]>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error(nodeMessages('referenceExtractionWasInterrupted'))));
      signal.addEventListener('abort', () => reject(signal.reason), { signal: listeners.signal });
    });
  } finally {
    listeners.abort();
    await worker.terminate();
  }
}
