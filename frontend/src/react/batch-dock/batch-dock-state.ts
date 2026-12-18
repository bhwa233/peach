/* 批量条的壳侧命令入口与渲染状态：入口只留这份轻量 store，React 面在路由树打开时按需装载。 */
import { flushSync } from 'react-dom';

import type { BatchDockApi, BatchDockHost, BatchDockProps } from './batch-dock-api';

let host: BatchDockHost | null = null;
let props: BatchDockProps = { count: 0, context: 'catalog', junkDismissed: false };
const listeners = new Set<() => void>();

export function subscribeBatchDock(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener) };
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/* 这一面抛错、被错误边界卸掉之后没人订阅，推进来的只写进 store，不画、不抛。 */
const api: BatchDockApi = {
  render(next) { props = next; flushSync(notify) },
};

/** 接上壳给的宿主，拿回批量条的命令式入口。只调一次；壳的 `loadBatchDock` 接着在路由树里打开这一面。 */
export function configureBatchDock(next: BatchDockHost): BatchDockApi {
  host = next;
  return api;
}

export const batchDockHost = (): BatchDockHost | null => host;
export const batchDockSnapshot = (): BatchDockProps => props;
