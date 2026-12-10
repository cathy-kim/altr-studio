// 다섯 언어 문구를 한꺼번에 견주는 키(장르 별칭·버전 메모·마켓 분류 배지)와, 언어 묶음을 못 읽었을 때의 안내.
// 언어별로 나눠 불러오는 묶음(locales/*.ts)에서 빼고 이 영역만 다섯 언어를 함께 등록한다. 쓰는 모듈이 이 파일을 import 한다.
// 본 앱 키(옛 저장값 이전에 쓰는 기본 프로필 이름)는 본 앱이 같은 방식으로 따로 등록한다.
import { registerMessages } from '../index.ts';
import ko from './everyLocale.ko.ts';
import en from './everyLocale.en.ts';
import ja from './everyLocale.ja.ts';
import zhCN from './everyLocale.zh-CN.ts';
import zhTW from './everyLocale.zh-TW.ts';

registerMessages('everyLocale', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });
