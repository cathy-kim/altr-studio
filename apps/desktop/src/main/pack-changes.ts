// 팩 목록 바뀜을 창에 알린다. 엔진(@opencharacter/node)이 가져오기·삭제 때 스스로 알리고,
// 엔진 밖에서 팩 폴더에 쓰는 Studio 편집기는 여기서 감싸 엔진에 알린다(engine.packsChanged).
import type { StudioEditor } from '@opencharacter/core/studio';

/** 창에 "팩 목록이 바뀜" 을 보내는 채널. 프리로드(engine.onPacksChanged)와 같은 이름이다(프리로드는 메인 모듈을 묶지 않는다). */
export const PACKS_CHANGED_CHANNEL = 'app:packs:changed';

/**
 * 팩 바뀜을 묶어 send 로 보낸다. 번들 설치처럼 여러 팩이 잇달아 바뀌어도 첫 바뀜부터 delayMs 안의 것은 한 번으로 보낸다.
 * 돌려주는 함수는 듣기를 멈추고 아직 보내지 않은 알림을 버린다(창이 닫힐 때).
 */
export function forwardPackChanges(subscribe: (listener: () => void) => () => void, send: () => void, delayMs = 100): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = subscribe(() => {
    if (timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      send();
    }, delayMs);
  });
  return () => {
    off();
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
}

/**
 * Studio 편집기가 팩 폴더에 쓰는 길(create·save·importImage)이 끝나면 changed(packId) 를 부른다.
 * 저장·그림 넣기는 실패해도 일부를 썼을 수 있어 그때도 부른다. 새 작품 만들기는 실패하면 임시 폴더를 지우므로 부르지 않는다.
 * 버전 되돌리기·채팅 고치기·그림 그리기는 이 save·importImage 를 거친다.
 */
export function announcePackWrites<E extends StudioEditor>(editor: E, changed: (packId: string) => void): E {
  const importImage = editor.importImage?.bind(editor);
  return {
    ...editor,
    async create(input: Parameters<StudioEditor['create']>[0]) {
      const id = await editor.create(input);
      changed(id);
      return id;
    },
    async save(id: string, edit: Parameters<StudioEditor['save']>[1]) {
      try {
        await editor.save(id, edit);
      } finally {
        changed(id);
      }
    },
    ...(importImage && {
      async importImage(id: string, dataUrl: string) {
        try {
          return await importImage(id, dataUrl);
        } finally {
          changed(id);
        }
      },
    }),
  };
}
