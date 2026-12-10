import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { checkNet, hasDeclaredNetAccess, type PluginPermissions } from '@opencharacter/core/studio';

type Request = (url: URL, address: string, signal: AbortSignal) => Promise<Response>;
export interface LinkOptions {
  request?: Request;
  resolveHost?: (hostname: string) => Promise<readonly string[]>;
}

// Connect to the checked IP while preserving the original Host and TLS name.
const requestPinned: Request = async (url, address, signal) => {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(url, { agent: false, signal, family: isIP(address), lookup: (_host, _options, callback) => {
      callback(null, address, isIP(address));
    } }, resolve).on('error', reject);
  });
  try {
    const headers = new Headers();
    for (const name of ['content-length', 'content-type', 'location']) {
      const value = response.headers[name];
      if (typeof value === 'string') headers.set(name, value);
    }
    const status = response.statusCode ?? 500;
    if ([204, 205, 304].includes(status)) {
      response.destroy();
      return new Response(null, { status, headers });
    }
    return new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, { status, headers });
  } catch (error) {
    response.destroy();
    throw error;
  }
};

export async function linkBytes(input: string, perms: PluginPermissions, maxBytes: number, signal: AbortSignal, options: LinkOptions, granted: PluginPermissions): Promise<Buffer> {
  let url = new URL(input);
  const resolveHost = options.resolveHost ?? (async host => (await lookup(host, { all: true })).map(item => item.address));
  for (let hop = 0; hop <= 5; hop++) {
    if (!hasDeclaredNetAccess(granted, url.href)) throw new Error(nodeMessages('referenceLinkIsNotAllowed'));
    const verdict = await checkNet(perms, url.href, { resolveHost });
    signal.throwIfAborted();
    if (!verdict.ok || !verdict.address) {
      throw new Error(nodeMessages('referenceLinkIsNotAllowed'));
    }
    const response = await (options.request ?? requestPinned)(url, verdict.address, signal);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) throw new Error(nodeMessages('redirectLocationIsMissing'));
      url = new URL(location, url);
      continue;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      throw new Error(nodeMessages('referenceLinkFailedOrExceedsTheByteLimit'));
    }
    const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (mime !== 'text/html' && mime !== 'application/xhtml+xml') {
      await response.body?.cancel();
      throw new Error(nodeMessages('referenceLinksMustReturnHtml'));
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    if (reader) try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        signal.throwIfAborted();
        size += value.length;
        if (size > maxBytes) throw new Error(nodeMessages('referenceLinkExceedsTheByteLimit'));
        chunks.push(value);
      }
    } finally { await reader.cancel(); }
    return Buffer.concat(chunks, size);
  }
  throw new Error(nodeMessages('tooManyRedirects'));
}
