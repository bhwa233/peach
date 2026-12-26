/* 每部视频共用一次读取、按身份串行提交；所有设置保存在字幕清单文件中。 */
import { api } from '@peach/legacy/core';
import type { CaptionStyle } from './subtitle-style';
import type { QualityLevelList, VjsPlayer } from './types';
import { playerHost } from './host';
import { t } from '../i18n';

export interface PlayerMemoryValue {
  selected: string | null;
  tracks: { key: string; name: string; src: string }[];
  position?: { seconds: number; updated_at: number };
  rotation?: number;
  rate?: number;
  caption_style?: Partial<CaptionStyle>;
  subtitle_offsets?: Record<string, number>;
  quality_pixels?: number;
}
export type PlayerMemoryPatch = Partial<Omit<PlayerMemoryValue, 'tracks'>> & {
  track?: { key: string; name: string; text: string };
};
const pending = new Map<string, Promise<unknown>>();
const autoChineseSubtitles = () => {
  try { return playerHost().settings().autoChineseSubtitles === true } catch { return false }
};
const MEMORY_CACHE_TTL_MS = 5000;
const memoryReadCache = new Map<string, { at: number; promise: Promise<PlayerMemoryValue> }>();

export function memoryRequestUrl(identity: string): string {
  const base = `/api/player/memory?video=${encodeURIComponent(identity)}`;
  return base + (autoChineseSubtitles() ? '&auto=zh' : '');
}

export function invalidatePlayerMemory(identityOrUrl: string): void {
  const base = identityOrUrl.startsWith('/api/player/memory?')
    ? identityOrUrl.replace(/&auto=zh$/, '')
    : `/api/player/memory?video=${encodeURIComponent(identityOrUrl)}`;
  memoryReadCache.delete(base);
  memoryReadCache.delete(`${base}&auto=zh`);
}

export function readPlayerMemory(identity: string, signal?: AbortSignal): Promise<PlayerMemoryValue> {
  const url = memoryRequestUrl(identity);
  const now = Date.now();
  const cached = memoryReadCache.get(url);
  if (cached && now - cached.at < MEMORY_CACHE_TTL_MS) {
    if (!signal) return cached.promise;
    return new Promise<PlayerMemoryValue>((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason); return }
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      cached.promise.then(
        value => { signal.removeEventListener('abort', onAbort); resolve(value) },
        error => { signal.removeEventListener('abort', onAbort); reject(error) },
      );
    });
  }
  const promise = (api(url) as Promise<PlayerMemoryValue>).catch(error => {
    if (memoryReadCache.get(url)?.promise === promise) memoryReadCache.delete(url);
    throw error;
  });
  // Map 不会随 TTL 自动淘汰。连续切片时释放过期的字幕清单和进度。
  for (const [key, entry] of memoryReadCache) {
    if (now - entry.at >= MEMORY_CACHE_TTL_MS) memoryReadCache.delete(key);
  }
  memoryReadCache.set(url, { at: now, promise });
  if (!signal) return promise;
  return new Promise<PlayerMemoryValue>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return }
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    );
  });
}

export function prefetchPlayerMemory(identity: string): void {
  if (!identity) return;
  void readPlayerMemory(identity).catch(() => {});
}
const sessions = new WeakMap<VjsPlayer, PlayerMemory>();

class PlayerMemory {
  private cleanup = new AbortController();
  private reading: Promise<PlayerMemoryValue> | undefined;
  private listeners = new Set<() => void>();
  private restorers = new Set<(value: PlayerMemoryValue) => void>();
  private restored: PlayerMemoryValue | undefined;
  private unsaved: PlayerMemoryPatch = {};
  private identity: string;
  private url: string;
  error = '';

  constructor(player: VjsPlayer) {
    this.identity = player.peachPlaybackKey || (player.peachItem?.id ? `item:${player.peachItem.id}` : '');
    this.url = this.identity ? `/api/player/memory?video=${encodeURIComponent(this.identity)}` : '';
    player.on('dispose', () => { sessions.delete(player); this.cleanup.abort(); this.listeners.clear(); this.restorers.clear() });
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener) };
  }
  private changed() { if (!this.cleanup.signal.aborted) this.listeners.forEach(listener => listener()) }
  restore(apply: (value: PlayerMemoryValue) => void) {
    this.restorers.add(apply);
    if (this.restored) apply(this.restored);
    else void this.load().catch(() => {});
  }
  load() {
    if (!this.identity) return Promise.resolve({ selected: null, tracks: [] } as PlayerMemoryValue);
    return this.reading ||= (async () => {
      await pending.get(this.url)?.catch(() => {});
      // 设置里打开了自动中文字幕时，服务端替没选过字幕的影片推导一条中文轨（不写记忆）。
      const value = await readPlayerMemory(this.identity, this.cleanup.signal);
      if (!this.cleanup.signal.aborted) {
        this.restored = value; this.restorers.forEach(apply => apply(value)); this.changed();
      }
      return value;
    })().catch(error => {
      this.reading = undefined;
      if (!this.cleanup.signal.aborted) { this.error = t('catalog:playerMemory.loadFailed'); this.changed() }
      throw error;
    });
  }
  save(value: PlayerMemoryPatch) {
    if (!this.url) return Promise.resolve();
    invalidatePlayerMemory(this.url);
    const task = (pending.get(this.url) || Promise.resolve()).catch(() => {}).then(async () => {
      const patch = { ...this.unsaved, ...value,
        ...(value.caption_style ? { caption_style: { ...this.unsaved.caption_style, ...value.caption_style } } : {}),
        ...(value.subtitle_offsets ? { subtitle_offsets: { ...this.unsaved.subtitle_offsets, ...value.subtitle_offsets } } : {}) };
      try {
        const response = await fetch(this.url, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch), keepalive: !patch.track });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw new Error(body?.error || body?.detail || t('catalog:playerMemory.saveFailed'));
        }
        this.unsaved = {}; this.error = '';
      } catch (error) {
        this.unsaved = patch;
        this.error = error instanceof Error ? error.message : t('catalog:playerMemory.saveFailed');
        throw error;
      } finally { this.changed() }
    });
    pending.set(this.url, task);
    void task.finally(() => { if (pending.get(this.url) === task) pending.delete(this.url) }).catch(() => {});
    return task;
  }
  async retry() {
    try {
      if (Object.keys(this.unsaved).length) await this.save({ ...this.unsaved });
      else { this.reading = undefined; await this.load(); this.error = ''; this.changed() }
    } catch { /* 原位保留原因与重试入口 */ }
  }
}

export function playerMemory(player: VjsPlayer) {
  let memory = sessions.get(player);
  if (!memory) { memory = new PlayerMemory(player); sessions.set(player, memory) }
  return memory;
}

export function qualityPixels(width: unknown, height: unknown): number {
  const edges = [Number(width), Number(height)].filter(edge => edge > 0);
  return edges.length ? Math.min(...edges) : 0;
}

/** 按轨道序号应用本次选择。-1 交给播放器自动选档。 */
export function setAdaptiveQuality(levels: QualityLevelList, selected: number): void {
  for (let index = 0; index < levels.length; index++) {
    const level = levels[index]!;
    const enabled = selected === -1 || selected === index;
    if (level.enabled !== enabled) level.enabled = enabled;
  }
}

/** 倍速只在用户选择时写入；媒体换源后恢复同一部视频的设置。 */
export function mountPlaybackRate(player: VjsPlayer, video: HTMLVideoElement) {
  const memory = playerMemory(player);
  let rate = Number(player.playbackRate()) || 1, touched = false;
  const apply = () => {
    video.defaultPlaybackRate = rate;
    if (Number(player.playbackRate()) !== rate) player.playbackRate(rate);
  };
  memory.restore(saved => {
    if (!touched && !player.isDisposed() && saved.rate !== undefined) { rate = saved.rate; apply() }
  });
  video.addEventListener('loadedmetadata', apply);
  player.on('dispose', () => video.removeEventListener('loadedmetadata', apply));
  return {
    current: () => rate,
    set(next: number) {
      touched = true; rate = next; apply();
      void memory.save({ rate }).catch(() => {});
    },
  };
}
