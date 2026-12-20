/* 桌面端内嵌 MPV 播放器（`PeachWindow.exe` 子窗口 + 下置贴合 Peach 网页控制条）。
 *
 * 仅在 `window.peachDesktop?.embeddedMpv === true` 时启用：
 * - 跳过 Video.js、`/api/stream`、`/api/hls` 和后端转码，直接调用 `/api/desktop/media-path` 取本地/NAS 路径；
 * - 通知常驻 `mpv.exe --wid=<HWND>` 原生硬解直出，视频框正下方渲染 44px 不重叠的 Peach 暗色控制条；
 * - 监听页面上打开的二级弹窗（如封面放大 Lightbox、设置面板），打开时自动隐藏原生视频层避免遮挡，关闭即恢复；
 * - 实时接收 MPV 进度并回写 `/api/play`、`/api/activity` 与 `/api/player/memory`，保持断点续播与已看标记同步。 */
import { api, fmtClock, realDuration } from '@peach/legacy/core';

import { invalidatePlayerMemory } from './memory';
import { playbackKey } from './progress';
import type { PlayerItem, PlayerResume } from './types';

export interface PeachDesktopBridge {
  embeddedMpv: boolean;
  coverVirtualHost: string;
  previewVirtualHost: string;
  send(msg: Record<string, unknown>): void;
}

interface WebViewHost {
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

interface MpvTrack {
  id: number;
  type: 'video' | 'audio' | 'sub';
  title?: string;
  lang?: string;
  selected?: boolean;
}

interface DesktopMediaPath {
  path: string;
  resume?: number;
  duration?: number;
}

const VOLUME_STORAGE_KEY = 'peach.mpv.volume.v1';
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const HOLD_SPEED = 2.5;
const HOLD_DELAY_MS = 250;
const MEDIA_PATH_CACHE_TTL_MS = 15_000;
const mediaPathCache = new Map<number, { at: number; promise: Promise<DesktopMediaPath> }>();

export function prefetchDesktopMediaPath(id: number | null | undefined): void {
  if (!isEmbeddedMpvAvailable() || id == null || !Number.isFinite(id) || id <= 0) return;
  void readDesktopMediaPath(id).catch(() => {});
}

function readDesktopMediaPath(id: number, signal?: AbortSignal): Promise<DesktopMediaPath> {
  const now = Date.now();
  const cached = mediaPathCache.get(id);
  if (cached && now - cached.at < MEDIA_PATH_CACHE_TTL_MS) {
    if (!signal) return cached.promise;
    return new Promise<DesktopMediaPath>((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason); return }
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      cached.promise.then(
        (val) => { signal.removeEventListener('abort', onAbort); resolve(val) },
        (err) => { signal.removeEventListener('abort', onAbort); reject(err) },
      );
    });
  }
  const promise = (api(`/api/desktop/media-path?id=${encodeURIComponent(id)}`) as Promise<DesktopMediaPath>).catch((err) => {
    if (mediaPathCache.get(id)?.promise === promise) mediaPathCache.delete(id);
    throw err;
  });
  mediaPathCache.set(id, { at: now, promise });
  if (mediaPathCache.size > 32) {
    const oldest = mediaPathCache.keys().next().value;
    if (oldest !== undefined) mediaPathCache.delete(oldest);
  }
  return signal ? readDesktopMediaPath(id, signal) : promise;
}

function desktopBridge(): PeachDesktopBridge | null {
  const win = window as unknown as { peachDesktop?: PeachDesktopBridge };
  return win.peachDesktop ?? null;
}

function webviewEvents(): WebViewHost | null {
  const win = window as unknown as { chrome?: { webview?: WebViewHost } };
  return win.chrome?.webview ?? null;
}

export function isEmbeddedMpvAvailable(): boolean {
  return Boolean(desktopBridge()?.embeddedMpv && webviewEvents());
}

function loadSavedVolume(): { volume: number; mute: boolean } {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (!raw) return { volume: 100, mute: false };
    const parsed = JSON.parse(raw) as { volume?: unknown; mute?: unknown };
    const vol = Number(parsed.volume);
    return {
      volume: Number.isFinite(vol) ? Math.max(0, Math.min(130, vol)) : 100,
      mute: Boolean(parsed.mute),
    };
  } catch {
    return { volume: 100, mute: false };
  }
}

function persistVolume(volume: number, mute: boolean): void {
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, JSON.stringify({ volume: Math.round(volume), mute }));
  } catch { /* ignore storage quota */ }
}

function hasBlockingOverlay(): boolean {
  const stage = document.getElementById('stage');
  for (const dialog of document.querySelectorAll('dialog[open]')) {
    if (dialog !== stage) return true;
  }
  const settings = document.querySelector('[data-settings-panel][data-open="true"], [data-modal-open="true"]');
  return Boolean(settings);
}

export interface DesktopMpvOptions {
  autoplay?: boolean | undefined;
  poster?: string | undefined;
  resume?: PlayerResume | null | undefined;
  onFallback?: (() => void) | undefined;
}

export function mountDesktopMpvPlayer(
  frame: HTMLElement,
  item: PlayerItem,
  options: DesktopMpvOptions = {},
): () => void {
  const bridge = desktopBridge();
  const webview = webviewEvents();
  if (!bridge || !webview) {
    options.onFallback?.();
    return () => {};
  }

  let released = false;
  let startedPlay = false;
  let paused = !(options.autoplay ?? true);
  let duration = realDuration(item.duration) || 0;
  let currentTime = options.resume?.time && options.resume.time > 0 ? options.resume.time : 0;
  let bufferedTime = 0;
  let seeking = false;
  let seekGuardUntil = 0;
  let scrubTimer = 0;
  let progressTimer = 0;
  let holdTimer = 0;
  let holdActive = false;
  let holdBaseSpeed = 1;
  let rightDownAt = 0;
  let lastScrubSent = 0;
  let pendingScrubTarget: number | null = null;
  let fullscreen = false;
  let buffering = true;
  let speed = 1;
  const savedVol = loadSavedVolume();
  let volume = savedVol.volume;
  let muted = savedVol.mute;
  let tracks: MpvTrack[] = [];
  let lastSavedTime = -1;
  let lastSaveStamp = 0;
  let initialVolumeSynced = false;

  const key = playbackKey('item', item);
  const controller = new AbortController();

  // Build non-overlapping player layout: top video surface + flush 44px Peach control bar underneath.
  const root = document.createElement('div');
  root.setAttribute('data-mpv-player', '');

  const surface = document.createElement('div');
  surface.setAttribute('data-mpv-surface', '');
  if (options.poster) {
    const posterImg = document.createElement('img');
    posterImg.setAttribute('data-mpv-poster', '');
    posterImg.src = options.poster;
    posterImg.alt = '';
    surface.append(posterImg);
  }
  const spinner = document.createElement('div');
  spinner.setAttribute('data-mpv-status', '');
  spinner.textContent = 'MPV';
  surface.append(spinner);

  const controls = document.createElement('div');
  controls.setAttribute('data-mpv-controls', '');

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.setAttribute('data-mpv-btn', 'play');
  playBtn.setAttribute('aria-label', 'Play / Pause');
  playBtn.textContent = paused ? '▶' : '⏸';

  const timeEl = document.createElement('span');
  timeEl.setAttribute('data-mpv-time', '');
  timeEl.textContent = `${fmtClock(currentTime)} / ${fmtClock(duration)}`;

  const seekWrap = document.createElement('div');
  seekWrap.setAttribute('data-mpv-seek-wrap', '');

  const seekTip = document.createElement('span');
  seekTip.setAttribute('data-mpv-seek-tip', '');
  seekTip.hidden = true;

  const seekTrack = document.createElement('div');
  seekTrack.setAttribute('data-mpv-track', '');

  const seekBuffered = document.createElement('div');
  seekBuffered.setAttribute('data-mpv-buffered', '');

  const seekPlayed = document.createElement('div');
  seekPlayed.setAttribute('data-mpv-played', '');

  seekTrack.append(seekBuffered, seekPlayed);

  const seekInput = document.createElement('input');
  seekInput.type = 'range';
  seekInput.min = '0';
  seekInput.max = String(Math.max(1, duration));
  seekInput.step = '0.5';
  seekInput.value = String(currentTime);
  seekInput.setAttribute('data-mpv-seek', '');

  seekWrap.append(seekTip, seekTrack, seekInput);

  const speedSelect = document.createElement('select');
  speedSelect.setAttribute('data-mpv-select', 'speed');
  speedSelect.setAttribute('aria-label', 'Speed');
  for (const s of SPEED_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = String(s);
    opt.textContent = `${s}x`;
    if (s === 1) opt.selected = true;
    speedSelect.append(opt);
  }

  const audioSelect = document.createElement('select');
  audioSelect.setAttribute('data-mpv-select', 'audio');
  audioSelect.setAttribute('aria-label', 'Audio');
  audioSelect.hidden = true;

  const subSelect = document.createElement('select');
  subSelect.setAttribute('data-mpv-select', 'sub');
  subSelect.setAttribute('aria-label', 'Subtitles');
  subSelect.hidden = true;

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.setAttribute('data-mpv-btn', 'mute');
  muteBtn.setAttribute('aria-label', 'Mute');
  muteBtn.textContent = muted || volume === 0 ? '🔇' : '🔊';

  const volInput = document.createElement('input');
  volInput.type = 'range';
  volInput.min = '0';
  volInput.max = '100';
  volInput.step = '1';
  volInput.value = String(Math.min(100, Math.round(volume)));
  volInput.setAttribute('data-mpv-volume', '');
  volInput.setAttribute('aria-label', 'Volume');

  const fsBtn = document.createElement('button');
  fsBtn.type = 'button';
  fsBtn.setAttribute('data-mpv-btn', 'fullscreen');
  fsBtn.setAttribute('aria-label', 'Fullscreen');
  fsBtn.textContent = '⛶';

  const mpvBadge = document.createElement('span');
  mpvBadge.setAttribute('data-mpv-badge', '');
  mpvBadge.textContent = 'MPV';

  controls.append(playBtn, timeEl, seekWrap, audioSelect, subSelect, speedSelect, muteBtn, volInput, mpvBadge, fsBtn);
  root.append(surface, controls);
  frame.append(root);

  const showOsd = (text: string, durationMs = 800) => {
    bridge.send({ type: 'mpv:osd', text, duration: durationMs });
  };

  const renderBars = () => {
    if (duration <= 0) {
      seekPlayed.style.width = '0%';
      seekBuffered.style.width = '0%';
      return;
    }
    const playedPct = Math.max(0, Math.min(100, (currentTime / duration) * 100));
    const bufPct = Math.max(playedPct, Math.min(100, (bufferedTime / duration) * 100));
    seekPlayed.style.width = `${playedPct.toFixed(2)}%`;
    seekBuffered.style.width = `${bufPct.toFixed(2)}%`;
  };

  const renderTime = () => {
    timeEl.textContent = `${fmtClock(currentTime)} / ${fmtClock(duration)}`;
    if (!seeking) {
      if (duration > 0) seekInput.max = String(duration);
      seekInput.value = String(Math.min(duration || currentTime, currentTime));
    }
    renderBars();
  };

  const applyVolume = (nextVolume: number, nextMuted: boolean, notifyOsd = true) => {
    volume = Math.max(0, Math.min(100, Math.round(nextVolume)));
    muted = nextMuted || volume === 0;
    volInput.value = String(volume);
    muteBtn.textContent = muted ? '🔇' : '🔊';
    persistVolume(volume, muted);
    bridge.send({ type: 'mpv:volume', volume, mute: muted });
    if (notifyOsd) showOsd(muted ? '🔇 Muted' : `🔊 ${volume}%`);
  };

  const applySpeed = (nextSpeed: number, notifyOsd = true) => {
    speed = nextSpeed;
    speedSelect.value = String(speed);
    bridge.send({ type: 'mpv:speed', speed });
    if (notifyOsd) showOsd(`${speed}x`);
  };

  const stepSpeed = (delta: number) => {
    const idx = SPEED_OPTIONS.findIndex((s) => Math.abs(s - speed) < 0.01);
    const base = idx >= 0 ? idx : SPEED_OPTIONS.indexOf(1);
    const nextIdx = Math.max(0, Math.min(SPEED_OPTIONS.length - 1, base + delta));
    applySpeed(SPEED_OPTIONS[nextIdx] ?? 1, true);
  };

  const doRelativeSeek = (deltaSec: number) => {
    currentTime = Math.max(0, duration > 0 ? Math.min(duration, currentTime + deltaSec) : currentTime + deltaSec);
    seekGuardUntil = performance.now() + 800;
    renderTime();
    bridge.send({ type: 'mpv:seek', time: deltaSec, relative: true });
    showOsd(deltaSec > 0 ? `⏩ +${deltaSec}s` : `⏪ ${deltaSec}s`);
    scheduleProgressSave();
  };

  const endHoldSpeed = () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0 }
    if (!holdActive) return;
    holdActive = false;
    applySpeed(holdBaseSpeed, false);
    showOsd(`${holdBaseSpeed}x`, 600);
  };

  const renderTracks = () => {
    const audioTracks = tracks.filter((tr) => tr.type === 'audio');
    const subTracks = tracks.filter((tr) => tr.type === 'sub');

    if (audioTracks.length > 1) {
      audioSelect.hidden = false;
      audioSelect.replaceChildren(...audioTracks.map((tr) => {
        const opt = document.createElement('option');
        opt.value = String(tr.id);
        opt.textContent = tr.title || tr.lang || `A${tr.id}`;
        if (tr.selected) opt.selected = true;
        return opt;
      }));
    } else {
      audioSelect.hidden = true;
    }

    if (subTracks.length > 0) {
      subSelect.hidden = false;
      const off = document.createElement('option');
      off.value = 'no';
      off.textContent = 'CC Off';
      const nodes = [off, ...subTracks.map((tr) => {
        const opt = document.createElement('option');
        opt.value = String(tr.id);
        opt.textContent = tr.title || tr.lang || `S${tr.id}`;
        if (tr.selected) opt.selected = true;
        return opt;
      })];
      subSelect.replaceChildren(...nodes);
    } else {
      subSelect.hidden = true;
    }
  };

  const reportProgress = (force = false, ended = false) => {
    if (released) return;
    const now = Date.now();
    if (!force && (now - lastSaveStamp < 5000 || Math.abs(currentTime - lastSavedTime) < 1)) return;
    lastSaveStamp = now;
    lastSavedTime = currentTime;
    const pos = ended ? 0 : Math.max(0, currentTime);
    invalidatePlayerMemory(key);
    void (api(`/api/player/memory?video=${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify({ position: { seconds: pos, updated_at: Date.now() } }),
    }) as Promise<unknown>).catch(() => {});
    if (duration > 0) {
      void (api('/api/activity', {
        method: 'POST',
        body: JSON.stringify({
          id: item.id,
          position: pos,
          duration,
          ended,
        }),
      }) as Promise<unknown>).catch(() => {});
    }
  };

  let lastRectKey = '';
  const syncRect = () => {
    if (released) return;
    const rect = surface.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const visible = !document.hidden
      && !hasBlockingOverlay()
      && rect.width > 16
      && rect.height > 16
      && rect.bottom > 0
      && rect.top < window.innerHeight;
    const x = Math.round(rect.left * dpr);
    const y = Math.round(rect.top * dpr);
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    const rectKey = `${visible ? 1 : 0}:${x}:${y}:${width}:${height}`;
    if (rectKey === lastRectKey) return;
    lastRectKey = rectKey;
    bridge.send({ type: 'mpv:rect', x, y, width, height, visible });
  };

  let rafRect = 0;
  const scheduleRect = () => {
    if (rafRect || released) return;
    rafRect = requestAnimationFrame(() => {
      rafRect = 0;
      syncRect();
    });
  };

  const resizeObserver = new ResizeObserver(scheduleRect);
  resizeObserver.observe(surface);
  resizeObserver.observe(document.documentElement);

  const stageScroll = frame.closest('[data-stage-scroll]');
  stageScroll?.addEventListener('scroll', scheduleRect, { passive: true });
  window.addEventListener('resize', scheduleRect, { passive: true });
  document.addEventListener('visibilitychange', scheduleRect);

  const overlayObserver = new MutationObserver(scheduleRect);
  overlayObserver.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open', 'data-open', 'data-modal-open'],
  });

  // Control interactions
  playBtn.addEventListener('click', () => {
    paused = !paused;
    playBtn.textContent = paused ? '▶' : '⏸';
    bridge.send({ type: 'mpv:pause', paused });
    showOsd(paused ? '⏸ Paused' : '▶ Playing', 700);
    if (paused) reportProgress(true);
  });

  const flushSeek = (target: number) => {
    lastScrubSent = performance.now();
    seekGuardUntil = lastScrubSent + 1200;
    bridge.send({ type: 'mpv:seek', time: target, relative: false });
  };

  const scheduleProgressSave = () => {
    if (progressTimer) clearTimeout(progressTimer);
    progressTimer = window.setTimeout(() => {
      progressTimer = 0;
      reportProgress(true);
    }, 1500);
  };

  seekWrap.addEventListener('pointermove', (event) => {
    if (duration <= 0) { seekTip.hidden = true; return }
    const rect = seekInput.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    seekTip.textContent = fmtClock(ratio * duration);
    seekTip.style.left = `${(ratio * 100).toFixed(2)}%`;
    seekTip.hidden = false;
  });
  seekWrap.addEventListener('pointerleave', () => { seekTip.hidden = true });

  controls.addEventListener('wheel', (event) => {
    event.preventDefault();
    const step = event.deltaY < 0 ? 5 : -5;
    applyVolume(volume + step, false, true);
  }, { passive: false });

  seekInput.addEventListener('input', () => {
    seeking = true;
    const target = Number(seekInput.value) || 0;
    currentTime = target;
    timeEl.textContent = `${fmtClock(currentTime)} / ${fmtClock(duration)}`;
    renderBars();
    const now = performance.now();
    const elapsed = now - lastScrubSent;
    if (elapsed >= 150) {
      pendingScrubTarget = null;
      if (scrubTimer) { clearTimeout(scrubTimer); scrubTimer = 0 }
      flushSeek(target);
    } else {
      pendingScrubTarget = target;
      if (!scrubTimer) {
        scrubTimer = window.setTimeout(() => {
          scrubTimer = 0;
          if (pendingScrubTarget != null && !released) {
            const next = pendingScrubTarget;
            pendingScrubTarget = null;
            flushSeek(next);
          }
        }, 150 - elapsed);
      }
    }
  });
  seekInput.addEventListener('change', () => {
    if (scrubTimer) { clearTimeout(scrubTimer); scrubTimer = 0 }
    pendingScrubTarget = null;
    const target = Number(seekInput.value) || 0;
    currentTime = target;
    seeking = false;
    flushSeek(target);
    scheduleProgressSave();
  });

  speedSelect.addEventListener('change', () => {
    applySpeed(Number(speedSelect.value) || 1, true);
  });

  audioSelect.addEventListener('change', () => {
    bridge.send({ type: 'mpv:track', kind: 'audio', id: Number(audioSelect.value) });
  });

  subSelect.addEventListener('change', () => {
    const raw = subSelect.value;
    bridge.send({ type: 'mpv:track', kind: 'sub', id: raw === 'no' ? 'no' : Number(raw) });
  });

  muteBtn.addEventListener('click', () => {
    applyVolume(volume, !muted, true);
  });

  volInput.addEventListener('input', () => {
    applyVolume(Number(volInput.value) || 0, false, true);
  });

  fsBtn.addEventListener('click', () => {
    bridge.send({ type: 'mpv:fullscreen', active: !fullscreen });
  });

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
      if (target !== seekInput && target !== volInput) return;
    }
    if (hasBlockingOverlay()) return;
    if (event.code === 'Space') {
      event.preventDefault();
      playBtn.click();
    } else if (event.code === 'ArrowLeft') {
      event.preventDefault();
      doRelativeSeek(event.shiftKey ? -30 : -5);
    } else if (event.code === 'ArrowRight') {
      event.preventDefault();
      if (event.shiftKey) {
        doRelativeSeek(30);
        return;
      }
      if (event.repeat) return;
      rightDownAt = performance.now();
      if (holdTimer) clearTimeout(holdTimer);
      holdTimer = window.setTimeout(() => {
        holdTimer = 0;
        if (released || rightDownAt === 0) return;
        holdBaseSpeed = speed;
        holdActive = true;
        applySpeed(HOLD_SPEED, false);
        showOsd(`▶▶ ${HOLD_SPEED}x`, 30000);
      }, HOLD_DELAY_MS);
    } else if (event.code === 'ArrowUp') {
      event.preventDefault();
      applyVolume(volume + 5, false, true);
    } else if (event.code === 'ArrowDown') {
      event.preventDefault();
      applyVolume(volume - 5, false, true);
    } else if (event.code === 'KeyF') {
      event.preventDefault();
      bridge.send({ type: 'mpv:fullscreen', active: !fullscreen });
    } else if (event.code === 'KeyM') {
      event.preventDefault();
      muteBtn.click();
    } else if (event.code === 'BracketLeft') {
      event.preventDefault();
      stepSpeed(-1);
    } else if (event.code === 'BracketRight') {
      event.preventDefault();
      stepSpeed(1);
    } else if (event.code === 'Backspace') {
      event.preventDefault();
      applySpeed(1, true);
    } else if (event.code === 'Comma') {
      event.preventDefault();
      bridge.send({ type: 'mpv:frame-step', back: true });
      showOsd('⏮ -1f', 600);
    } else if (event.code === 'Period') {
      event.preventDefault();
      bridge.send({ type: 'mpv:frame-step', back: false });
      showOsd('⏭ +1f', 600);
    }
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code !== 'ArrowRight') return;
    if (rightDownAt === 0) return;
    const heldMs = performance.now() - rightDownAt;
    rightDownAt = 0;
    if (holdActive) {
      endHoldSpeed();
      return;
    }
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0 }
    if (heldMs < HOLD_DELAY_MS) doRelativeSeek(5);
  };
  const onWindowBlur = () => {
    rightDownAt = 0;
    endHoldSpeed();
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);

  const onMessage = (event: { data: unknown }) => {
    if (released) return;
    let payload: Record<string, unknown> | null = null;
    try {
      payload = typeof event.data === 'string'
        ? JSON.parse(event.data) as Record<string, unknown>
        : (event.data as Record<string, unknown> | null);
    } catch {
      return;
    }
    if (!payload || payload.channel !== 'peach:mpv') return;
    const type = String(payload.type || '');
    if (type === 'playback-restart' || type === 'file-loaded') {
      buffering = false;
      seekGuardUntil = 0;
      spinner.hidden = true;
      surface.setAttribute('data-mpv-ready', '');
      if (!startedPlay && !paused) {
        startedPlay = true;
        void (api('/api/play', { method: 'POST', body: JSON.stringify({ id: item.id }) }) as Promise<unknown>).catch(() => {});
      }
      scheduleRect();
      return;
    }
    if (type === 'fullscreen') {
      fullscreen = Boolean(payload.active);
      fsBtn.textContent = fullscreen ? '⤢' : '⛶';
      scheduleRect();
      return;
    }
    if (type === 'escape') {
      const stage = document.getElementById('stage') as HTMLDialogElement | null;
      if (stage?.open) stage.dispatchEvent(new Event('cancel', { cancelable: true }));
      return;
    }
    if (type === 'property') {
      const name = String(payload.name || '');
      const val = payload.value;
      if (name === 'time-pos' && typeof val === 'number' && Number.isFinite(val)) {
        if (!seeking && performance.now() >= seekGuardUntil) {
          currentTime = val;
          renderTime();
        }
        reportProgress(false);
      } else if (name === 'demuxer-cache-time' && typeof val === 'number' && Number.isFinite(val)) {
        bufferedTime = Math.max(0, val);
        renderBars();
      } else if (name === 'seeking' && typeof val === 'boolean') {
        if (!val) seekGuardUntil = 0;
        spinner.hidden = !val && !buffering;
      } else if (name === 'duration' && typeof val === 'number' && val > 0) {
        duration = val;
        renderTime();
      } else if (name === 'pause' && typeof val === 'boolean') {
        paused = val;
        playBtn.textContent = paused ? '▶' : '⏸';
        if (!paused && !startedPlay) {
          startedPlay = true;
          void (api('/api/play', { method: 'POST', body: JSON.stringify({ id: item.id }) }) as Promise<unknown>).catch(() => {});
        }
        if (paused) reportProgress(true);
      } else if (name === 'paused-for-cache' && typeof val === 'boolean') {
        buffering = val;
        spinner.hidden = !buffering;
      } else if (name === 'volume' && typeof val === 'number' && Number.isFinite(val)) {
        const nextVol = Math.max(0, Math.min(100, Math.round(val)));
        const changed = initialVolumeSynced && Math.abs(nextVol - Math.round(volume)) >= 1;
        initialVolumeSynced = true;
        volume = nextVol;
        volInput.value = String(volume);
        muteBtn.textContent = muted || volume === 0 ? '🔇' : '🔊';
        persistVolume(volume, muted);
        if (changed) showOsd(muted || volume === 0 ? '🔇 Muted' : `🔊 ${volume}%`);
      } else if (name === 'mute' && typeof val === 'boolean') {
        muted = val;
        muteBtn.textContent = muted || volume === 0 ? '🔇' : '🔊';
      } else if (name === 'speed' && typeof val === 'number' && val > 0) {
        speed = val;
        speedSelect.value = String(speed);
      } else if (name === 'track-list' && Array.isArray(val)) {
        tracks = val as MpvTrack[];
        renderTracks();
      } else if (name === 'eof-reached' && val === true) {
        reportProgress(true, true);
        frame.dispatchEvent(new Event('ended', { bubbles: true }));
      }
    }
  };
  webview.addEventListener('message', onMessage);

  // Use prefetched local/NAS path (0ms if warmed on pointerdown) and launch in resident MPV.
  void readDesktopMediaPath(item.id, controller.signal)
    .then((info) => {
      if (released) return;
      if (!info || !info.path) throw new Error('missing path');
      if (info.duration && info.duration > 0) duration = info.duration;
      const start = options.resume?.time != null ? options.resume.time : (info.resume ?? 0);
      currentTime = start;
      renderTime();
      syncRect();
      bridge.send({
        type: 'mpv:load',
        path: info.path,
        start,
        paused,
        volume,
        mute: muted,
        speed,
      });
    })
    .catch(() => {
      if (released) return;
      cleanup();
      options.onFallback?.();
    });

  const cleanup = () => {
    if (released) return;
    released = true;
    controller.abort();
    if (rafRect) cancelAnimationFrame(rafRect);
    if (scrubTimer) clearTimeout(scrubTimer);
    if (progressTimer) clearTimeout(progressTimer);
    if (holdTimer) clearTimeout(holdTimer);
    mediaPathCache.delete(item.id);
    reportProgress(true);
    bridge.send({ type: 'mpv:stop' });
    resizeObserver.disconnect();
    overlayObserver.disconnect();
    stageScroll?.removeEventListener('scroll', scheduleRect);
    window.removeEventListener('resize', scheduleRect);
    document.removeEventListener('visibilitychange', scheduleRect);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    webview.removeEventListener('message', onMessage);
    root.remove();
  };

  return cleanup;
}
