import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FAILURE_DAYS, FAILURE_KEY, FIRST_FRAME_MS, browserSignature, clearDecodeFailure, decodeFallbackStatus, decodeParam,
  rememberDecodeFailure, resetDecodeProbe, watchDecoding,
} from '../src/player/decode-support';
import { fallbackStreamSource, playableStreamSource } from '../src/player/stream';

function browserDecodes(codecs: string[], supported = true) {
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType')
    .mockImplementation((type: string) => (codecs.some(codec => type.includes(codec)) ? 'probably' : ''));
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
    mediaCapabilities: { decodingInfo: vi.fn(async () => ({ supported })) },
  }));
}

function plans(): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify({ protocol: 'range', src: '/stream?id=7', mime_type: 'video/mp4' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return urls;
}

beforeEach(() => resetDecodeProbe());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear() });

describe('解码能力探测', () => {
  it('按 canPlayType 与 mediaCapabilities 报 HEVC、10 位与 hev1', async () => {
    browserDecodes(['hvc1.1.6', 'hvc1.2.4', 'hev1']);
    expect(await decodeParam()).toBe('hevc,hevc10,hev1');
  });

  it('Safari 不认 hev1、没有 10 位时只报能解的', async () => {
    browserDecodes(['hvc1.1.6']);
    expect(await decodeParam()).toBe('hevc');
  });

  it('canPlayType 说能、mediaCapabilities 说不支持时不报', async () => {
    browserDecodes(['hvc1.1.6', 'hev1'], false);
    expect(await decodeParam()).toBe('');
  });

  it('设置为总是转码或总是直放时不看探测', async () => {
    browserDecodes([]);
    expect(await decodeParam('direct')).toBe('hevc,hevc10,hev1');
    browserDecodes(['hvc1.1.6']);
    expect(await decodeParam('transcode')).toBe('');
  });

  it('单次失败不锁死全库；同一浏览器主版本累计两次后 7 天内不报，升级或过期后重新报', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType')
      .mockImplementation((type: string) => (type.includes('hvc1.1.6') ? 'probably' : ''));
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0) Edg/159.0.0.0',
      mediaCapabilities: { decodingInfo: vi.fn(async () => ({ supported: true })) },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T00:00:00Z'));
    rememberDecodeFailure();
    expect(decodeFallbackStatus().locked).toBe(false);
    expect(await decodeParam()).toBe('hevc');

    rememberDecodeFailure();
    expect(decodeFallbackStatus().locked).toBe(true);
    expect(await decodeParam()).toBe('');
    expect(await decodeParam('direct')).toBe('hevc,hevc10,hev1');

    // 过期前升级浏览器主版本，自动作废旧锁并重新探测。
    expect(browserSignature('Mozilla/5.0 (Windows NT 10.0) Edg/160.0.0.0')).toBe('Edg/160');
    expect(decodeFallbackStatus(Date.now(), 'Mozilla/5.0 (Windows NT 10.0) Edg/160.0.0.0').locked).toBe(false);

    vi.setSystemTime(new Date(Date.now() + FAILURE_DAYS * 86_400_000 + 1000));
    expect(decodeFallbackStatus().locked).toBe(false);
    expect(await decodeParam()).toBe('hevc');
  });

  it('兼容旧版时间戳锁：超过 7 天自动解锁，7 天内可手动恢复直放', async () => {
    browserDecodes(['hvc1.1.6']);
    vi.useFakeTimers({ toFake: ['Date'] });
    const now = new Date('2026-12-21T12:00:00Z').getTime();
    vi.setSystemTime(now);
    localStorage.setItem(FAILURE_KEY, String(now - 26 * 86_400_000));
    expect(decodeFallbackStatus(now).locked).toBe(false);
    expect(await decodeParam()).toBe('hevc');

    localStorage.setItem(FAILURE_KEY, String(now - 2 * 86_400_000));
    expect(decodeFallbackStatus(now).locked).toBe(true);
    expect(await decodeParam()).toBe('');
    clearDecodeFailure();
    expect(decodeFallbackStatus(now).locked).toBe(false);
    expect(await decodeParam()).toBe('hevc');
  });
});

describe('起播计划带上能力', () => {
  it('报了能解时计划带 decode，片源记着它；首次回退只把当前片切回转码，累计两次才暂缓自动探测', async () => {
    browserDecodes(['hvc1.1.6']);
    const urls = plans();
    expect(await playableStreamSource({ id: 7 }, 's')).toEqual({ src: '/stream?id=7', type: 'video/mp4', decode: 'hevc' });
    expect(urls[0]).toBe('/api/stream-plan?id=7&session=s&decode=hevc');
    expect(await fallbackStreamSource({ id: 7 }, 's')).toEqual({ src: '/stream?id=7', type: 'video/mp4' });
    expect(urls[1]).toBe('/api/stream-plan?id=7&session=s');
    expect(await decodeParam()).toBe('hevc');
    expect(await fallbackStreamSource({ id: 7 }, 's2')).toEqual({ src: '/stream?id=7', type: 'video/mp4' });
    expect(await decodeParam()).toBe('');
  });
});

describe('首帧看守', () => {
  function video(frames: number, width = 1920) {
    const element = document.createElement('video') as HTMLVideoElement;
    let time = 0, error: MediaError | null = null;
    Object.defineProperties(element, {
      currentTime: { get: () => time, set: (value: number) => { time = value } },
      paused: { get: () => false },
      videoWidth: { get: () => width },
      error: { get: () => error },
    });
    element.getVideoPlaybackQuality = () => ({ totalVideoFrames: frames } as VideoPlaybackQuality);
    return { element, advance: (seconds: number) => { time += seconds }, fail: (code: number) => { error = { code } as MediaError } };
  }

  it('时间在走却 0 帧算解不出来，只回调一次', () => {
    vi.useFakeTimers();
    const { element, advance } = video(0);
    const failed = vi.fn();
    watchDecoding(element, failed, new AbortController().signal);
    element.dispatchEvent(new Event('playing'));
    advance(2); vi.advanceTimersByTime(FIRST_FRAME_MS);
    element.dispatchEvent(new Event('error'));
    expect(failed).toHaveBeenCalledOnce();
  });

  it('解出了帧就不再管；网络错误不算解码失败', () => {
    vi.useFakeTimers();
    const ok = video(30);
    const failed = vi.fn();
    watchDecoding(ok.element, failed, new AbortController().signal);
    ok.element.dispatchEvent(new Event('playing'));
    ok.advance(2); vi.advanceTimersByTime(FIRST_FRAME_MS);
    const network = video(0);
    watchDecoding(network.element, failed, new AbortController().signal);
    network.fail(2);
    network.element.dispatchEvent(new Event('error'));
    expect(failed).not.toHaveBeenCalled();
  });

  it('解码与格式错误立刻回调；拆掉播放器后不再回调', () => {
    const failed = vi.fn();
    const { element, fail } = video(0);
    const cleanup = new AbortController();
    watchDecoding(element, failed, cleanup.signal);
    fail(4);
    element.dispatchEvent(new Event('error'));
    expect(failed).toHaveBeenCalledOnce();
    const late = video(0);
    const gone = new AbortController();
    watchDecoding(late.element, failed, gone.signal);
    gone.abort();
    late.fail(3);
    late.element.dispatchEvent(new Event('error'));
    expect(failed).toHaveBeenCalledOnce();
  });
});
