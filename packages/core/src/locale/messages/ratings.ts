import { registerMessages, t } from '../runtime.ts';
import type { Locale } from '../settings.ts';
import type { Rating } from '@brnd-corp/altr-pack';
import ko from './ratings.ko.ts';
import en from './ratings.en.ts';
import ja from './ratings.ja.ts';
import zhCN from './ratings.zh-CN.ts';
import zhTW from './ratings.zh-TW.ts';

registerMessages('ratings', { ko, en, ja, 'zh-CN': zhCN, 'zh-TW': zhTW });
export function ratingLabel(rating: Rating, locale?: Locale) {
  return t('ratings.' + rating, {}, locale);
}
