/* 播放快捷键与沉浸模式手势共用的两步：切换播放、快进快退。
 *
 * 直接操作原生元素而不是 Video.js 实例：舞台、小窗与沉浸模式的 Video.js 读的都是这个元素，沉浸
 * 模式在播放器脚本拉不到时还是裸 video，一条实现全盖住。读者是壳的键盘（`Application` 的
 * `activeVideo()` 取到的那一个）与沉浸岛的单击、双击。 */

export function toggleVideoPlayback(video: HTMLVideoElement | null | undefined): void {
  if (!video) return;
  if (video.paused) video.play()?.catch(() => {}); else video.pause();
}

/** 快捷键复用按钮自己的点击路径：全屏、画中画、静音各有兜底逻辑挂在按钮上，在键盘分支里
 *  再实现一遍就会和按钮走岔。小窗里的播放器不在媒体框里，按 Video.js 自己的壳找控件条。 */
export function clickPlayerControl(video: Element | null, selector: string): void {
  video?.closest('.video-js')?.querySelector<HTMLElement>(`.vjs-control-bar ${selector}`)?.click();
}

/** 快进快退若干秒，夹在 0 与总长之间。 */
export function seekVideoBy(video: HTMLVideoElement, seconds: number): void {
  const total = video.duration;
  const target = (video.currentTime || 0) + seconds;
  // duration 在元数据到位前是 NaN，此时只夹下界，不要拿 NaN 去比上界。
  video.currentTime = Number.isFinite(total) ? Math.max(0, Math.min(total, target)) : Math.max(0, target);
}
