/* 外观与版式设置的应用层（@peach/appearance）：偏好 store、启动归一化、文档属性、CSS 变量与版式开关。
 * Application 与 React 页面引用同一份源码，随 peach-app.js 发出。
 * 路由与目录的 JAV、首页判据由 application/layout.js 计算后作为参数传入。 */
export {
  AFTER_PLAYBACK_CHOICES, allowedSetting, appSettingsStore, applySyncedSettings, DEFAULT_SETTINGS, FEED_COMPILATION_KEYS, FOLLOW_INITIAL_DAYS,
  normalizeAppSettings, postSearchHistoryLimit, readAppSettings, SETTINGS_KEY, THEME_CHOICES,
} from './settings';
export type { AfterPlayback, AppSettings, SyncedEffect, SyncedSettings } from './settings';
export { applyTheme, subscribeTheme, THEME_OPTIONS, themeIsDark, watchSystemTheme } from './theme';
export { applyDensity, currentDensity, paintPhotoSizeButton, TILES, toggleDensity } from './density';
export type { Density } from './density';
export {
  cardLayoutFor, cardRatio, COVER_FRONT_RATIO, gridLayout, homeLayout, JAV_LAYOUTS, javLayout, PHOTO_LAYOUTS, PHOTO_SIZES,
  photoLayout, photoSize, storeHomeLayout, storeJavLayout, storePhotoLayout, storePhotoSize, storeVideoLayout,
} from './layout';
export type { GridLayout } from './layout';
export { ACCENT_CHOICES, ACCENTS, applyAccent, chooseAccent, DEFAULT_ACCENT, normalizeAccent } from './accent';
export type { AccentSettings } from './accent';
