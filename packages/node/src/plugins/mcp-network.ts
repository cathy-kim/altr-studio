import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { createPinnedMcpNetwork, type FetchInit } from '@opencharacter/core/studio';

export async function resolveHostAddresses(host: string): Promise<string[]> {
  const records = await lookup(host, { all: true, verbatim: true });
  return records.map(record => record.address);
}

export function fetchPinned(raw: string, init: FetchInit, address: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    const url = new URL(raw);
    const name = url.hostname.replace(/^\[|\]$/g, '');
    const req = request(url, {
      hostname: address, agent: false, ...(isIP(name) ? {} : { servername: name }),
      method: init.method, headers: { ...init.headers, Host: url.host }, signal: init.signal,
    }, res => {
      const headers = new Headers();
      for (const [key, values] of Object.entries(res.headersDistinct)) {
        for (const value of values ?? []) headers.append(key, value);
      }
      const status = res.statusCode ?? 502;
      const empty = [204, 205, 304].includes(status);
      if (empty) res.resume();
      resolve(new Response(empty ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers }));
    });
    req.on('error', reject);
    req.end(init.body);
  });
}

export function createNodeMcpNetwork() {
  return createPinnedMcpNetwork(resolveHostAddresses, fetchPinned);
}
