/* Video.js 10 浏览器模块按需从本地加载：核心 UI 与 HLS 合并为单个 chunk，DASH 引擎仅在播放 DASH 流时加载。 */
import type { VideojsFactory } from './types';
import { createV10Player } from './v10-player';

/** 保持与 `web/vendor/videojs/` 上游版本目录一致的标识（策略测试校验）。 */
export const VIDEOJS_VENDOR_ROOT = '/vendor/videojs/10.8.0/';

let loader: Promise<VideojsFactory> | null = null;
let dashLoader: Promise<void> | null = null;

export function ensureVideojs(): Promise<VideojsFactory> {
  loader ??= import('./videojs-bundle')
    .then(() => createV10Player)
    .catch((error: unknown) => { loader = null; throw error });
  return loader;
}

export function ensureDashVideo(): Promise<void> {
  if (typeof customElements !== 'undefined' && customElements.get('dash-video')) return Promise.resolve();
  dashLoader ??= import('./videojs-dash')
    .then(() => {})
    .catch((error: unknown) => { dashLoader = null; throw error });
  return dashLoader;
}
