/* 卡片悬停预览：只有本地文件拉真视频。115 / PikPak 等远端源只扫本地接触印相，避免页面移除后
 * 继续下载或填满缓存。
 *
 * 卡片有两种：壳拼的 `.card`，和 React 网格里的 `[data-media-card]`／`[data-mix-card]`。
 * 悬停态写在卡上的 `data-previewing`／`data-longhover`：卡的类名归 React 管，壳不往上加。
 *
 * 要不要起预览，判据在壳里（预览开关、多选、遮挡、悬停延时设置），由 `configureHoverPreview` 以取值函数
 * 交进来：延时在计时器里还要再读一次，设置中途改了，下一拍读到的就是新值，所以不能抄一份
 * 快照。没配置时按「不拦、不延时」处理。 */

/** 起预览前要问壳的几件事。都是取值函数，每次用时现读。 */
export interface HoverPreviewConfig {
  /** 设置「卡片悬停时播放视频预览」（#170）：关掉后悬停只显示静态图，不发 `/stream`，也不扫接触印相。 */
  enabled?(): boolean;
  /** 多选模式开着：这时不起预览。 */
  selecting(): boolean;
  /** 遮挡开着：这时不起预览，已经排上的那一段到点也不放。 */
  censored(): boolean;
  /** 停够多少秒进入「长悬停」（倒计时走完、三颗快退快进出现）；0 是关掉。 */
  delaySeconds(): number;
}

/** 卡片上那几个要用到的字段。 */
export interface HoverItem { id: number; location?: string; cost?: string; has_thumb?: boolean }

type HoverCard = HTMLElement & { _stopHover?: () => void; _hoverEvents?: AbortController };
type HoverVideo = HTMLVideoElement & { _hop?: ReturnType<typeof setInterval> };

const HOVER_CARDS = '.card,[data-media-card],[data-mix-card]';

let config: HoverPreviewConfig = { selecting: () => false, censored: () => false, delaySeconds: () => 0 };
const disabled = () => config.enabled?.() === false;

export function configureHoverPreview(next: HoverPreviewConfig): void {
  config = next;
}

const scrolling = () => !!(window as Window & { __scrolling?: unknown }).__scrolling;

/** 仅停掉悬停预览视频的网络流而不摘除 DOM：供 `pointerdown` 提前释放带宽，避免移除按下目标导致浏览器吞掉后续 `click`。 */
export function stopHoverPreviewStreams(root: ParentNode | null = document): void {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll<HoverVideo>('video.hv').forEach(v => {
    if (v._hop) { clearInterval(v._hop); delete v._hop }
    v.pause();
    if (v.hasAttribute('src')) { v.removeAttribute('src'); v.load(); }
  });
}

/** 收掉 `root` 下所有悬停预览，`except` 那张卡留着。 */
export function releaseHoverPreviews(root: ParentNode | null = document, except: Element | null = null): void {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll<HoverCard>(HOVER_CARDS).forEach(card => {
    if (card !== except && card._stopHover) card._stopHover();
  });
  root.querySelectorAll<HoverVideo>('video.hv').forEach(v => {
    if (v.closest(HOVER_CARDS) === except) return;
    if (v._hop) clearInterval(v._hop); v.pause(); v.removeAttribute('src'); v.load(); v.remove();
  });
  // 远端源那一层和视频同样要兜一遍：卡片被重画过的话，旧元素上的 `_stopHover`
  // 已经跟着旧 DOM 走了，只靠上面那轮回调收不到它留在画面上的扫视图。
  root.querySelectorAll('img.ui-hvframes').forEach(im => {
    if (im.closest(HOVER_CARDS) === except) return;
    im.removeAttribute('src'); im.remove();
  });
}

/** 一张卡要拆下来之前：它自己正在放的那一段和它里面所有预览一起收掉。 */
export function releaseHover(card: HTMLElement): void {
  (card as HoverCard)._stopHover?.();
  releaseHoverPreviews(card);
}

export function setHoverState(el: HTMLElement, name: 'previewing' | 'longhover', on: boolean): void {
  if (on) el.dataset[name] = ''; else delete el.dataset[name];
}

/** 给一张卡挂上悬停预览。画面格是卡里的 `[data-media-pic]`，没有就不挂。 */
export function wireHover(el: HTMLElement, it: HoverItem): void {
  // 本地视频和抽帧悬停预览已移除，卡片保持静态封面。
  void el;
  void it;
}