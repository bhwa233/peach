/* 这台浏览器能解哪些视频编码，报给 `/api/stream-plan` 的 `decode=`（ADR-0163）。
 *
 * 服务端知道片子是什么编码，不知道对面能不能解；能解的 HEVC 直接放原文件，不占服务端 CPU。
 * 探测只做一次：`canPlayType` 先筛，有 `mediaCapabilities` 时再确认。报能解却解不出来时由播放器调
 * `rememberDecodeFailure`：单次瞬时卡顿只把当前这部片切回转码，同一浏览器主版本在锁定期内累计失败
 * 达到阈值才暂时跳过自动 HEVC 探测，浏览器升级、到期或用户在播放设置里手动恢复后重新探测。 */

/** 「HEVC 播放方式」：自动按探测结果；总是转码不报 HEVC；总是直放三项都报。 */
export const HEVC_PLAYBACK_MODES = ['auto', 'transcode', 'direct'] as const;
export type HevcPlayback = (typeof HEVC_PLAYBACK_MODES)[number];

const MAIN = 'hvc1.1.6.L153.B0';
const MAIN10 = 'hvc1.2.4.L153.B0';
const HEV1 = 'hev1.1.6.L153.B0';
const ALL = ['hevc', 'hevc10', 'hev1'];
export const FAILURE_KEY = 'peach.decode-fallback.v1';
export const DECODE_FALLBACK_EVENT = 'peach-decode-fallback-change';
export const FAILURE_DAYS = 7;
export const FAILURE_THRESHOLD = 2;
/** 起播后这么久仍没解出一帧，算解不出来。 */
export const FIRST_FRAME_MS = 4000;

export interface DecodeFallbackStatus {
  locked: boolean;
  at: number | null;
  count: number;
  expiresAt: number | null;
  browser: string;
}

interface FailureRecord {
  at: number;
  count: number;
  version: string;
}

let probed: Promise<string[]> | null = null;

/** 提取影响解码能力的浏览器主版本标识，升级后自动作废旧降级锁。 */
export function browserSignature(userAgent?: string): string {
  let ua = userAgent;
  if (ua === undefined) {
    try { ua = typeof navigator !== 'undefined' ? navigator.userAgent : '' } catch { ua = '' }
  }
  const match = ua.match(/\b(Edg|OPR|Firefox|Chrome|CriOS|FxiOS)\/(\d+)/)
    || ua.match(/\bVersion\/(\d+).*Safari\//);
  if (!match) return '';
  if (match[0].includes('Safari/') && !match[2]) return `Safari/${match[1]}`;
  return `${match[1]}/${match[2]}`;
}

function readFailureRecord(): FailureRecord | null {
  try {
    const raw = localStorage.getItem(FAILURE_KEY);
    if (!raw) return null;
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as Partial<FailureRecord> | null;
      const at = Number(parsed?.at);
      const count = Number(parsed?.count);
      if (!Number.isFinite(at) || at <= 0) return null;
      return {
        at,
        count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 1,
        version: typeof parsed?.version === 'string' ? parsed.version : '',
      };
    }
    const at = Number(raw);
    if (!Number.isFinite(at) || at <= 0) return null;
    // 旧版只存单个时间戳：没有浏览器版本信息，视为已达到阈值并沿用新的 7 天有效期自动过期。
    return { at, count: FAILURE_THRESHOLD, version: '' };
  } catch { return null }
}

function notifyFailureChange(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(DECODE_FALLBACK_EVENT));
  }
}

export function decodeFallbackStatus(now = Date.now(), userAgent?: string): DecodeFallbackStatus {
  const browser = browserSignature(userAgent);
  const record = readFailureRecord();
  if (!record) return { locked: false, at: null, count: 0, expiresAt: null, browser };
  const expired = now - record.at >= FAILURE_DAYS * 86_400_000;
  const upgraded = Boolean(record.version && browser && record.version !== browser);
  if (expired || upgraded) return { locked: false, at: null, count: 0, expiresAt: null, browser };
  const locked = record.count >= FAILURE_THRESHOLD;
  return {
    locked,
    at: record.at,
    count: record.count,
    expiresAt: locked ? record.at + FAILURE_DAYS * 86_400_000 : null,
    browser,
  };
}

async function decodes(video: HTMLVideoElement, codec: string): Promise<boolean> {
  const type = `video/mp4; codecs="${codec}"`;
  try { if (!video.canPlayType(type)) return false } catch { return false }
  const capabilities = (navigator as Navigator & { mediaCapabilities?: MediaCapabilities }).mediaCapabilities;
  if (typeof capabilities?.decodingInfo !== 'function') return true;
  try {
    const result = await capabilities.decodingInfo({
      type: 'file', video: { contentType: type, width: 1920, height: 1080, bitrate: 8_000_000, framerate: 30 },
    });
    return result.supported;
  } catch { return false }
}

async function probe(): Promise<string[]> {
  const video = document.createElement('video');
  if (!await decodes(video, MAIN)) return [];
  const found = ['hevc'];
  if (await decodes(video, MAIN10)) found.push('hevc10');
  if (await decodes(video, HEV1)) found.push('hev1');
  return found;
}

function failedRecently(now = Date.now()): boolean {
  return decodeFallbackStatus(now).locked;
}

/** `decode=` 的值；空串表示什么都不报，服务端照旧转码。 */
export async function decodeParam(mode: HevcPlayback = 'auto'): Promise<string> {
  if (mode === 'transcode') return '';
  if (mode === 'direct') return ALL.join(',');
  if (failedRecently()) return '';
  return (await (probed ??= probe())).join(',');
}

export function rememberDecodeFailure(now = Date.now()): void {
  const browser = browserSignature();
  const previous = decodeFallbackStatus(now);
  const next: FailureRecord = { at: now, count: previous.count + 1, version: browser };
  try { localStorage.setItem(FAILURE_KEY, JSON.stringify(next)) } catch { /* 写不进去时下次照样先试直放。 */ }
  notifyFailureChange();
}

export function clearDecodeFailure(): void {
  probed = null;
  try { localStorage.removeItem(FAILURE_KEY) } catch { /* 忽略隐私模式下存储异常。 */ }
  notifyFailureChange();
}

/** 测试用：丢掉这一页里已探测的结果。 */
export function resetDecodeProbe(): void { probed = null }

type DecodingVideo = HTMLVideoElement & { webkitDecodedFrameCount?: number };

function decodedFrames(video: DecodingVideo): number | null {
  if (typeof video.getVideoPlaybackQuality === 'function') return video.getVideoPlaybackQuality().totalVideoFrames;
  return typeof video.webkitDecodedFrameCount === 'number' ? video.webkitDecodedFrameCount : null;
}

/** 盯住一次直放：报解码或格式错误，或者时间在走却一帧都没解出来，就回调一次 `failed`。
 *
 *  第二种是静默黑屏（ADR-0016 背景里见过）：不报 error，只能看帧数。起播 4 秒后检查，
 *  播放时间前进超过 1 秒而解码帧数为 0、或者画面宽度仍是 0，算解不出来。 */
export function watchDecoding(video: DecodingVideo, failed: () => void, signal: AbortSignal): void {
  let done = false, timer: ReturnType<typeof setTimeout> | undefined, startedAt = 0;
  const fail = () => {
    if (done || signal.aborted) return;
    done = true; clearTimeout(timer);
    failed();
  };
  video.addEventListener('error', () => {
    // 3 是 MEDIA_ERR_DECODE、4 是 MEDIA_ERR_SRC_NOT_SUPPORTED；网络错误（2）与中止（1）不算解不了。
    if (video.error?.code === 3 || video.error?.code === 4) fail();
  }, { signal });
  video.addEventListener('playing', () => {
    if (done || timer) return;
    startedAt = video.currentTime;
    timer = setTimeout(() => {
      timer = undefined;
      if (done || signal.aborted || video.paused || video.currentTime - startedAt < 1) return;
      const frames = decodedFrames(video);
      if (frames === 0 || !video.videoWidth) fail(); else done = true;
    }, FIRST_FRAME_MS);
  }, { signal });
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
}
