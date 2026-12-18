/* 配色卡宿主：壳先接上宿主，React 面在路由树打开时按需装载。 */
import type { GlowPickerHost } from './glow-picker-api';

let host: GlowPickerHost | null = null;

/** 接上壳给的宿主。只调一次；壳的 `loadGlowPicker` 接着在路由树里打开这一面。 */
export function configureGlowPicker(next: GlowPickerHost): void {
  host = next;
}

export const glowPickerHost = (): GlowPickerHost | null => host;
