import { useSyncExternalStore, type SetStateAction } from 'react';
import { navigationBackground, peachHistory, shellNavigate } from '../history';

export const filterSearch = () => navigationBackground()?.search ?? window.location.search;

/** 读背景页而非弹窗的查询串。每次修改以最新地址为基础，合并同一点击中的多个字段。 */
export function useUrlFilter<T extends string | number | boolean>(key: string, fallback: T,
  allowed?: readonly string[], push = false): [T, (value: SetStateAction<T>) => void] {
  const raw = new URLSearchParams(useSyncExternalStore(peachHistory.listen, filterSearch)).get(key);
  const value = (raw === null || (allowed && !allowed.includes(raw)) ? fallback :
    typeof fallback === 'boolean' ? raw === '1' :
    typeof fallback === 'number' ? (Number.isSafeInteger(+raw) && +raw > 0 ? +raw : fallback) : raw) as T;
  return [value, change => {
    const next = typeof change === 'function' ? change(value) : change;
    patchFilters({ [key]: next === fallback ? '' : typeof next === 'boolean' ? '1' : String(next) }, push);
  }];
}

export function patchFilters(values: Record<string, string>, push = false) {
  if (navigationBackground()) return;
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (!('page' in values)) url.searchParams.delete('page');
  if (url.href !== window.location.href) shellNavigate(url, { replace: !push });
}
