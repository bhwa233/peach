import { Button as AriaButton } from 'react-aria-components';
import { RiArrowLeftSLine, RiArrowRightSLine, RiCalendarLine, RiClosedCaptioningLine, RiLinksLine, RiNotification3Line, RiSparklingLine } from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { asDate, centerLabel as label, dateKey, offsetDay } from './release-center';

export type Focus = 'unread' | 'magnets' | 'subtitles' | 'week' | 'matches';
export type Range = { from: string; until: string };
export const includesDay = (range: Range, day: string) => day >= range.from && day <= range.until;

export function Overview({ totals, focus, select }: {
  totals: Record<Focus, number>; focus: Focus | null; select(next: Focus): void;
}) {
  const icons = { unread: RiSparklingLine, magnets: RiLinksLine, subtitles: RiClosedCaptioningLine,
    week: RiCalendarLine, matches: RiNotification3Line };
  return <div data-release-overview="" className="inline-grid w-full grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
    {(Object.keys(icons) as Focus[]).map(key => {
      const Icon = icons[key];
      return <AriaButton type="button" key={key} data-overview={key} aria-pressed={focus === key}
        className={'flex min-w-0 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ' +
          (focus === key ? 'border-accent-500 bg-accent-500/10' : 'border-separator-border bg-background-secondary-default hover:bg-background-tertiary-default')}
        onClick={() => select(key)}>
        <Icon className={'size-4 shrink-0 ' + (totals[key] ? 'text-accent-500' : 'text-text-secondary')} aria-hidden />
        <span className="text-xs font-medium text-text-secondary">{label('stats.' + key)}</span>
        <strong className="ml-auto text-lg font-semibold tabular-nums text-text-primary">{totals[key]}</strong>
      </AriaButton>;
    })}
  </div>;
}

function shift(month: string, step: number) {
  const day = asDate(month + '-01');
  day.setUTCMonth(day.getUTCMonth() + step);
  return dateKey(day).slice(0, 7);
}

export function ReleaseDates({ today, cutoff, counts, month, range, choose }: {
  today: string; cutoff: string; counts: Map<string, number>; month: string; range: Range;
  choose(month: string, range: Range): void;
}) {
  const locale = document.documentElement.lang || navigator.language;
  const title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const weekdays = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const first = month + '-01';
  const start = offsetDay(first, -(asDate(first).getUTCDay() + 6) % 7);
  const until = offsetDay(shift(month, 1) + '-01', -1);
  const startWeek = offsetDay(today, -(asDate(today).getUTCDay() + 6) % 7);
  const tomorrow = offsetDay(today, 1);
  const shortcuts = {
    today: { from: today, until: today }, tomorrow: { from: tomorrow, until: tomorrow },
    thisWeek: { from: startWeek, until: offsetDay(startWeek, 6) },
    nextWeek: { from: offsetDay(startWeek, 7), until: offsetDay(startWeek, 13) },
    monthAhead: { from: tomorrow, until: offsetDay(shift(today.slice(0, 7), 1) + '-01', -1) },
  };
  const span = Math.ceil(((asDate(until).getTime() - asDate(start).getTime()) / 86400000 + 1) / 7) * 7;
  const go = (step: number) => {
    const target = shift(month, step);
    choose(target, { from: target + '-01', until: offsetDay(shift(target, 1) + '-01', -1) });
  };
  return <div data-release-month="" className="flex flex-col gap-3 rounded-xl border border-separator-border p-3">
    <div className="flex flex-wrap items-center gap-2">
      <IconButton size="small" icon={RiArrowLeftSLine} disabled={month <= cutoff.slice(0, 7)}
        aria-label={label('previousMonth')} onClick={() => go(-1)} />
      <strong className="min-w-24 text-center text-sm">{title.format(asDate(first))}</strong>
      <IconButton size="small" icon={RiArrowRightSLine} aria-label={label('nextMonth')} onClick={() => go(1)} />
      <div className="flex-1" />
      {Object.entries(shortcuts).map(([key, value]) => <Button key={key} size="small" disabled={value.from > value.until}
        variant={range.from === value.from && range.until === value.until ? 'primary' : 'secondary'}
        onClick={() => choose(value.from.slice(0, 7), value)}>{label(key)}</Button>)}
    </div>
    <div className="inline-grid w-full grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, i) => <span key={i} className="pb-1 text-center text-xs text-text-secondary">
        {weekdays.format(asDate(offsetDay(start, i)))}
      </span>)}
      {Array.from({ length: span }, (_, i) => {
        const day = offsetDay(start, i);
        const n = counts.get(day) || 0;
        const selected = includesDay(range, day) && (range.from !== first || range.until !== until);
        const disabled = day < cutoff || (day < first || day > until) && !selected;
        return <AriaButton type="button" key={day} isDisabled={disabled} data-release-day={day}
          className={'flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-xs tabular-nums sm:flex-row sm:gap-3 ' +
            (disabled ? 'border-transparent opacity-30' : selected ? 'cursor-pointer border-accent-500 bg-accent-500/10' :
              'cursor-pointer border-transparent bg-background-secondary-default hover:bg-background-tertiary-default')}
          aria-label={label('dayCount', { date: day, count: n })} aria-pressed={selected}
          onClick={() => choose(day.slice(0, 7), range.from === day && range.until === day
            ? { from: first, until } : { from: day, until: day })}>
          <span className={day === today ? 'font-bold text-accent-500 underline underline-offset-4' : 'text-text-primary'}>{Number(day.slice(-2))}</span>
          {!!n && !disabled && <strong className="rounded-full bg-accent-500/10 px-1.5 text-accent-500">{n}</strong>}
        </AriaButton>;
      })}
    </div>
    <div className="text-xs text-text-secondary" role="status">
      {range.from === range.until ? range.from : range.from + ' – ' + range.until}
      {' · '}{label('releaseCount', { count: [...counts].reduce((sum, [d, n]) => sum + (includesDay(range, d) ? n : 0), 0) })}
    </div>
  </div>;
}
