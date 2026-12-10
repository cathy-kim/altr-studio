/** 불러오기 대화상자가 받는 파일 확장자. 폴더도 고를 수 있다. */
export const IMPORT_EXTENSIONS = ['ocpack', 'json', 'png'] as const;

/** 대화상자에 보일 확장자. 캐릭터 카드를 바꿀 수 없는 빌드는 .ocpack 만 보인다. */
export function importExtensions(cards: boolean): string[] {
  return cards ? [...IMPORT_EXTENSIONS] : ['ocpack'];
}

/** 고른 경로를 엔진의 importPack 종류로 바꾼다. */
export function importKindOf(path: string, isDirectory: boolean): 'folder' | 'card' | 'ocpack' {
  if (isDirectory) return 'folder';
  return path.toLowerCase().endsWith('.ocpack') ? 'ocpack' : 'card';
}
