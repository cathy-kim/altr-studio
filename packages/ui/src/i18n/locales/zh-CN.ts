// zh-CN 화면 문구 묶음. 동적 import 로만 읽는다(load.ts). everyLocale 로 시작하는 영역은 다섯 언어를 함께 싣는 영역이라 뺀다.
import { areasOf } from '../catalog.ts';

export default areasOf(import.meta.glob<Record<string, string>>(['../messages/*.zh-CN.ts', '!../messages/everyLocale*.zh-CN.ts'], { eager: true, import: 'default' }));
