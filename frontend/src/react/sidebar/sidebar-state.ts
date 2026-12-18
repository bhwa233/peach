/* 侧栏的壳侧命令入口与渲染状态：入口只留这份轻量 store，React 面在路由树打开时按需装载。 */
import { flushSync } from 'react-dom';

import type { SidebarApi, SidebarHost, SidebarProps } from './sidebar-api';

let host: SidebarHost | null = null;
/* store 里的一份：壳推来的 props 与导航按下态的代次（壳说「重读一遍」时加一，玻璃按新的按下项落位）。
   每次写入换一个新对象，订阅者按引用判断变没变。 */
let shown: { props: SidebarProps; epoch: number } = { props: { content: null, filters: {}, latest: null }, epoch: 0 };
const listeners = new Set<() => void>();

export function subscribeSidebar(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener) };
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/* 这一面抛错、被错误边界卸掉之后没人订阅，推进来的只写进 store，不画、不抛。 */
const api: SidebarApi = {
  render(next) { shown = { ...shown, props: next }; flushSync(notify) },
  navChanged() { shown = { ...shown, epoch: shown.epoch + 1 }; flushSync(notify) },
};

/** 接上壳给的宿主，拿回侧栏的命令式入口。只调一次；壳的 `loadSidebar` 接着在路由树里打开这一面，首帧只画
 *  导航，画上之后调 `attached`、交出句柄，壳随即把手上那份 props 推进来。 */
export function configureSidebar(next: SidebarHost): SidebarApi {
  host = next;
  shown = { ...shown, props: { content: null, filters: {}, latest: null } };
  return api;
}

export const sidebarHost = (): SidebarHost | null => host;
export const sidebarSnapshot = (): { props: SidebarProps; epoch: number } => shown;
