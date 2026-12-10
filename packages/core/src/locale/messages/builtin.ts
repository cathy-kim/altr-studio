import { registerMessages } from '../runtime.ts';
import en from './builtin.en.ts';
import ja from './builtin.ja.ts';
import zhCN from './builtin.zh-CN.ts';
import zhTW from './builtin.zh-TW.ts';
import ko from './builtin.ko.ts';

registerMessages('builtin', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });
