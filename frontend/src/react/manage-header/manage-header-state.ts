/* 管理区页头的壳侧命令入口与渲染状态：入口只留这份轻量 store，React 面在路由树打开时按需装载。 */
import { flushSync } from 'react-dom';

import type { ManageHeaderApi, ManageHeaderHost } from './manage-header-api';
import type { ManageHeaderProps } from '../../manage-header';

let host: ManageHeaderHost | null = null;
let props: ManageHeaderProps | null = null;
const listeners = new Set<() => void>();

export function subscribeManageHeader(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener) };
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/* 这一面抛错、被错误边界卸掉之后没人订阅，推进来的只写进 store，不画、不抛。 */
const api: ManageHeaderApi = {
  render(next) { props = next; flushSync(notify) },
};

/** 接上壳给的宿主，拿回页头的命令式入口。只调一次；壳的 `loadManageHeader` 接着在路由树里打开这一面，
 *  画上之后才交出句柄，壳随即把手上那份 props 推进来。 */
export function configureManageHeader(next: ManageHeaderHost): ManageHeaderApi {
  host = next;
  props = null;
  return api;
}

export const manageHeaderHost = (): ManageHeaderHost | null => host;
export const manageHeaderSnapshot = (): ManageHeaderProps | null => props;
