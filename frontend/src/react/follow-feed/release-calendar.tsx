import { patchFilters, useUrlFilter } from '../use-url-filter';
import { RosterRules } from '../follow-feed/performer-follow';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { groups as filterGroups, filterReleases, parseFilters, toggleFilter } from './release-filters';
import { RiCheckLine } from '@remixicon/react';
import { Button as AriaButton, Input } from 'react-aria-components';
import { Button } from '@/components/base/buttons/button';
import { apiGet, apiSend } from '../../api';
import { t } from '../../i18n';
import { FilterSearch } from '../components/filter-glass';
import { ColumnFilterAvatar } from '../components/column-filter-avatar';
import { Note } from '../components/note';
import { QueryErrorNote } from '../components/query-error-note';
import { LoadMore } from '../catalog-grid/catalog-grid-page';
import type { MediaItem } from '../catalog-grid/types';
import { WorkGrid, useTaskItems } from '../entity-page/actress-catalog-workspace';
import { useXunleiTasks, type ActressCatalogItem } from '../xunlei/xunlei-api';
import { RELEASE_URL, useReleaseSummary, type ReleaseSummary, type FollowFeedProps } from './follow-feed';
import { pageNavigationReady } from '../../history/page-navigation';

import { ActorPicker, SyncDetails } from './release-manage';
import { WatchDialog, WatchList } from './release-watches';
import { ReleaseDates, includesDay, type Range } from './release-dates';
import { asDate, centerLabel, dateKey, useReleaseCenter, type Center, type ReleaseTab } from './release-center';

const FOLLOW_PAGE = 30;
const itemsKey = ['release-feed', 'items'];
const label = (key: string) => t('catalog:releases.' + key);
const field = 'rounded-lg border border-separator-border bg-transparent px-2 py-1 text-sm';
const stamp = (value: number) => new Date(value * 1000).toLocaleString();
type Person = { id: number; name: string; checked: number; error: string; paused: number; actor: string; works: number; has_image: boolean };
type Work = ActressCatalogItem & { cast_refs?: { id: number; name: string }[]; people: number[]; events: string[]; changed: number; unread: boolean; solo: boolean; resource_editions?: string[] };
type Feed = ReleaseSummary & { people: Person[]; items: Work[]; partial: boolean };
type Cards = NonNullable<FollowFeedProps['releaseCards']>;
type Send = (body: { action: string; person?: number; actor?: string; interval?: number; unread?: boolean;
  rows?: { key: string; changed: number }[] }, after?: () => void) => void;

export function ReleaseCalendar({ cards, mode, change, summary }: {
  cards: Cards; mode: ReleaseTab; change(tab: ReleaseTab): void; summary: ReturnType<typeof useReleaseSummary>;
}) {
  const center = useReleaseCenter();
  const manage = mode === 'manage';
  const watches = mode === 'subscriptions' || mode === 'upgrades';
  const [notice, setNotice] = useState('');
  const [readyOnly, setReadyOnly] = useUrlFilter<boolean>('matched', false);
  const client = useQueryClient();
  const feed = useQuery({
    queryKey: itemsKey,
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      const current = client.getQueryData<Feed>(itemsKey);
      const next = await apiGet<Feed>(RELEASE_URL + (current?.revision ? '?since=' + current.revision : ''), signal);
      if (!current || !next.partial) return next;
      const byKey = new Map(current.items.map(row => [row.key, row]));
      for (const row of next.items) byKey.set(row.key, row);
      return { ...next, items: Array.from(byKey.values()) };
    },
  });
  const { mutate, error, isPending, isIdle } = useMutation({
    mutationFn: (body: Parameters<Send>[0]) => apiSend(RELEASE_URL, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['release-feed'] }),
  });
  const send: Send = (body, after) => mutate(body, after ? { onSuccess: after } : {});
  const data = feed.data;
  const sync = data && summary.data && data.revision > summary.data.revision ? data : summary.data ?? data;
  useEffect(() => {
    void pageNavigationReady(() => location.pathname === '/follow', document.querySelector('[data-releases]'), { pending: feed.isPending });
  }, [feed.isPending, manage]);
  useEffect(() => {
    if (!manage && data && sync?.state === 'idle' && sync.interval && isIdle) mutate({ action: 'initial' });
  }, [manage, data, sync?.state, sync?.interval, isIdle, mutate]);
  useEffect(() => {
    if (sync?.state !== 'auth') return;
    const channel = new BroadcastChannel('peach-javdb-session');
    channel.onmessage = () => mutate({ action: 'resume' });
    return () => channel.close();
  }, [sync?.state, mutate]);
  useEffect(() => {
    if (data && sync && !feed.error && sync.revision > data.revision) void feed.refetch({ cancelRefetch: false });
  }, [data, sync, feed.refetch, feed.error]);
  const [search, setSearch] = useUrlFilter<string>('q', '');
  useEffect(() => { setNotice('') }, [mode]);
  if (feed.error && !data) return <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={feed} />;
  if (!data || !sync) return <div role="status">{t('catalog:actressCatalog.loadingOnline')}</div>;
  const running = sync.state === 'running';
  const resume = ['auth', 'paused', 'unavailable', 'failed', 'waiting'].includes(sync.state);
  const locked = running || sync.worker || isPending;
  const blocked = !!sync.reason;
  return <section data-releases="" data-follow-feed="" className="peach-react flex min-w-0 flex-col gap-3">
    <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
      <span>{label('window')} · {t('catalog:organizer.calendarPeople', { count: data.people.length })} · {label('unread')} {sync.unread}</span>
      {sync.finished > 0 && <span>{label('last')} {stamp(sync.finished)}</span>}
      {sync.changed > 0 && <span>{label('updates')} {sync.changed}</span>}
      <span className="flex-1" />
      {!manage && <FilterSearch label={label('search')} placeholder={label('search')} value={search} onQuery={setSearch} />}
      {manage && sync.state !== 'disabled' && <select name="releaseSchedule" className={field} aria-label={label('schedule')} value={sync.interval}
        onChange={event => mutate({ action: 'schedule', interval: Number(event.target.value) })}>
        {[1440, 720, 360, 0].map(n => <option key={n} value={n}>{label('time' + n)}</option>)}
      </select>}
      {sync.errors > 0 && <Button size="small" variant="ghost" onClick={() => change('manage')}>{label('errors')} · {sync.errors}</Button>}
      {running && <span role="status">{sync.total - sync.remaining}/{sync.total} · {sync.current?.name} · {label('phase' + (sync.current?.phase ?? 0))} {sync.current?.page}</span>}
      {sync.state !== 'disabled' && <Button size="small" disabled={isPending || (!running && (sync.worker || blocked))}
        onClick={() => mutate({ action: running ? 'pause' : resume ? 'resume' : 'start' })}>
        {running ? t('follow:shared.pause') : resume ? label('resume') : t('catalog:organizer.refresh')}</Button>}
      {(running || resume) && <Button size="small" variant="ghost" onClick={() => mutate({ action: 'cancel' })}>{t('follow:shared.cancel')}</Button>}
    </div>
    <SyncDetails sync={sync} manage={manage} center={center.data} />
    {running && <progress className="h-1 w-full" max={sync.total || 1} value={sync.total - sync.remaining} />}
    {['paused', 'cancelled'].includes(sync.state) && <span className="text-xs text-text-secondary" role="status">{label(sync.state)}</span>}
    {sync.state === 'auth' && <Note tone="warning">{label('auth')} <a className="underline" href="/sources#source-javdb"
      target="_blank" rel="noopener">{label('login')}</a></Note>}
    {!blocked && ['unavailable', 'failed', 'disabled'].includes(sync.state) && <Note tone="warning">{label(sync.state)}</Note>}
    {(error || feed.error || summary.error) && <Note tone="error">{(error || feed.error || summary.error)?.message}</Note>}

    {center.error && <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={center} />}
    {notice && <p role="status">{notice}</p>}
    {manage && <RosterRules manage />}
    {manage ? <details open={sync.errors > 0}>
      <summary className="cursor-pointer text-sm">{t('catalog:performerFollow.checks')}</summary>
      <FilterSearch label={label('search')} placeholder={label('search')} value={search} onQuery={setSearch} />
      <People data={data} search={search} locked={locked} blocked={blocked || resume} send={send} />
    </details> :
      watches ? (center.data?.subscriptions && <WatchList key={mode} center={center.data} blocked={blocked || locked}
        upgrades={mode === 'upgrades'} matched={readyOnly} setReady={setReadyOnly} search={search} receipt={setNotice} />) :
      <Releases key={mode} data={data} cards={cards} search={search} send={send} center={center.data}
        calendar={mode === 'calendar'} />}
  </section>;
}

function People({ data, search, locked, blocked, send }: {
  data: Feed; search: string; locked: boolean; blocked: boolean; send: Send;
}) {
  const [errors, setErrors] = useState('');
  const [picker, setPicker] = useState<number>();
  return <>
    <div className="flex flex-wrap gap-2">
      {['', 'match', 'access', 'source'].map(key => <Button key={key} variant={errors === key ? 'primary' : 'secondary'}
        size="small" aria-pressed={errors === key} onClick={() => setErrors(key)}>
        {key ? label(key) : t('follow:shared.all')} · {key ? data.people.filter(p => p.error === key).length : data.people.length}
      </Button>)}
    </div>
    {data.people.filter(p => (!errors || p.error === errors) && p.name.toLowerCase().includes(search.trim().toLowerCase())).map(p =>
      <div key={p.id} className="flex flex-wrap items-center gap-2 border-b border-separator-border py-2 text-sm">
        <ColumnFilterAvatar person={p} /><strong>{p.name}</strong><span>{label('works')} {p.works}</span>
        <span className="text-xs text-text-secondary">{p.checked ? stamp(p.checked) : '—'}</span>
        {p.error && <span className="text-status-yellow-text">{label(p.error)}</span>}
        <span className="flex-1" />
        <Button size="small" variant="ghost" disabled={locked || blocked || !!p.paused} onClick={() => send({ action: 'start', person: p.id })}>{t('catalog:organizer.refresh')}</Button>
        <Button size="small" variant="secondary" onClick={() => send({ action: 'toggle', person: p.id })}>{p.paused ? label('enable') : t('follow:shared.pause')}</Button>
        <Button size="small" variant="secondary" aria-expanded={picker === p.id}
          onClick={() => setPicker(picker === p.id ? undefined : p.id)}>{centerLabel('review')} · {p.actor || label('bind')}</Button>
        {picker === p.id && <ActorPicker id={p.id} name={p.name} locked={locked}
          blocked={!!data.reason} close={() => setPicker(undefined)} />}
      </div>)}
  </>;
}

function Releases({ data, cards, search, send, center, calendar }: {
  data: Feed; cards: Cards; search: string; send: Send; center?: Center; calendar: boolean;
}) {
  const today = data.today || dateKey(new Date());
  const [editing, setEditing] = useState<Work>();
  const [calendarMonth, setCalendarMonth] = useUrlFilter<string>(calendar ? 'month' : 'calendarMonth', today.slice(0, 7));
  const first = (/^\d{4}-(0[1-9]|1[0-2])$/.test(calendarMonth) ? calendarMonth : today.slice(0, 7)) + '-01';
  const end = asDate(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const [from, setFrom] = useUrlFilter<string>('from', '');
  const [until, setUntil] = useUrlFilter<string>('until', '');
  const range: Range = { from: from || first, until: until || dateKey(end) };
  const setRange = (next: Range) => { setFrom(next.from); setUntil(next.until) };
  const watched = new Map(center?.subscriptions?.map(r => [r.code, r]));
  const upgrades = new Set(center?.upgrades?.map(r => r.key));
  const [person, setPerson] = useUrlFilter<string>('performer', '', undefined, true);
  const [month, setMonth] = useUrlFilter<string>(calendar ? 'releaseMonth' : 'month', '');
  const [sort, setSort] = useUrlFilter<string>('sort', calendar ? 'asc' : 'recent', ['recent','asc','desc','soon','artist']);
  const [kind, setKind] = useUrlFilter<string>('event', 'all');
  const [flags, setFlags] = useUrlFilter<string>('filters', '');
  const filters = parseFilters(flags);
  const setFilters = (next: string[]) => setFlags(next.join(','));
  const [limit, setLimit] = useState(() => Math.max(FOLLOW_PAGE, Number(history.state?.usr?.releaseLimit) || 0));
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setLimit(Math.max(FOLLOW_PAGE, Number(history.state?.usr?.releaseLimit) || 0));
  }, [flags, person, month, kind, sort, search, calendarMonth, from, until]);
  const [tasksReady, setTasksReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setTasksReady(true), 2200);
    return () => window.clearTimeout(timer);
  }, []);
  const tasks = useXunleiTasks(tasksReady);
  const items = useTaskItems(data.items, tasks.data?.tasks);
  const people = useMemo(() => new Map(data.people.map(p => [p.id, p])), [data.people]);
  const cast = (row: Work) => row.cast_refs?.map(p => people.get(p.id) ?? { ...p, has_image: false }) ?? row.people.map(id => people.get(id)!);
  const names = (row: Work) => cast(row).map(p => p.name);
  const day = (row: Work) => sort !== 'recent' ? row.release_date
    : row.changed ? new Date(row.changed * 1000).toLocaleDateString() : row.release_date.slice(0, 7);
  const needle = search.trim().toLowerCase();
  const clear = () => {
    patchFilters({ filters: '', performer: '', event: '', q: '', sort: '', focus: '',
      ...(calendar ? { releaseMonth: '', month: '', from: '', until: '' } : { month: '' }) });
    setLimit(FOLLOW_PAGE);
  };
  const candidates = items.filter(item => {
    if (sort === 'soon' && item.release_state !== 'upcoming') return false;
    if (person && !item.people.includes(Number(person))) return false;
    if (month && !item.release_date.startsWith(month)) return false;
    if (kind !== 'all' && !item.events.includes(kind)) return false;
    if (needle && ![item.code, item.title, ...names(item)].join(' ').toLowerCase().includes(needle)) return false;
    return true;
  });
  const inRange = (item: Work) => !calendar || includesDay(range, item.release_date.slice(0, 10));
  const { filtered, counts: totals } = filterReleases(candidates, filters, item => {
    const editions = item.resource_editions ?? item.editions;
    return {
      unread: item.unread, magnets: item.unread && item.events.includes('has_magnet'),
      subtitles: item.unread && item.events.includes('cn'), newLtx: item.unread && item.events.includes('ltx'),
      matches: watched.get(item.code)?.state === 'matched',
      s: item.solo, shared: !item.solo && (item.cast_refs ?? item.people).length > 1,
      released: item.release_state === 'released', upcoming: item.release_state === 'upcoming',
      d: !!item.has_magnet, l: editions.includes('ltx'), c: editions.includes('cn'),
      noMagnet: item.has_magnet === false && !editions.length,
      owned: item.asset_id != null, unowned: item.asset_id == null, upgrade: upgrades.has(item.key),
      downloading: ['running', 'pending'].includes(item.task?.status ?? ''),
    };
  }, inRange);
  const counts = new Map<string, number>();
  for (const row of filtered) {
    const day = row.release_date.slice(0, 10);
    counts.set(day, (counts.get(day) || 0) + 1);
  }
  const visible = filtered.filter(inRange).sort((a, b) => {
    if (sort === 'recent' && a.changed !== b.changed) return b.changed - a.changed;
    if (sort === 'artist') return names(a).join().localeCompare(names(b).join());
    return sort === 'asc' || sort === 'soon' ? a.release_date.localeCompare(b.release_date) : b.release_date.localeCompare(a.release_date);
  });
  const mark = (works: Work[], unread: boolean, after?: () => void) =>
    send({ action: 'read', unread, rows: works.map(({ key, changed }) => ({ key, changed })) }, after);
  const shown = visible.slice(0, limit);
  const batches: number[][] = [];
  // 与关注页的渲染分页一致，翻页时只补新露出的馆藏卡片。
  for (let i = 0; i < shown.length; i += FOLLOW_PAGE) {
    const ids = shown.slice(i, i + FOLLOW_PAGE).flatMap(item => item.asset_id == null ? [] : [item.asset_id]);
    if (ids.length) batches.push(ids);
  }
  const pages = useQueries({ queries: batches.map(ids => ({
    queryKey: ['release-media', ids],
    staleTime: 15_000,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      apiGet<{ media: MediaItem[] }>(RELEASE_URL + '?media=' + ids.join(','), signal),
  })) });
  const library = { byId: new Map(pages.flatMap(page => page.data?.media ?? []).map(m => [m.id, m])),
    byCode: new Map<string, MediaItem>() };
  const pageError = pages.find(page => page.error);
  const groups = new Map<string, typeof items>();
  for (const item of shown) {
    const group = sort === 'artist' ? names(item).join(' · ') : day(item);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(item);
  }
  const selectedCount = filters.length + Number(!!person) + Number(!!month) + Number(kind !== 'all') + Number(!!needle);
  return <>
    <div data-release-filters="">
      <div data-release-groups="">
        {Object.entries(filterGroups).map(([group, keys]) => <div key={group} role="group" data-release-group=""
          aria-label={centerLabel('filters.' + group)}>
          <span className="text-xs font-medium text-text-secondary">{centerLabel('filters.' + group)}</span>
          <div className="flex flex-wrap gap-1.5">
            {keys.map(key => {
              const active = filters.includes(key);
              return <AriaButton key={key} type="button" data-release-filter={key} aria-pressed={active}
                isDisabled={!active && totals[key] === 0}
                className={'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-default disabled:opacity-45 ' +
                  (active ? 'border-accent-500 bg-accent-500/10 text-accent-500' :
                    'border-separator-border bg-background-secondary-default text-text-primary enabled:hover:bg-background-tertiary-default')}
                onClick={() => { setLimit(FOLLOW_PAGE); setFilters(toggleFilter(filters, key)) }}>
                {active && <RiCheckLine aria-hidden className="size-3.5" />}
                {centerLabel('filters.' + key)}
                <span className="text-xs tabular-nums opacity-75">{totals[key]}</span>
              </AriaButton>;
            })}
          </div>
        </div>)}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <select name="releasePerformer" className={field} value={person} aria-label={t('catalog:organizer.allPerformers')} onChange={e => setPerson(e.target.value)}>
        <option value="">{t('catalog:organizer.allPerformers')}</option>
        {data.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {!calendar && <Input name="releaseMonth" className={field} type="month" min={data.cutoff?.slice(0, 7)}
        aria-label={label('month')} value={month} onChange={e => setMonth(e.target.value)} />}
      <select name="releaseEvent" className={field} value={kind} aria-label={label('all')} onChange={e => setKind(e.target.value)}>
        {['all', 'new', 'preview', 'released', 'has_magnet', 'cn', 'ltx'].map(key => <option key={key} value={key}>{label(key)}</option>)}
      </select>
      <select name="releaseOrder" className={field} value={sort} aria-label={label('sort')} onChange={e => setSort(e.target.value)}>
        {['recent', 'desc', 'asc', 'soon', 'artist'].map(key => <option key={key} value={key}>{label(key)}</option>)}
      </select>
      <span className="flex-1" />
      <span role="status" data-release-results="" className="text-xs tabular-nums text-text-secondary">
        {selectedCount > 0 && centerLabel('filters.selected', { count: selectedCount }) + ' · '}
        {centerLabel('releaseCount', { count: visible.length })}
      </span>
      <Button variant="ghost" size="small" onClick={clear}>{centerLabel('filters.reset')}</Button>
      <Button variant="ghost" size="small" disabled={!visible.some(item => item.unread)} onClick={() => mark(visible.filter(item => item.unread), false)}>{label('clear')}</Button>
      <Button variant="secondary" size="small" disabled={!data.unread} onClick={() => mark(items.filter(item => item.unread), false)}>{label('clearAll')}</Button>
    </div>
    {calendar && <ReleaseDates today={today} cutoff={data.cutoff || today} counts={counts} range={range} month={first.slice(0, 7)}
      choose={(m, r) => { setCalendarMonth(m); setRange(r); setLimit(FOLLOW_PAGE) }} />}
    {editing && <WatchDialog code={editing.code} owned={!!editing.asset_id} sub={watched.get(editing.code)} close={() => setEditing(undefined)} />}
    {pageError && <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={pageError} />}
    {notice && <p role="status">{notice}</p>}
    {tasks.error && <QueryErrorNote titleKey="catalog:actressCatalog.tasksFailed" query={tasks} />}
    {!visible.length && <Note tone="neutral">{t('catalog:organizer.empty')}</Note>}
    {pages.some(page => page.isPending) && <div role="status">{t('catalog:actressCatalog.loadingOnline')}</div>}
    {[...groups].map(([date, rows]) => {
      const byKey = new Map(rows.map(row => [row.key, row]));
      const ready = rows.filter(row => row.asset_id == null || library.byId.has(row.asset_id));
      if (!ready.length) return null;
      return <section key={date} className="flex flex-col gap-3">
        <h3 className="mt-2 text-sm font-medium text-text-secondary">{date || '—'} · {rows.length}</h3>
        <WorkGrid {...cards} library={library} visible={ready} playbackItems={shown} scope="all" selectMode={false} selected={new Set()} receipt={setNotice}
          release={item => {
            const row = byKey.get(item.key)!;
            return { names: names(row), refs: cast(row),
              label: [upgrades.has(row.key) && centerLabel('canUpgrade'), row.unread && (row.events.map(label).join(' · ') || label('unread'))].filter(Boolean).join(' · '),
              watch: () => setEditing(row), watched: watched.has(row.code),
              watchLabel: centerLabel(watched.has(row.code) ? 'edit' : 'subscribe'),
              read: after => { if (row.unread) mark([row], false, after); else after?.() },
              toggle: () => mark([row], !row.unread), toggleLabel: row.unread ? t('catalog:organizer.clear') : label('markUnread') };
          }} />
      </section>;
    })}
    {visible.length > limit && <LoadMore entity enabled={() => true} load={async () => {
      const releaseLimit = limit + FOLLOW_PAGE;
      history.replaceState({ ...history.state, usr: { ...history.state?.usr, releaseLimit } }, '');
      setLimit(releaseLimit);
    }}>{t('follow:shared.loadMore')}</LoadMore>}
  </>;
}
