// Studio 단독 렌더러 진입(studio.html). 앱 셸(서재·Story 전환·World 표시줄·커뮤니티·릴레이)을 열지 않고 Studio 단독 앱(@opencharacter/ui/studio-app)만 연다.
// 번들에 비공개 모듈이 실리지 않는다(bundle-boundary STUDIO_BUNDLE_LEFT, architecture STUDIO_APP_PRIVATE_LEFT 가 빈 채로 고정).
// 프리로드는 Studio 전용판(preload/studio.ts: window.engine 의 Studio 몫·window.pluginWire)이다. 화면 문구는 현재 언어 것만 읽는다.
import { getLocale, isLocale, setLocale } from '@opencharacter/core/locale';
// 판매 계산 도구는 넘기지 않는다(공개 빌드는 무료 올리기만). 유료 판매·정산 화면은 본 앱이 ProductSlots 로 끼운다.
import { hasDeclaredFsAccess, packCommand, packMarketLicense, scanDanger, type LocaleSettingsApi, type LoginEvent } from '@opencharacter/core/studio';
import { changeLocale, StudioApp, type PickImport } from '@opencharacter/ui/studio-app';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { rendererMessages } from '../locale/messages/rendererMessages.ts';
import { createIpcStudioHost } from '../studio-wire.ts';
import { createPluginClient, createStudioWorldClient, isStudioWorldWire, type PluginWire } from '../plugin-wire.ts';
import './style.css';

/** Studio 가 쓰는 프리로드 몫: 엔진 호출·이벤트, 언어 설정, 가져오기 고르기, 팩 목록 바뀜. */
interface StudioBridge {
  localeSettings: LocaleSettingsApi;
  invoke(method: string, args: unknown[]): Promise<unknown>;
  onEvent(fn: (event: unknown) => void): () => void;
  onPacksChanged?(fn: () => void): () => void;
  pickImport(): Promise<unknown>;
}

function isStudioBridge(value: unknown): value is StudioBridge {
  if (typeof value !== 'object' || value === null) return false;
  return 'invoke' in value && typeof value.invoke === 'function' && 'onEvent' in value && typeof value.onEvent === 'function'
    && 'pickImport' in value && typeof value.pickImport === 'function'
    && 'localeSettings' in value && !!value.localeSettings && typeof value.localeSettings === 'object'
    && 'read' in value.localeSettings && typeof value.localeSettings.read === 'function'
    && 'save' in value.localeSettings && typeof value.localeSettings.save === 'function';
}

function isPluginWire(value: unknown): value is PluginWire {
  return !!value && typeof value === 'object' && 'invoke' in value && typeof value.invoke === 'function'
    && 'subscribe' in value && typeof value.subscribe === 'function';
}

/** Studio 호스트 이벤트는 구독 로그인 진행뿐이다(본 앱의 대화 이벤트는 이 빌드에 없다). */
function isLoginEvent(value: unknown): value is LoginEvent {
  return typeof value === 'object' && value !== null && 'type' in value && value.type === 'login';
}

function isPicked(value: unknown): value is { kind: 'folder' | 'card' | 'ocpack'; path: string } {
  if (typeof value !== 'object' || value === null || !('kind' in value) || !('path' in value)) return false;
  return (value.kind === 'folder' || value.kind === 'card' || value.kind === 'ocpack') && typeof value.path === 'string';
}

const startupLocale = new URLSearchParams(location.search).get('locale');
if (isLocale(startupLocale)) {
  setLocale(startupLocale);
  document.documentElement.lang = startupLocale;
}

const bridge: unknown = Reflect.get(window, 'engine');
const pluginWire: unknown = Reflect.get(window, 'pluginWire');
const root = document.getElementById('root');
if (!root) throw new Error(rendererMessages('missingRootElement'));

if (!isStudioBridge(bridge) || !isPluginWire(pluginWire)) {
  root.textContent = rendererMessages('couldNotConnectToTheEngine');
} else {
  // e2e 하네스가 window.plugins.pluginApi 를 부르므로 본 앱과 같은 이름으로 걸어 둔다.
  const plugins = createPluginClient(cmd => pluginWire.invoke(cmd), fn => pluginWire.subscribe(fn));
  Reflect.set(window, 'plugins', plugins);
  const { checkManifest, pluginApi, hostedImages } = plugins;
  const engine = createIpcStudioHost({
    invoke: (method, args) => bridge.invoke(method, args),
    onEvent: (fn) => bridge.onEvent((event) => { if (isLoginEvent(event)) fn(event); }),
  });
  const pickImport: PickImport = async () => {
    const picked = await bridge.pickImport();
    return isPicked(picked) ? picked : null;
  };
  const packAsset = (id: string, path: string) => 'oc-asset://pack/' + [id, ...path.split('/')].map(encodeURIComponent).join('/');
  const authorTools = { packCommand, packMarketLicense, parseManifest: checkManifest, hasDeclaredFsAccess, scanDanger };
  // ALTR World 올리기: 프리로드가 연 중계가 있을 때만 넘긴다. 주소(ALTR_WORLD_ORIGIN)가 없는 빌드는 메인이 '설정 안 됨'으로 답해
  // 세계 게임 검사 칸에 '연결 꺼짐' 안내가 보인다(world.json 내보내기는 그대로).
  const studioWorld: unknown = Reflect.get(window, 'studioWorld');
  const worldPublish = isStudioWorldWire(studioWorld) ? createStudioWorldClient(studioWorld) : undefined;
  void changeLocale(getLocale()).catch(() => undefined).then(() => {
    createRoot(root).render(<StrictMode><StudioApp engine={engine} pluginApi={pluginApi} authorTools={authorTools} localeSettings={bridge.localeSettings}
      packAsset={packAsset} pickImport={pickImport} hostedImages={hostedImages} {...(bridge.onPacksChanged ? { onPacksChanged: bridge.onPacksChanged } : {})}
      {...(worldPublish ? { worldPublish } : {})} /></StrictMode>);
  });
}
