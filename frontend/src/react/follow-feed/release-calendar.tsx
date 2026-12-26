import { useEffect, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet } from '../../api';
import { indexUrl, PAGE_SIZE, type IndexPage, type IndexPerson } from '../index/index-data';
import { QueryErrorNote } from '../components/query-error-note';
import { Input as AriaInput } from 'react-aria-components';
import { Button } from '@/components/base/buttons/button';
import { t } from '../../i18n';
import { CloudDownloadDialog, type DownloadPrefill } from '../activity/cloud-download-dialog';
import { fetchActressCatalog, useXunleiTasks, type ActressCatalogItem } from '../xunlei/xunlei-api';
import { sameWorkCode } from '../activity/work-code';

const read = 'peach.release.read';

async function performers({ signal }: { signal: AbortSignal }) {
  const names = new Set<string>();
  let offset = 0;
  for (;;) {
    const page = await apiGet<IndexPage<IndexPerson>>(indexUrl('performers', '', 'all', PAGE_SIZE.people, offset), signal);
    for (const person of page.items) names.add(person.k);
    if (!page.has_more) return [...names];
    offset += page.items.length;
  }
}

export function ReleaseCalendar() {
  const [open, setOpen] = useState(false);
  const roster = useQuery({
    queryKey: ['index', 'performers', 'release-calendar'], queryFn: performers,
    refetchOnMount: 'always', refetchOnWindowFocus: false,
  });
  return <details className="my-3 rounded-xl border border-separator-border p-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{t('catalog:organizer.calendar')}
      {roster.data && ' · ' + t('catalog:organizer.calendarPeople', { count: roster.data.length })}</summary>
    <p className="my-3 text-xs text-text-secondary">{t('catalog:organizer.calendarHelp')}</p>
    {roster.error && <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={roster} />}
    {open && roster.data && <Schedule roster={roster.data} refresh={() => void roster.refetch()} />}
  </details>;
}

function Schedule({ roster, refresh }: { roster: string[]; refresh(): void }) {
  const client = useQueryClient();
  const [person, setPerson] = useState('');
  const current = roster.includes(person) ? person : '';
  const people = current ? [current] : roster;
  const [filters, setFilters] = useState<string[]>(() => JSON.parse(localStorage.getItem('peach.release.filters') ?? '[]'));
  const [unread, setUnread] = useState(false);
  const [month, setMonth] = useState('');
  const [download, setDownload] = useState<DownloadPrefill | null>(null);
  const [notice, setNotice] = useState('');
  const [seen, setSeen] = useState<Record<string, string>>(() => JSON.parse(localStorage.getItem(read) ?? '{}'));
  const tags = filters.filter(key => ['s', 'd', 'l', 'c'].includes(key)).join(',');
  const [pages, setPages] = useState<Record<string, number>>({});
  const tasks = useXunleiTasks();
  const requests = people.flatMap(name =>
    Array.from({ length: pages[name] || 1 }, (_, index) => ({ name, page: index + 1 })));
  const results = useQueries({ queries: requests.map(({ name, page }) => ({
    queryKey: ['release-calendar', tags, name, page],
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchActressCatalog(name, true, 'javdb', tags, page, signal),
    enabled: false,
  })) });
  // 完整名册可能很大，逐页读取并即时展示，收起日历后不再启动下一项。
  const pending = results.find(row => row.isFetching) ?? results.find(row => row.isPending);
  useEffect(() => {
    if (pending?.fetchStatus === 'idle') void pending.refetch();
  }, [pending]);
  const more = results.flatMap(({ data }) => data && data.page === (pages[data.performer] || 1)
    && (data.pages == null || data.page < data.pages) ? [data] : []);
  const works = new Map<string, { names: Set<string>; item: ActressCatalogItem }>();
  for (const { data } of results) {
    for (const item of data?.items ?? []) {
      if (data && item.code && item.release_date && (!month || item.release_date.startsWith(month)) &&
          (!filters.includes('upcoming') || item.release_state === 'upcoming')) {
        const prior = works.get(item.code);
        if (!prior) works.set(item.code, { names: new Set([data.performer]), item });
        else {
          prior.names.add(data.performer);
          if (item.asset_id != null && prior.item.asset_id == null) prior.item = item;
        }
      }
    }
  }
  const entries = [...works.values()].map(({ names, item }) => ({ name: [...names].join(' · '), item }))
    .sort((a, b) => b.item.release_date.localeCompare(a.item.release_date));
  const stamps = Object.fromEntries(entries.map(({ item }) => [item.code, [item.release_state, item.has_magnet, item.editions.join(',')].join('/')]));
  return <>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <select aria-label={t('catalog:shared.performers')} value={current} onChange={e => setPerson(e.target.value)}
        className="max-w-full rounded-lg border border-separator-border bg-background-primary-default px-2 py-1 text-sm text-text-primary">
        <option value="">{t('catalog:organizer.allPerformers')}</option>
        {roster.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      <AriaInput type="month" aria-label={t('catalog:organizer.calendar')} className="rounded-lg border border-separator-border bg-transparent p-1" value={month} onChange={e => setMonth(e.target.value)} />
      {Object.entries({ s: t('catalog:organizer.solo'), d: t('catalog:organizer.magnets'), l: 'LTX', c: t('catalog:organizer.subs'), upcoming: t('catalog:actressCatalog.upcoming') }).map(([key, label]) =>
        <Button key={key} size="small" variant={filters.includes(key) ? 'primary' : 'secondary'} onClick={() => {
          setPages({});
          const next = filters.includes(key) ? filters.filter(k => k !== key) : [...filters, key];
          setFilters(next);
          localStorage.setItem('peach.release.filters', JSON.stringify(next));
        }}>{label}</Button>)}
      <Button size="small" variant={unread ? 'primary' : 'secondary'} onClick={() => setUnread(!unread)}>
        {t('catalog:organizer.notify')} · {entries.filter(({ item }) => seen[item.code] !== stamps[item.code]).length}
      </Button>
      <Button size="small" onClick={() => {
        refresh();
        void client.resetQueries({ queryKey: current ? ['release-calendar', tags, current] : ['release-calendar', tags] });
      }}>{t('catalog:organizer.refresh')}</Button>
      <Button size="small" variant="ghost" onClick={() => {
        const next = { ...seen, ...stamps };
        localStorage.setItem(read, JSON.stringify(next));
        setSeen(next);
      }}>{t('catalog:organizer.clear')}</Button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {pending && <p role="status" className="text-xs text-text-secondary">
      {t('catalog:organizer.refresh')} · {results.filter(row => !row.isPending).length}/{results.length} · {requests[results.indexOf(pending)]?.name}
    </p>}
    {results.map(({ data, error }, index) => {
      const reason = error?.message || data?.online_error;
      return reason ? <p key={index} className="text-xs text-text-secondary">{requests[index]?.name} · {reason}</p> : null;
    })}
    {more.length > 0 && <details className="my-2 text-xs text-text-secondary" open={!!current}>
      <summary className="cursor-pointer">{t('catalog:actressCatalog.more')} · {more.length}</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        {more.map(data => <Button key={data.performer} size="small" variant="ghost"
          onClick={() => setPages({ ...pages, [data.performer]: data.page + 1 })}>
          {data.performer} · {t('catalog:actressCatalog.more')}</Button>)}
      </div>
    </details>}
    {!entries.length && results.every(row => row.isSuccess && !row.data.online_error) && <p>{t('catalog:organizer.empty')}</p>}
    <div className="mt-3 inline-grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {entries.filter(({ item }) => !unread || seen[item.code] !== stamps[item.code]).map(({ item, name }) => {
        const matches = tasks.data?.tasks.filter(row => sameWorkCode(row.code, item.code)) ?? [];
        const task = matches.find(row => row.status === 'running') ?? matches[0];
        const assetId = item.asset_id ?? matches.find(row => row.peach_status === 'ingested')?.peach_asset?.id;
        return <article key={item.code} className="flex flex-col gap-2 rounded-xl border border-separator-border p-3">
          <div className="flex justify-between text-xs"><time>{item.release_date}</time>{seen[item.code] !== stamps[item.code] && <span className="text-accent-500">{t('catalog:organizer.updated')}</span>}</div>
          {item.cover_url && <img className="aspect-video w-full rounded-lg object-cover" loading="lazy" src={item.cover_url} alt="" />}
          <strong>{item.code} · {name}</strong>
          <div className="flex flex-wrap gap-2 text-xs text-text-secondary">
            {item.has_magnet && <span className="text-status-lime-text">{t(seen[item.code]?.split('/')[1] === 'false'
              ? 'catalog:organizer.newMagnet' : 'catalog:organizer.magnets')}</span>}
            {item.editions.map(edition => <span key={edition}>{edition.toUpperCase()}</span>)}
            {item.release_state === 'released' && <span>{t('catalog:organizer.release')}</span>}
          </div>
          <span className="text-xs text-text-secondary">{item.title}</span>
          {task && <a href={'/xunlei?code=' + encodeURIComponent(item.code)}>{t('catalog:organizer.tasks')} · {task.progress}%</a>}
          {assetId ? <a href={'/assets/' + assetId}>{t('catalog:actressCatalog.play')}</a> :
            item.release_state === 'upcoming' ? <span>{t('catalog:actressCatalog.upcoming')}</span> :
              <Button size="small" onClick={() => setDownload({ ...item, performers: name, cover: item.cover_url })}>{t('catalog:actressCatalog.findResources')}</Button>}
        </article>;
      })}
    </div>
    {download && <CloudDownloadDialog prefill={download} provider="xunlei" receipt={setNotice} close={() => setDownload(null)} />}
  </>;
}
