import type { MediaItem } from '../catalog-grid/types';

export interface PlaybackSource {
  items: MediaItem[];
  title?: string;
  more?: (signal: AbortSignal) => Promise<PlaybackSource>;
}

// 用实际打开卡片的锚点传递列表，虚拟滚动卸下的卡片仍保留在数据里。
export const playbackSources = new WeakMap<HTMLElement, PlaybackSource>();
