/* 强调色清单、默认值、归一化与写入。 */
import { t } from '../i18n';
import type { SettingsStore } from '../settings-store';
import { appSettingsStore } from './settings';

export interface AccentSettings { accent: string }
type AccentStore = SettingsStore<AccentSettings>;

/** `[键, 名称]`，十二档强调色。 */
export const ACCENTS: readonly (readonly [key: string, label: string])[] = [
  ['red', t('settings:glowColor.red')],
  ['orange', t('settings:glowColor.orange')],
  ['amber', t('settings:glowColor.amber')],
  ['lime', t('settings:glowColor.lime')],
  ['emerald', t('settings:glowColor.emerald')],
  ['teal', t('settings:glowColor.teal')],
  ['sky', t('settings:glowColor.sky')],
  ['blue', t('settings:glowColor.blue')],
  ['indigo', t('settings:glowColor.indigo')],
  ['violet', t('settings:glowColor.violet')],
  ['fuchsia', t('settings:glowColor.fuchsia')],
  ['rose', t('settings:glowColor.rose')],
];

export const ACCENT_CHOICES = ACCENTS;
export const DEFAULT_ACCENT = 'blue';

export const normalizeAccent = (value: unknown): string =>
  ACCENTS.some(([key]) => key === value) ? value as string : DEFAULT_ACCENT;

export function applyAccent(store: AccentStore = appSettingsStore()): void {
  document.documentElement.dataset.accent = store.value.accent;
}

export function chooseAccent(key: string, store: AccentStore = appSettingsStore()): void {
  store.value.accent = normalizeAccent(key);
  store.save();
  applyAccent(store);
}
