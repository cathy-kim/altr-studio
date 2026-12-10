import type { ZodIssue } from 'zod';

// 사람에게 보일 문구는 이 패키지가 갖지 않는다. 오류는 키(+값)로만 내고, 번역은 쓰는 쪽이 setPackMessages 로 끼운다.
// 끼우지 않으면 키와 값을 그대로 보인다(예: "hashMismatch", "tooManyEntriesMaximum {"count":3,"entries":2}").

/** 이 패키지가 내는 오류·검사 문구 키. */
export type PackMessageKey =
  | 'absolutePath'
  | 'aFileAndFolderShareTheName'
  | 'archiveMustContainSharedAssets'
  | 'cannotEncodeThisValueAsCanonicalJson'
  | 'corruptCentralDirectory'
  | 'corruptEntryHeader'
  | 'couldNotUnzipFile'
  | 'duplicateEntry'
  | 'emptyPathSegment'
  | 'encryptedEntriesAreNotSupported'
  | 'entryExceedsItsDeclaredSize'
  | 'fileIsListedInFilesButMissingFromThe'
  | 'fileIsMissingFromThePackJsonFilesList'
  | 'fileNotFound'
  | 'hashMismatch'
  | 'linksAreNotAllowed'
  | 'notAZipFile'
  | 'pathContains'
  | 'pathContainsABackslash'
  | 'pathContainsANulByte'
  | 'pathIsNotValidUtf8'
  | 'sizeMismatch'
  | 'tooManyEntriesMaximum'
  | 'truncatedZipEntry'
  | 'truncatedZipFile'
  | 'unpackedFilesAreTooLarge'
  | 'unpackedSizeExceedsBytes'
  | 'unreadableFormat'
  | 'unsupportedCompressionMethod'
  | 'zip64IsUnsupported';

export type PackMessageParams = Record<string, string | number | boolean | Date>;

export interface PackMessages {
  /** 키와 값을 사람이 읽을 문구로 옮긴다. */
  message(key: PackMessageKey, params?: PackMessageParams): string;
  /** 스키마 검사 이슈를 문구로 옮긴다. */
  issue(issue: ZodIssue): string;
}

const defaults: PackMessages = {
  message: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
  issue: (issue) => issue.message,
};
let current: PackMessages = defaults;

/** 문구 번역을 끼운다. 넘기지 않은 쪽은 기본(키 그대로·이슈 원문)으로 둔다. */
export function setPackMessages(messages: Partial<PackMessages>): void {
  current = { ...defaults, ...messages };
}

export function packMessage(key: PackMessageKey, params?: PackMessageParams): string {
  return current.message(key, params);
}

export function issueMessage(issue: ZodIssue): string {
  return current.issue(issue);
}

/** 키로 내는 오류. message 는 읽는 순간의 번역으로 만든다(언어를 바꾼 뒤 읽어도 맞는 말). */
export class PackMessageError extends Error {
  constructor(readonly key: PackMessageKey, readonly params?: PackMessageParams) {
    super();
  }

  override get message(): string {
    return packMessage(this.key, this.params);
  }
}
