/* 低频页面的代码按页拆成独立 chunk（ADR-0118）：路由表的首屏取数阶段与接口请求并行装载，取齐后同步画页。
 *
 * 不用 `React.lazy`：页面要在 `openManagedRoute` 取齐后的同一个任务里 `flushSync` 画完，lazy 组件第一次渲染
 * 总要抛一次 thenable，等于多画一帧空白。这里的 `get()` 只在 `preload()` 落地之后调用。
 *
 * 打开页面时装载失败，可能是服务端已经换了一版产物、旧入口指着的 chunk 不在了：服务还活着就整页重载一次拿新入口，
 * 同一会话里短时间内只重载一次；服务端连不上时照常抛错，交给页面的错误边界。空闲预热失败不重载，留到打开时再试。 */
import { t } from '../../i18n';

export interface RouteChunk<M> {
  /** 打开页面时装载这一页的模块。失败的那一次不记住，下次打开重试。 */
  preload(): Promise<M>;
  /** 已装载的模块；还没装上就返回 null。给可选面按需挂载用。 */
  loaded(): M | null;
  /** 已装载的模块；还没装上就抛错。 */
  get(): M;
}

export interface RouteChunkOptions {
  /** 空闲预热优先级：`high` 排在最前（详情舞台、播放器），`normal` 随后且在详情打开期间暂停，`none` 仅按需加载。 */
  priority?: 'high' | 'normal' | 'none';
}

const allLoaders: (() => Promise<unknown>)[] = [];
const highWarmers: (() => Promise<unknown>)[] = [];
const normalWarmers: (() => Promise<unknown>)[] = [];
let warmupPausedUntil = 0;
const RELOAD_KEY = 'peach.chunkReloadAt';
const RELOAD_WINDOW_MS = 30_000;

async function recoverStaleBuild(): Promise<void> {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < RELOAD_WINDOW_MS) return;
    const health = await fetch('/healthz', { cache: 'no-store', credentials: 'same-origin' });
    if (!health.ok) return;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    location.reload();
  } catch {
    // 服务端连不上或存储不可用：不重载，错误交给调用方。
  }
}

export function routeChunk<M>(load: () => Promise<M>, options: RouteChunkOptions = {}): RouteChunk<M> {
  let loaded: { module: M } | null = null;
  let pending: Promise<M> | null = null;
  const attempt = (): Promise<M> => pending ??= load().then(
    (module) => { loaded = { module }; return module },
    (error: unknown) => { pending = null; throw error },
  );
  allLoaders.push(attempt);
  const priority = options.priority ?? 'normal';
  if (priority === 'high') highWarmers.push(attempt);
  else if (priority === 'normal') normalWarmers.push(attempt);
  return {
    preload: () => attempt().catch(async (error: unknown) => { await recoverStaleBuild(); throw error }),
    loaded: () => loaded?.module ?? null,
    get: () => {
      if (!loaded) throw new Error(t('shell:router.chunkNotLoaded'));
      return loaded.module;
    },
  };
}

/** 登记高优先级空闲预热任务（例如播放器核心 bundle），紧随高优路由 chunk 之后预热。 */
export function registerHighWarmup(warm: () => Promise<unknown>): void {
  highWarmers.push(warm);
}

/** 立刻装载全部低频页。直接调用路由表 `page()` 而不经首屏取数的地方（组件测试）先等它。 */
export function loadRouteChunks(): Promise<void> {
  return Promise.all(allLoaders.map(warm => warm())).then(() => {});
}

/** 用户刚刚按下或点开详情时短暂暂停低优后台预热，避免关窗或切条瞬间被低频管理页 chunk 占满连接。 */
export function pauseBackgroundWarmup(ms = 2_000): void {
  warmupPausedUntil = Math.max(warmupPausedUntil, Date.now() + ms);
}

function detailOpen(): boolean {
  return typeof document !== 'undefined' && !!document.body?.hasAttribute('data-detail-open');
}

function waitUntilResumable(resume: () => void): void {
  const remaining = warmupPausedUntil - Date.now();
  if (remaining > 0) {
    setTimeout(() => waitUntilResumable(resume), remaining);
    return;
  }
  if (!detailOpen() || typeof MutationObserver !== 'function' || !document.body) {
    resume();
    return;
  }
  const observer = new MutationObserver(() => {
    if (detailOpen()) return;
    observer.disconnect();
    // 刚关闭详情留出短缓冲，方便用户立刻点开下一部作品而不被低频页抢连接。
    warmupPausedUntil = Math.max(warmupPausedUntil, Date.now() + 1_500);
    waitUntilResumable(resume);
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-detail-open'] });
}

/** 首屏稳定后在浏览器空闲时按优先级逐个装载：先预热高优交互模块（详情舞台与播放器），再预热低频页；
 *  详情浮窗打开期间与刚关闭的短窗口内暂停低频页预热，不与播放器和视频流争抢 HTTP/1.1 连接与主线程。没有
 *  `requestIdleCallback` 的环境不预热，打开时照常装载。 */
export function warmRouteChunks(options: { normalDelayMs?: number } = {}): void {
  const idle = globalThis.requestIdleCallback;
  if (typeof idle !== 'function') return;
  const high = [...highWarmers];
  const normal = [...normalWarmers];
  let delayPending = options.normalDelayMs ?? 0;
  const next = () => {
    const urgent = high.shift();
    if (urgent) {
      idle(() => { void urgent().catch(() => {}).finally(next) }, { timeout: 2_000 });
      return;
    }
    if (!normal.length) return;
    if (delayPending > 0) {
      warmupPausedUntil = Math.max(warmupPausedUntil, Date.now() + delayPending);
      delayPending = 0;
    }
    if (detailOpen() || Date.now() < warmupPausedUntil) {
      waitUntilResumable(next);
      return;
    }
    const warm = normal.shift();
    if (warm) {
      idle(() => {
        if (detailOpen() || Date.now() < warmupPausedUntil) {
          normal.unshift(warm);
          waitUntilResumable(next);
          return;
        }
        void warm().catch(() => {}).finally(next);
      }, { timeout: 10_000 });
    }
  };
  if (document.readyState === 'complete') next();
  else window.addEventListener('load', next, { once: true });
}
