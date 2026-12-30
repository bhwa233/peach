/* 资源查询按作品发行日缓存；浏览器重启后也可读取，最多保留 128 部。
 * 键带版本号：来源与属性改成英文 id 之后换了键，旧版存的中文取值不再读。 */
import type { MagnetResult } from './want-magnets';
import type { Want } from './wants';


const KEY = 'peach.want-resources.v3';
export function clearResourceCache() {
  try { localStorage.removeItem(KEY) } catch { /* storage disabled */ }
}
type Entry = { code: string; saved: number; result: MagnetResult };

const HOUR = 3600_000;
export function resourceLifetime(released?: string | null, now = Date.now()) {
  const age = released ? Math.floor((now - Date.parse(released.slice(0, 10))) / (24 * HOUR)) : NaN;
  return HOUR * (age < 0 ? 2 : age <= 7 ? 4 : age <= 30 ? 12 : age >= 180 ? 168 : 24);
}
function complete(result: MagnetResult) {
  return !result.cache_stale && (result.complete ?? !result.warnings?.length);
}
export function resourcesFresh(result: MagnetResult | undefined, saved: number, released?: string | null) {
  return !!result && result.state === 'ready' && complete(result) &&
    Date.now() - saved < (result.items.length ? resourceLifetime(released) : HOUR);
}

function entries(): Entry[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(value) ? value.filter((row) => typeof row?.code === 'string' &&
      Number.isFinite(row.saved) && row.result?.state === 'ready' && Array.isArray(row.result.items) &&
      complete(row.result) &&
      row.result.items.every((item: Record<string, unknown>) =>
        item && ['magnet', 'ed2k', 'url'].includes(String(item.protocol)) &&
        typeof item.size === 'string' && Array.isArray(item.attributes))) : [];
  } catch { return [] }
}

export function cachedResources(code: string, released: string | null | undefined) {
  const found = entries().find((row) => row.code === code);
  if (!found) return undefined;
  if (resourcesFresh(found.result, found.saved, released)) return found;
  return found.result.items.length ? { ...found, result: { ...found.result, cache_stale: true } } : undefined;
}

export function cachedMagnetStates(wants: readonly Pick<Want, 'code' | 'release_date'>[]) {
  const records = new Map(entries().map(row => [row.code, row]));
  const states = new Map<string, boolean>();
  for (const want of wants) {
    if (!want.code) continue;
    const row = records.get(`all-sources:${want.code}`);
    if (row && resourcesFresh(row.result, row.saved, want.release_date))
      states.set(want.code, row.result.items.some(item => item.protocol === 'magnet'));
  }
  return states;
}

export function rememberResources(code: string, result: MagnetResult) {
  if (result.state !== 'ready' || !complete(result)) return;
  try {
    const rows = entries().filter((row) => row.code !== code);
    const checked = Date.parse(result.checked_at || '');
    localStorage.setItem(KEY, JSON.stringify([{ code, saved: Number.isFinite(checked) ? checked : Date.now(), result }, ...rows].slice(0, 128)));
  } catch { /* 存储不可用时仍保留 TanStack Query 的内存缓存。 */ }
}
