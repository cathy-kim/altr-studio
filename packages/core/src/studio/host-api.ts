import type { Issue, Pack, Rating } from '@brnd-corp/altr-pack';
import type { ConnectionId, ConnectionStatus, LoginId } from '../connections/model.ts';
import type { Market } from '../locale/settings.ts';
import type { PackSummary } from '../pack/summary.ts';

/**
 * 호스트가 보내는 이벤트. Studio 는 type 이 'login' 인 것(AI 로그인 진행·끝남)을 보고 연결 상태를 다시 읽는다.
 * 본 앱 엔진은 같은 통로로 대화 이벤트(EngineEvent)도 보내므로 모양은 type 만 약속한다. Studio 는 모르는 type 을 넘긴다.
 */
export interface StudioHostEvent {
  readonly type: string;
}

/**
 * Studio 가 앱(호스트)에 기대는 것: AI 연결 상태, 이 컴퓨터의 팩 읽기, 호스트 이벤트. 대화·기억 같은 Story 엔진 메서드는 없다.
 * 본 앱의 엔진 인터페이스(EngineApi)는 이것을 확장한다.
 */
export interface StudioHostApi {
  /**
   * 연결 상태. 느린 확인(Claude 로그인 상태)은 마지막 값을 바로 돌려줄 수 있다.
   * fresh 면 새로 확인한 값을 기다린다("다시 확인", 로그인·연결 변경 직후).
   */
  connections(options?: { fresh?: boolean }): Promise<ConnectionStatus[]>;
  listPacks(): Promise<PackSummary[]>;
  /** 상세 화면과 스토리 진행 표시에 쓰는 팩 내용. 이미지 경로는 팩 안의 상대 경로다. */
  getPack(packId: string): Promise<Pack | undefined>;
  /** 호스트 이벤트를 듣는다. 해제 함수를 돌려준다. */
  onEvent(listener: (event: StudioHostEvent) => void): () => void;
}

/** 구독 로그인 진행. 연결 화면이 주소·기기 코드를 보이고 끝을 안다. */
export type LoginEvent =
  | { type: 'login'; id: LoginId; state: 'open-url'; url: string }
  | { type: 'login'; id: LoginId; state: 'device-code'; userCode: string; verificationUrl: string }
  | { type: 'login'; id: LoginId; state: 'done' }
  | { type: 'login'; id: LoginId; state: 'failed'; message: string };

export type ImportResult = { ok: true; pack: PackSummary } | { ok: false; issues: Issue[] };

/** folder: 팩 폴더, card: 캐릭터 카드(rating 필요), ocpack: `openip pack` 으로 묶은 파일. */
export interface PackImportSource { kind: 'folder' | 'card' | 'ocpack'; path: string; rating?: Rating; market?: Market }

/**
 * 연결 화면·팩 가져오기·삭제까지 여는 호스트. 데스크톱 Studio 단독 빌드의 메인이 조립하고(Story 엔진 없이),
 * 본 앱의 엔진 인터페이스(EngineApi)는 이것을 확장한다. Studio 호스트의 이벤트는 로그인 진행뿐이고, 본 앱은 대화 이벤트를 더해 Event 를 넓힌다.
 */
export interface StudioHost<Event extends StudioHostEvent = LoginEvent> extends StudioHostApi {
  setApiConnection(c: { baseUrl: string; apiKey: string; model: string }): Promise<void>;
  disconnect(id: ConnectionId): Promise<void>;
  /** 로그인이 끝나면(성공·실패·취소 모두) 풀린다. 실패도 reject 하지 않고 login 이벤트(failed)로 알린다. */
  login(id: LoginId): Promise<void>;
  cancelLogin(id: LoginId): Promise<void>;
  importPack(source: PackImportSource): Promise<ImportResult>;
  removePack(packId: string): Promise<void>;
  onEvent(listener: (e: Event) => void): () => void;
}
