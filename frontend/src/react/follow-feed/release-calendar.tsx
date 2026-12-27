import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Input } from 'react-aria-components';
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
import { FOLLOW_PAGE, RELEASE_URL, useReleaseSummary, type ReleaseSummary, type FollowFeedProps } from './follow-feed';
import { pageNavigationReady } from '../../history/page-navigation';

const itemsKey = ['release-feed', 'items'];
const label = (key: string) => t('catalog:releases.' + key);
const field = 'rounded-lg border border-separator-border bg-transparent px-2 py-1 text-sm';
const stamp = (value: number) => new Date(value * 1000).toLocaleString();
type Person = { id: number; name: string; checked: number; error: string; paused: number; actor: string; works: number; has_image: boolean };
type Work = ActressCatalogItem & { people: number[]; events: string[]; changed: number; unread: boolean; solo: boolean };
type Feed = ReleaseSummary & { people: Person[]; items: Work[]; partial: boolean };
type Cards = NonNullable<FollowFeedProps['releaseCards']>;
type Send = (body: { action: string; person?: number; actor?: string; interval?: number; unread?: boolean;
  rows?: { key: string; changed: number }[] }, after?: () => void) => void;

export function ReleaseCalendar({ cards, manage, onManage, summary }: {
  cards: Cards; manage: boolean; onManage(): void; summary: ReturnType<typeof useReleaseSummary>;
}) {
  const client = useQueryClient();
  const feed = useQuery({
    queryKey: itemsKey,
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
    if (data && sync?.state === 'idle' && sync.interval && isIdle) mutate({ action: 'initial' });
  }, [data, sync?.state, sync?.interval, isIdle, mutate]);
  useEffect(() => {
    if (sync?.state !== 'auth') return;
    const channel = new BroadcastChannel('peach-javdb-session');
    channel.onmessage = () => mutate({ action: 'resume' });
    return () => channel.close();
  }, [sync?.state, mutate]);
  useEffect(() => {
    if (data && sync && !feed.error && sync.revision > data.revision) void feed.refetch({ cancelRefetch: false });
  }, [data, sync, feed.refetch, feed.error]);
  const [search, setSearch] = useState('');
  useEffect(() => setSearch(''), [manage]);
  if (feed.error && !data) return <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={feed} />;
  if (!data || !sync) return <div role="status">{t('catalog:actressCatalog.loadingOnline')}</div>;
  const running = sync.state === 'running';
  const resume = ['auth', 'paused', 'unavailable', 'failed'].includes(sync.state);
  return <section data-releases="" data-follow-feed="" className="peach-react flex min-w-0 flex-col gap-3">
    <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
      <span>{t('catalog:organizer.calendarPeople', { count: data.people.length })} · {label('unread')} {sync.unread}</span>
      {sync.finished > 0 && <span>{label('last')} {stamp(sync.finished)}</span>}
      {sync.changed > 0 && <span>{label('updates')} {sync.changed}</span>}
      <span className="flex-1" />
      <FilterSearch label={label('search')} placeholder={label('search')} value={search} onQuery={setSearch} />
      {manage && sync.state !== 'disabled' && <select name="releaseSchedule" className={field} aria-label={label('schedule')} value={sync.interval}
        onChange={event => mutate({ action: 'schedule', interval: Number(event.target.value) })}>
        {[1440, 720, 360, 0].map(n => <option key={n} value={n}>{label('time' + n)}</option>)}
      </select>}
      {sync.errors > 0 && <Button size="small" variant="ghost" onClick={onManage}>{label('errors')} · {sync.errors}</Button>}
      {running && <span role="status">{sync.total - sync.remaining}/{sync.total} · {sync.current?.name} · {label('phase' + (sync.current?.phase ?? 0))} {sync.current?.page}</span>}
      {sync.state !== 'disabled' && <Button size="small" disabled={isPending || (!running && sync.worker)}
        onClick={() => mutate({ action: running ? 'pause' : resume ? 'resume' : 'start' })}>
        {running ? t('follow:shared.pause') : resume ? label('resume') : t('catalog:organizer.refresh')}</Button>}
      {(running || resume) && <Button size="small" variant="ghost" onClick={() => mutate({ action: 'cancel' })}>{t('follow:shared.cancel')}</Button>}
    </div>
    {running && <progress className="h-1 w-full" max={sync.total || 1} value={sync.total - sync.remaining} />}
    {['paused', 'cancelled'].includes(sync.state) && <span className="text-xs text-text-secondary" role="status">{label(sync.state)}</span>}
    {sync.state === 'auth' && <Note tone="warning">{label('auth')} <a className="underline" href="/sources#source-javdb"
      target="_blank" rel="noopener">{label('login')}</a></Note>}
    {['unavailable', 'failed', 'disabled'].includes(sync.state) && <Note tone="warning">{label(sync.state)}</Note>}
    {(error || feed.error || summary.error) && <Note tone="error">{(error || feed.error || summary.error)?.message}</Note>}

    {manage ? <People data={data} search={search} busy={running || resume || sync.worker || isPending} send={send} /> :
      <Releases data={data} cards={cards} search={search} send={send} />}
  </section>;
}

function People({ data, search, busy, send }: { data: Feed; search: string; busy: boolean; send: Send }) {
  const [errors, setErrors] = useState(false);
  return <>
    <div><Button variant={errors ? "primary" : "secondary"} size="small" aria-pressed={errors} onClick={() => setErrors(!errors)}>
      {label('errors')} · {data.errors}</Button></div>
    {data.people.filter(p => (!errors || p.error) && p.name.toLowerCase().includes(search.trim().toLowerCase())).map(p =>
      <div key={p.id} className="flex flex-wrap items-center gap-2 border-b border-separator-border py-2 text-sm">
        <ColumnFilterAvatar person={p} /><strong>{p.name}</strong><span>{label('works')} {p.works}</span>
        <span className="text-xs text-text-secondary">{p.checked ? stamp(p.checked) : '—'}</span>
        {p.error && <span className="text-status-yellow-text">{label(p.error)}</span>}
        <span className="flex-1" />
        <Button size="small" variant="ghost" disabled={busy || !!p.paused} onClick={() => send({ action: 'start', person: p.id })}>{t('catalog:organizer.refresh')}</Button>
        <Button size="small" variant="ghost" disabled={busy || !!p.paused} onClick={() => send({ action: 'history', person: p.id })}>{label('history')}</Button>
        <Button size="small" variant="secondary" onClick={() => send({ action: 'toggle', person: p.id })}>{p.paused ? label('enable') : t('follow:shared.pause')}</Button>
        <details><summary className="cursor-pointer">{label('bind')} · {p.actor || '—'}</summary>
          <form className="flex gap-2" onSubmit={event => {
            event.preventDefault();
            send({ action: 'bind', person: p.id, actor: String(new FormData(event.currentTarget).get('actor')) });
          }}>
            <Input className={field} aria-label={label('bind')} name="actor" required pattern="[A-Za-z0-9]+" defaultValue={p.actor} />
            <Button size="small" type="submit" disabled={busy}>{label('save')}</Button>
          </form>
        </details>
      </div>)}
  </>;
}

function Releases({ data, cards, search, send }: { data: Feed; cards: Cards; search: string; send: Send }) {
  const [person, setPerson] = useState('');
  const [month, setMonth] = useState('');
  const [sort, setSort] = useState('recent');
  const [kind, setKind] = useState('all');
  const [filters, setFilters] = useState<string[]>([]);
  const [limit, setLimit] = useState(FOLLOW_PAGE);
  const [notice, setNotice] = useState('');
  const tasks = useXunleiTasks();
  const items = useTaskItems(data.items, tasks.data?.tasks);
  const people = useMemo(() => new Map(data.people.map(p => [p.id, p])), [data.people]);
  const names = (row: Work) => row.people.map(id => people.get(id)!.name);
  const day = (row: Work) => sort !== 'recent' ? row.release_date
    : row.changed ? new Date(row.changed * 1000).toLocaleDateString() : row.release_date.slice(0, 7);
  const needle = search.trim().toLowerCase();
  const visible = items.filter(item => {
    if (sort === 'soon' && item.release_state !== 'upcoming') return false;
    if (person && !item.people.includes(Number(person))) return false;
    if (month && !item.release_date.startsWith(month)) return false;
    if (kind !== 'all' && !item.events.includes(kind)) return false;
    if (needle && ![item.code, item.title, ...names(item)].join(' ').toLowerCase().includes(needle)) return false;
    const flags: Record<string, boolean> = {
      unread: item.unread, upcoming: item.release_state === 'upcoming', released: item.release_state === 'released',
      owned: item.asset_id != null, unowned: item.asset_id == null, s: item.solo, d: !!item.has_magnet,
      c: item.editions.includes('cn'), l: item.editions.includes('ltx'), downloading: ['running', 'pending'].includes(item.task?.status ?? ''),
    };
    return filters.every(key => flags[key]);
  }).sort((a, b) => {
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
  const choices = { unread: label('unread'), upcoming: t('catalog:actressCatalog.upcoming'), released: t('catalog:organizer.release'),
    unowned: label('unowned'), owned: t('catalog:organizer.ingested'), s: t('catalog:organizer.solo'), d: t('catalog:organizer.magnets'),
    l: 'LTX', c: t('catalog:organizer.subs'), downloading: label('downloading') };
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="small" variant={!filters.length ? 'primary' : 'secondary'} onClick={() => { setFilters([]); setPerson(''); setMonth(''); setKind('all') }}>{t('follow:shared.all')} · {visible.length}</Button>
      {Object.entries(choices).map(([key, text]) => <Button key={key} size="small" variant={filters.includes(key) ? 'primary' : 'secondary'}
        aria-pressed={filters.includes(key)} onClick={() => {
          const opposite = new Map([['owned', 'unowned'], ['unowned', 'owned'], ['released', 'upcoming'], ['upcoming', 'released']]).get(key);
          setFilters(filters.includes(key) ? filters.filter(k => k !== key) : [...filters.filter(k => k !== opposite), key]);
        }}>{text}</Button>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <select name="releasePerformer" className={field} value={person} aria-label={t('catalog:organizer.allPerformers')} onChange={e => setPerson(e.target.value)}>
        <option value="">{t('catalog:organizer.allPerformers')}</option>
        {data.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <Input name="releaseMonth" className={field} type="month" aria-label={label('month')} value={month} onChange={e => setMonth(e.target.value)} />
      <select name="releaseEvent" className={field} value={kind} aria-label={label('all')} onChange={e => setKind(e.target.value)}>
        {['all', 'new', 'preview', 'released', 'has_magnet', 'cn', 'ltx'].map(key => <option key={key} value={key}>{label(key)}</option>)}
      </select>
      <select name="releaseOrder" className={field} value={sort} aria-label={label('sort')} onChange={e => setSort(e.target.value)}>
        {['recent', 'desc', 'asc', 'soon', 'artist'].map(key => <option key={key} value={key}>{label(key)}</option>)}
      </select>
      <span className="flex-1" />
      <Button variant="ghost" size="small" disabled={!visible.some(item => item.unread)} onClick={() => mark(visible.filter(item => item.unread), false)}>{label('clear')}</Button>
      <Button variant="secondary" size="small" disabled={!data.unread} onClick={() => mark(items.filter(item => item.unread), false)}>{label('clearAll')}</Button>
    </div>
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
        <WorkGrid {...cards} library={library} visible={ready} scope="all" selectMode={false} selected={new Set()} receipt={setNotice}
          release={item => {
            const row = byKey.get(item.key)!;
            return { names: names(row), refs: row.people.map(id => people.get(id)!),
              label: row.unread ? row.events.map(label).join(' · ') || label('unread') : '',
              read: after => { if (row.unread) mark([row], false, after); else after?.() },
              toggle: () => mark([row], !row.unread), toggleLabel: row.unread ? t('catalog:organizer.clear') : label('markUnread') };
          }} />
      </section>;
    })}
    {visible.length > limit && <LoadMore entity enabled={() => true} load={async () => setLimit(n => n + FOLLOW_PAGE)}>{t('follow:shared.loadMore')}</LoadMore>}
  </>;
}
