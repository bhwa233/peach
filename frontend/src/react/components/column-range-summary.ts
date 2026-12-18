/* 区间筛选的摘要文字：列表筛选芯片与工具栏字段共用，不把日期/滑块控件带进来。 */
import { type RangeBounds, type RangeKind } from '../../column-filters';
import { t } from '../../i18n';

const GiB = 1024 ** 3;
type SizeUnit = 'MiB' | 'GiB';

function dateText(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function inputText(kind: RangeKind, value: RangeBounds['min'], through: boolean, unit: SizeUnit): string {
  if (value === undefined) return '';
  if (kind === 'timestamp') return dateText(new Date((Number(value) - Number(through)) * 1000));
  if (kind === 'size') return String(Number(value) / (unit === 'GiB' ? GiB : 1024 ** 2));
  if (kind === 'duration') return String(Number(value) / 60);
  if (kind === 'taste') return String(Math.round(Number(value) * 10000) / 100);
  return String(value);
}

function sizeUnitForRange(range?: RangeBounds): SizeUnit {
  return Object.values(range ?? {}).some(bound => Number(bound) >= GiB) ? 'GiB' : 'MiB';
}

export function columnRangeSummary(kind: RangeKind, range: RangeBounds): string {
  const unit = sizeUnitForRange(range);
  const start = inputText(kind, range.min, false, unit);
  const end = inputText(kind, range.max, true, unit);
  const text = start && end ? (start === end ? start : `${start}–${end}`) : start ? `≥ ${start}` : `≤ ${end}`;
  if (kind === 'date' || kind === 'timestamp') return text.replaceAll('-', '/');
  const suffix = kind === 'size' ? unit : kind === 'duration' ? t('catalog:rangeFilter.minutesUnit') : '';
  return suffix ? `${text} ${suffix}` : text;
}
