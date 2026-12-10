/** 내 결과물 그리드에 놓이는 항목. 팩에 있는 것과 방금 만들어 아직 팩에 넣지 않은 것을 함께 담는다. */
export interface ImageAsset {
  type: 'image';
  key: string;
  /** 속한 팩. 팩을 정하지 않고 만든 이미지는 빈 문자열이다. */
  packId: string;
  /** 팩 안의 경로(`assets/…`). 방금 만든 이미지는 빈 문자열이다. */
  file: string;
  src: string;
  title: string;
  uses: string[];
  /** 방금 만든 호스팅 이미지의 요청 문구와 크레딧. */
  generated?: { prompt: string; price: number };
}

export interface AudioAsset {
  type: 'audio';
  key: string;
  packId: string;
  title: string;
  url: string;
  kind: 'bgm' | 'ambience';
  loop: boolean;
  /** 연결된 곳(`책방 BGM` 처럼). 방금 만든 곡은 아직 없다. */
  use: string;
  /** 팩 음원의 id. 방금 만든 곡은 없다. */
  trackId?: string;
  /** 연결된 장면 id. 작품 전체거나 방금 만든 곡이면 null 이다. */
  sceneId: string | null;
  /** 방금 호스팅으로 만든 곡: 생성 주문 키(저장할 때 일치를 확인한다). */
  generated?: { orderKey: string };
}

export type AssetItem = ImageAsset | AudioAsset;

/** `assets/02 웃음.webp` → `02 웃음`. */
export function assetTitle(file: string): string {
  const name = file.split('/').pop() ?? file;
  return name.replace(/\.[^.]+$/u, '');
}

export function packAssetUrl(packId: string, file: string): string {
  return 'oc-asset://pack/' + packId + '/' + file.split('/').map(encodeURIComponent).join('/');
}

/** 이미지 사이사이에 음원을 고르게 끼워 넣는다(한 그리드에서 섞여 보이게). 순서는 입력 순서를 지킨다. */
export function interleave<T>(images: readonly T[], audios: readonly T[]): T[] {
  if (!audios.length) return [...images];
  if (!images.length) return [...audios];
  const step = Math.max(2, Math.ceil(images.length / audios.length));
  const merged: T[] = [];
  let next = 0;
  images.forEach((image, index) => {
    merged.push(image);
    if ((index + 1) % step === 0 && next < audios.length) merged.push(audios[next++]!);
  });
  while (next < audios.length) merged.push(audios[next++]!);
  return merged;
}
