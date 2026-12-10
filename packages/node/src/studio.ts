// Studio 전용 진입점(@opencharacter/node/studio). 데스크톱 Studio 조립·Studio 단독 메인은 node 를 이 경로로만 가져온다.
// 공개 모듈만 다시 내보낸다: 팩 파일·보관함, 연결 레지스트리·구독 로그인·토큰 저장소, Studio 호스트, 플러그인 설치·실행, 참고 자료.
// 대화 엔진·대화 저장소(db.sqlite)·구독 턴·결제 권한 검사는 여기서 닿지 않는다(본 앱의 구조 시험이 막는다). 본 앱 진입점(index.ts)은 이것을 확장한다.
export * from './files.ts';
export { createRefreshLock, type RefreshLock } from './file-lock.ts';
export * from './token-store.ts';
export * from './claude-code.ts';
export * from './login-chatgpt.ts';
export * from './login-grok.ts';
export * from './login-claude.ts';
export * from './login-gemini.ts';
export { onPath } from './win-exec.ts';
export * from './locale-settings.ts';
export * from './library.ts';
export * from './models.ts';
export * from './studio-host.ts';
export * from './pack-files.ts';
export { privateDraftOrigin } from './private-draft.ts';
export * from './scaffold.ts';
export { createNodeMcpNetwork, resolveHostAddresses } from './plugins/mcp-network.ts';
export { openPluginBridge } from './plugins/bridge.ts';
export { createClaudeBridgeExecutor } from './plugins/claude-runner.ts';
export { PluginStore } from './plugins/store.ts';
export { createPluginManager } from './plugins/install.ts';
export { createStdioTransport } from './plugins/stdio-transport.ts';
export { createBuiltin, loadBuiltins, localizeBuiltin, type Builtin, type BuiltinBundle, type BuiltinPorts } from './plugins/builtin.ts';
export { saveWebnovelDraft } from './plugins/webnovel.ts';
export * from './connections/index.ts';
export * from './refs/index.ts';
