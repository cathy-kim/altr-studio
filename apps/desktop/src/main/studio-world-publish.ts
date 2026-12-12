/**
 * World 올리기: create_world(서버 검사) → 보내기 직전 world-submits.json 에 정규화 해시·시각 기록 → submit_world(공개 신청).
 * submit_world 는 같은 세계를 다시 보내면 두 번 공개된다(teen 은 바로 approved). 그래서 응답이 오지 않으면 다시 보내지 않고
 * my_submissions 에서 보낸 시각 이후 줄을 my_submissions{id} 로 열어 같은 해시면 그 id 를 성공으로 적는다. 맞는 줄이 없으면
 * unconfirmed 로 두고 사용자가 목록을 보고 resend 를 고를 때만 다시 보낸다. 심사·등급·Creator·초대 판정은 전부 World 가 한다.
 *
 * 렌더러와는 app:studio-world 한 채널로 말한다. 렌더러로 가는 값은 로그인 여부·결과 코드·제출 줄(id·이름·상태)뿐이다.
 *
 * 공개판에 들어가는 파일이다: World 창·계정 연결(main/world-*)·Story 엔진을 가져오지 않는다(studio-world-boundary.test.ts).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateWorld, worldHash, type WorldError } from '@brnd-corp/altr-world-format';
import { createHttpTransport, McpHttpError, type FetchLike, type JsonRpcMessage } from '@opencharacter/core/studio';
import type { SafeStorageProvider } from './auth-store.ts';
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import {
  WorldAuthError, createWorldAuth, toolFailure, worldNetwork,
  type WorldAuth, type WorldCall, type WorldErrorCode, type WorldFailure, type WorldNetwork, type WorldResult,
} from './studio-world-auth.ts';
import { WorldExportError, worldJsonBytes } from './studio-world-export.ts';
import { createWorldPreview } from './studio-world-preview.ts';

export type { WorldCall, WorldFailure, WorldResult } from './studio-world-auth.ts';

export const STUDIO_WORLD_CHANNEL = 'app:studio-world';
/** 보낸 세계의 정규화 해시·보낸 시각·이름·결과. 토큰은 없다. */
export const WORLD_SUBMITS_FILE = 'world-submits.json';
const LEDGER_LIMIT = 50;
/** 서버와 이 기기 시계가 어긋나도 보낸 줄을 놓치지 않게 보낸 시각보다 이만큼 앞선 줄까지 본다. */
const CLOCK_SLACK_MS = 2 * 60_000;

export type WorldSubmissionStatus = 'pending' | 'approved' | 'rejected';
export interface WorldSubmission {
  readonly id: number;
  readonly name: string;
  readonly status: WorldSubmissionStatus;
  readonly reviewReason?: string;
  readonly at?: string;
}
export type WorldSubmitResult = { readonly ok: true; readonly submission: WorldSubmission } | WorldFailure;
export type WorldListResult = { readonly ok: true; readonly submissions: readonly WorldSubmission[] } | WorldFailure;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const STATUSES: readonly WorldSubmissionStatus[] = ['pending', 'approved', 'rejected'];

/** 서버 줄에서 화면에 필요한 칸만 고른다(세계 글·미리보기는 싣지 않는다). */
function submissionOf(value: unknown): WorldSubmission | null {
  if (!isRecord(value) || !Number.isSafeInteger(value.id) || typeof value.name !== 'string') return null;
  const status = STATUSES.find(known => known === value.status);
  if (!status) return null;
  return { id: value.id as number, name: value.name, status,
    ...(typeof value.reviewReason === 'string' && { reviewReason: value.reviewReason }), ...(typeof value.at === 'string' && { at: value.at }) };
}

/** 서버가 돌려준 세계도 같은 검사기로 정규화해 해시를 잰다(키 순서·공백 차이에 흔들리지 않는다). */
async function normalizedHash(world: unknown): Promise<string> {
  const checked = validateWorld(world);
  return worldHash(checked.ok ? checked.world : world);
}

export interface WorldCallerAuth {
  readonly resource: string;
  readonly network: WorldNetwork;
  auth(): Promise<string>;
  refreshAuth(rejected: string): Promise<string>;
}

/**
 * 이 요청의 오류만 본다. WorldAuthError 는 이 요청의 auth()·refreshAuth() 가 던진 것(전송이 감싸지 않고 그대로 올린다),
 * McpHttpError 는 이 요청의 HTTP 상태다. 둘 다 서버가 도구를 돌리기 전에 거절한 것이라 '받지 않음' 으로 볼 수 있다.
 */
function callError(error: unknown): WorldAuthError {
  if (error instanceof WorldAuthError) return error;
  if (error instanceof McpHttpError) {
    if (error.status === 401) return new WorldAuthError('login_required');
    if (error.status === 403) return new WorldAuthError('invite_required');
    if (error.status === 429) return new WorldAuthError('rate_limited');
  }
  return new WorldAuthError('unavailable');
}

/**
 * World /mcp 전송(core createHttpTransport: 정책 검사·401 이면 refresh 한 번). core McpClient 는 도구 실패 내용을 지우므로
 * creator_required·invalid_world 를 읽으려고 JSON-RPC 를 직접 주고받는다.
 */
export function worldCaller(auth: WorldCallerAuth): WorldCall {
  let transport: ReturnType<typeof createHttpTransport> | undefined;
  let ready: Promise<void> | undefined;
  let id = 0;
  const reset = () => {
    void transport?.close().catch(() => undefined);
    transport = undefined;
    ready = undefined;
  };
  async function send(message: JsonRpcMessage): Promise<Record<string, unknown>> {
    const reply = await transport!.send(message);
    if (!reply || reply.error || !isRecord(reply.result)) throw new WorldAuthError('unavailable');
    return reply.result;
  }
  return async (name, args) => {
    try {
      if (!transport) {
        transport = createHttpTransport({ url: auth.resource, fetch: auth.network.fetch, policy: auth.network.policy,
          auth: () => auth.auth(), refreshAuth: rejected => auth.refreshAuth(rejected) });
        ready = (async () => {
          await send({ jsonrpc: '2.0', id: ++id, method: 'initialize',
            params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'ALTR Studio', version: '1' } } });
          await transport!.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
        })();
      }
      await ready;
      const result = await send({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } });
      let data = result.structuredContent;
      if (!isRecord(data)) {
        const first = Array.isArray(result.content) ? result.content[0] : undefined;
        try { data = isRecord(first) && typeof first.text === 'string' ? JSON.parse(first.text) : {}; } catch { data = {}; }
      }
      return { data: isRecord(data) ? data : {}, isError: result.isError === true };
    } catch (error) {
      reset();
      throw callError(error);
    }
  };
}

/** sent: 보냈지만 결과를 모름 · ok · failed · superseded: 사용자가 resend 를 골라 새 줄이 대신한다. */
type LedgerState = 'sent' | 'ok' | 'failed' | 'superseded';
interface LedgerEntry { hash: string; name: string; at: string; state: LedgerState; id?: number; status?: WorldSubmissionStatus; code?: WorldErrorCode }

export interface WorldPublisherOptions { readonly call: WorldCall; readonly home: string; readonly now?: () => number }

export function createWorldPublisher(o: WorldPublisherOptions) {
  const now = o.now ?? Date.now;
  const path = join(o.home, WORLD_SUBMITS_FILE);
  let sending = false;

  async function load(): Promise<LedgerEntry[]> {
    try {
      const data: unknown = JSON.parse(await readFile(path, 'utf8'));
      return isRecord(data) && Array.isArray(data.entries) ? data.entries.filter((e): e is LedgerEntry => isRecord(e) && typeof e.hash === 'string' && typeof e.at === 'string') : [];
    } catch {
      return [];
    }
  }
  async function save(entries: LedgerEntry[]): Promise<void> {
    await writeFile(path, JSON.stringify({ entries: entries.slice(-LEDGER_LIMIT) }, null, 2) + '\n', { mode: 0o600 });
  }
  async function update(at: string, hash: string, patch: Partial<LedgerEntry>): Promise<void> {
    const entries = await load();
    // 같은 ms 에 같은 세계를 다시 보낸 줄이 있을 수 있어 가장 나중 줄을 고친다.
    const entry = entries.findLast(e => e.at === at && e.hash === hash);
    if (entry) Object.assign(entry, patch);
    await save(entries);
  }

  /** 보낸 시각 이후 내 제출 줄을 새것부터 열어 같은 해시를 찾는다. 못 찾으면 null(들어갔는지 모른다). */
  async function reconcile(entry: LedgerEntry): Promise<WorldSubmission | null> {
    const listed = await o.call('my_submissions', {});
    if (listed.isError || !Array.isArray(listed.data.submissions)) return null;
    const since = Date.parse(entry.at) - CLOCK_SLACK_MS;
    const rows = listed.data.submissions.map(submissionOf)
      // 내린(withdrawn) 줄은 지금 공개된 것이 아니라 성공으로 돌려주지 않는다.
      .filter((row): row is WorldSubmission => row !== null && row.at !== undefined && Date.parse(row.at) >= since && row.reviewReason !== 'withdrawn')
      .sort((a, b) => Date.parse(b.at!) - Date.parse(a.at!));
    for (const row of rows) {
      const opened = await o.call('my_submissions', { id: row.id });
      const submission = opened.data.submission;
      if (opened.isError || !isRecord(submission)) continue;
      if (await normalizedHash(submission.world) === entry.hash) {
        await update(entry.at, entry.hash, { state: 'ok', id: row.id, status: row.status });
        return submissionOf(submission) ?? row;
      }
    }
    return null;
  }

  async function send(doc: unknown, resend: boolean): Promise<WorldSubmitResult> {
    let world: unknown;
    try {
      world = JSON.parse(new TextDecoder().decode(worldJsonBytes(doc)));
    } catch (error) {
      if (error instanceof WorldExportError) return { ok: false, code: error.code === 'invalid' ? 'invalid_world' : 'tier_required', errors: error.errors };
      throw error;
    }
    const hash = await normalizedHash(world);
    const waiting = (await load()).filter(e => e.hash === hash && e.state === 'sent').at(-1);
    if (waiting && !resend) {
      // 앞서 보낸 것의 응답을 못 받았다. 다시 보내지 않고 들어갔는지부터 본다.
      const found = await reconcile(waiting).catch(() => null);
      return found ? { ok: true, submission: found } : { ok: false, code: 'unconfirmed' };
    }
    const checked = await o.call('create_world', { world });
    if (checked.isError) return toolFailure(checked.data);
    const entry: LedgerEntry = { hash, name: isRecord(world) && typeof world.name === 'string' ? world.name : '', at: new Date(now()).toISOString(), state: 'sent' };
    // resend 면 같은 세계의 예전 sent 줄은 이 줄이 대신한다(나중에 그 줄로 대조하지 않는다).
    const entries = (await load()).map(e => e.hash === hash && e.state === 'sent' ? { ...e, state: 'superseded' as const } : e);
    await save([...entries, entry]);
    let sent: Awaited<ReturnType<WorldCall>>;
    try {
      sent = await o.call('submit_world', { world });
    } catch (error) {
      // 로그인·초대·한도 거절은 서버가 받지 않은 것이다. 그 밖(응답 유실)은 들어갔을 수 있어 대조만 한다.
      if (error instanceof WorldAuthError && ['login_required', 'invite_required', 'rate_limited'].includes(error.code)) {
        await update(entry.at, hash, { state: 'failed', code: error.code });
        throw error;
      }
      const found = await reconcile(entry).catch(() => null);
      return found ? { ok: true, submission: found } : { ok: false, code: 'unconfirmed' };
    }
    if (sent.isError) {
      const failure = toolFailure(sent.data);
      await update(entry.at, hash, { state: 'failed', code: failure.code });
      return failure;
    }
    const submission = submissionOf(sent.data.submission);
    if (!submission) {
      const found = await reconcile(entry).catch(() => null);
      return found ? { ok: true, submission: found } : { ok: false, code: 'unconfirmed' };
    }
    await update(entry.at, hash, { state: 'ok', id: submission.id, status: submission.status });
    return { ok: true, submission };
  }

  return {
    /** 공개 신청. 보내는 중이면 busy. resend 는 unconfirmed 를 본 사용자가 다시 보내기를 고른 경우만. */
    async submit(doc: unknown, options: { resend?: boolean } = {}): Promise<WorldSubmitResult> {
      if (sending) return { ok: false, code: 'busy' };
      sending = true;
      try {
        return await send(doc, options.resend === true);
      } finally {
        sending = false;
      }
    },
    async submissions(): Promise<WorldListResult> {
      const listed = await o.call('my_submissions', {});
      if (listed.isError) return toolFailure(listed.data);
      const rows = Array.isArray(listed.data.submissions) ? listed.data.submissions.map(submissionOf).filter((row): row is WorldSubmission => row !== null) : [];
      return { ok: true, submissions: rows };
    },
    /** 내가 낸 세계를 내린다(중복 공개를 되돌릴 때). */
    async unpublish(id: number): Promise<WorldSubmitResult> {
      const done = await o.call('unpublish_world', { id });
      if (done.isError) return toolFailure(done.data);
      const submission = submissionOf(done.data.submission);
      return submission ? { ok: true, submission } : { ok: false, code: 'unavailable' };
    },
  };
}

/** 렌더러가 보내는 명령. 메인이 모양을 다시 검사한다. */
export type StudioWorldCommand =
  | { type: 'status' } | { type: 'sign-in' } | { type: 'sign-in-cancel' } | { type: 'sign-out' }
  | { type: 'preview'; workId: string; world: unknown; overwrite?: boolean }
  | { type: 'submit'; world: unknown; resend?: boolean }
  | { type: 'submissions' }
  | { type: 'unpublish'; id: number };
export interface StudioWorldStatus { readonly configured: boolean; readonly signedIn: boolean }
export type StudioWorldReply = StudioWorldStatus | WorldResult | WorldSubmitResult | WorldListResult;

export interface StudioWorldOptions {
  /** worldPublishOrigin 을 거친 설정 주소. null 이면 연결이 꺼져 있다(not_configured). */
  readonly origin: string | null;
  readonly home: string;
  readonly storage: SafeStorageProvider;
  /** https World 에 쓰는 고정 연결(createNodeMcpNetwork). */
  readonly pinned: () => WorldNetwork;
  /** 이 기기(127.0.0.1) World 에 쓰는 fetch. 시험이 가짜를 넣는다. */
  readonly loopbackFetch?: FetchLike;
  /** 시스템 브라우저(shell.openExternal). 로그인 동의 화면과 시험 플레이 주소만 연다. */
  readonly openUrl: (url: string) => Promise<void> | void;
  readonly now?: () => number;
}

const off: WorldFailure = { ok: false, code: 'not_configured' };

export function createStudioWorld(o: StudioWorldOptions) {
  const parts = o.origin === null ? null : (() => {
    const origin = o.origin;
    // 시스템 브라우저로는 World 출처의 주소(동의 화면·시험 플레이)만 연다.
    const open = async (url: string) => {
      if (new URL(url).origin !== origin) throw new WorldAuthError('unavailable');
      await o.openUrl(url);
    };
    const auth: WorldAuth = createWorldAuth({ origin, home: o.home, storage: o.storage, network: worldNetwork(origin, o.pinned, o.loopbackFetch),
      openUrl: open, ...(o.now && { now: o.now }) });
    const call = worldCaller(auth);
    return { auth, publisher: createWorldPublisher({ call, home: o.home, ...(o.now && { now: o.now }) }),
      preview: createWorldPreview({ call, home: o.home, origin, open }) };
  })();

  async function run(cmd: Record<string, unknown>): Promise<StudioWorldReply> {
    if (cmd.type === 'status') return { configured: parts !== null, signedIn: parts ? (await parts.auth.status()).signedIn : false };
    if (!parts) return off;
    switch (cmd.type) {
      case 'sign-in': await parts.auth.signIn(); return { ok: true };
      case 'sign-in-cancel': parts.auth.cancelSignIn(); return { ok: true };
      case 'sign-out': await parts.auth.signOut(); return { ok: true };
      case 'preview':
        if (typeof cmd.workId !== 'string') return { ok: false, code: 'not_found' };
        return parts.preview.preview(cmd.workId, cmd.world, { overwrite: cmd.overwrite === true });
      case 'submit': return parts.publisher.submit(cmd.world, { resend: cmd.resend === true });
      case 'submissions': return parts.publisher.submissions();
      case 'unpublish':
        if (!Number.isSafeInteger(cmd.id)) return { ok: false, code: 'not_found' };
        return parts.publisher.unpublish(cmd.id as number);
      default: return { ok: false, code: 'unavailable' };
    }
  }

  return {
    /** 명령 하나를 처리한다. 던지지 않고 결과 코드로 돌려준다(오류 문구·토큰이 렌더러로 가지 않는다). */
    async handle(cmd: unknown): Promise<StudioWorldReply> {
      if (!isRecord(cmd)) return { ok: false, code: 'unavailable' };
      try {
        return await run(cmd);
      } catch (error) {
        return { ok: false, code: error instanceof WorldAuthError ? error.code : 'unavailable' };
      }
    },
    /** 앱을 닫을 때 기다리는 로그인을 끝낸다. */
    close(): void { parts?.auth.cancelSignIn(); },
  };
}

export type StudioWorld = ReturnType<typeof createStudioWorld>;

interface Ipc {
  handle(channel: string, listener: (event: unknown, cmd: unknown) => unknown): void;
  removeHandler(channel: string): void;
}

/** app:studio-world 채널을 연다. 믿는 창의 주 프레임이 보낸 것만 받는다. 닫는 함수를 돌려준다. */
export function registerStudioWorldIpc(ipc: Ipc, world: StudioWorld, trusted: (event: unknown) => boolean): () => void {
  ipc.handle(STUDIO_WORLD_CHANNEL, async (event: unknown, cmd: unknown) => {
    if (!trusted(event)) throw new Error(desktopMessages('invalidSender'));
    return world.handle(cmd);
  });
  return () => ipc.removeHandler(STUDIO_WORLD_CHANNEL);
}

export type { WorldError };
