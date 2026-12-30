import { useWorkContextMenu } from '../components/work-context-menu';
import { lazy, Suspense, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { RiArrowLeftLine, RiHeartLine, RiHeartFill, RiTimeLine, RiStarLine, RiDeleteBinLine, RiSearchLine, RiMoreLine,
  RiPlayListAddLine, RiPlayListLine, RiSkipForwardLine } from '@remixicon/react';
import { queueThumbHtml } from '@peach/card-art';
import { fmtDur, fmtSize } from '@peach/legacy/core';
import { confirmModal } from '@peach/legacy/ui';
import { apiGet } from '../../api';
import { t } from '../../i18n';
import { Button as AriaButton } from 'react-aria-components';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Button } from '@/components/base/buttons/button';
import { ResourceSearch } from '../activity/resource-search';
import { CloudDownloadDialog, type DownloadPrefill } from '../activity/cloud-download-dialog';
import { fetchActressCatalog, type ActressCatalogItem } from '../xunlei/xunlei-api';
import { RELATED_URL, asQueueItem, relatedKey, type DetailItem, type ItemDetailActions, type ItemDetailHelpers } from './item-detail';
import type { MediaItem, MediaCardActions } from '../catalog-grid/types';
import { applyTheaterMode } from '../../player';
import './playback-rail.css';

const Trailer = lazy(() => import('../entity-page/actress-catalog-workspace').then(module => ({ default: module.Trailer })));
export type RailTab = 'queue' | 'related' | 'performer' | 'versions' | 'details';

interface Props {
  item: DetailItem;
  helpers: ItemDetailHelpers;
  actions: ItemDetailActions;
  limit: number;
  readOnly: boolean;
  watchLater: MediaCardActions['watchLater'];
  tab: RailTab;
  select(tab: RailTab): void;
  add(row: MediaItem, next: boolean): void;
  search(): void;
  setWidth(value: string): void;
  children: ReactNode;
  queue: ReactNode;
  footer: ReactNode;
}

export function PlaybackRail(props: Props) {
  const menu = useWorkContextMenu({ inModal: true });
  const { item, actions, helpers, tab, select } = props;
  const root = useRef<HTMLElement>(null);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [name, setName] = useState(item.performers?.[0] || '');
  const [scope, setScope] = useState('owned');
  const [filters, setFilters] = useState<string[]>([]);
  const [trailer, showTrailer] = useState<ActressCatalogItem | null>(null);
  const [download, setDownload] = useState<DownloadPrefill | null>(null);
  const [rating, setRating] = useState(false);
  const [edition, setEdition] = useState('');
  const online = scope !== 'owned' || !!filters.length;
  const performerCatalog = !!item.is_jav || online;
  const [later, setLater] = useState<Record<number, boolean>>({});
  const video = () => root.current?.parentElement?.querySelector<HTMLVideoElement>('[data-item-media] video');
  useLayoutEffect(() => {
    setTools(root.current!.parentElement!.querySelector('[data-player-toolbar]'));
  }, []);
  useLayoutEffect(() => {
    const main = video();
    if (!trailer || !main || main.paused) return;
    main.pause();
    return () => {
      if (main.isConnected) void main.play().catch(error => actions.failure(t('catalog:actressCatalog.play'), error));
    };
  }, [trailer, actions]);
  const controls = (selector: string) => root.current?.querySelector<HTMLElement>(selector)?.click();
  const tabs: RailTab[] = ['details', 'queue'];
  if (props.limit) tabs.push('related');
  if (item.performers?.length) tabs.push('performer');
  if (item.code) tabs.push('versions');
  const active = tabs.includes(tab) ? tab : 'details';
  const list = useQuery({
    queryKey: active === 'related' ? relatedKey(item.id, props.limit) : ['rail', active, item.id, name],
    enabled: active === 'related' || active === 'versions' || (active === 'performer' && !performerCatalog),
    queryFn: async ({ signal }) => {
      const url = active === 'related' ? RELATED_URL(item.id, props.limit)
        : active === 'versions' ? '/api/editions?id=' + item.id
        : '/api/items?' + new URLSearchParams({ performer: name, sort: 'new' });
      const page = await apiGet<{items?: MediaItem[]; error?: string}>(url, signal);
      if (active === 'versions' && page.error === 'edition group not found') return [];
      if (page.error) throw new Error(page.error);
      return (page.items || []).map(asQueueItem).filter(row => row.id !== item.id && !row.disposal && (!row.medium || row.medium === 'video'));
    },
  });
  const catalog = useInfiniteQuery({
    queryKey: online ? ['xunlei-actress-catalog', name, 'javdb', filters.join(',')] : ['xunlei-actress-catalog', name, 'local'],
    enabled: active === 'performer' && performerCatalog && !!name,
    initialPageParam: 1,
    queryFn: ({ signal, pageParam }) => fetchActressCatalog(name, online, 'javdb', filters.join(','), pageParam, signal),
    getNextPageParam: page => online && (page.pages === null || page.page < page.pages) ? page.page + 1 : undefined,
    refetchOnWindowFocus: false,
  });
  const works = [...new Map(catalog.data?.pages.flatMap(page => page.items.map(work => [work.key, work] as const))).values()]
    .filter(work => work.asset_id !== item.id && (!edition || work.editions.includes(edition)
      || (edition === 'uc' && work.editions.includes('cracked'))) && (scope === 'all' || (scope === 'released' && work.release_state === 'released')
      || (scope === 'unowned' && !work.asset_id && work.release_state !== 'upcoming') || (scope === 'owned' && !!work.asset_id)));
  const choose = async (row: MediaItem) => {
    let time = 0;
    const main = video();
    if (active === 'versions' && main?.currentTime) {
      time = main.currentTime;
      if (!row.duration || time >= row.duration || Math.round(Number(item.duration)) !== Math.round(Number(row.duration))) {
        const choice = await confirmModal({ title: t('catalog:organizer.versions'), body: t('catalog:organizer.versionHint'),
          confirmLabel: t('catalog:organizer.sameTime'), choices: [
            ...(!row.duration || time < row.duration ? [{ key: 'resume', label: t('catalog:organizer.sameTime'), description: fmtDur(time), onConfirm: async () => {} }] : []),
            { key: 'start', label: t('catalog:organizer.startOver'), description: '0:00', onConfirm: async () => {} },
          ] });
        if (!choice.confirmed) return;
        if (choice.choice === 'start') time = 0;
      }
    }
    props.add(row, true);
    select('queue');
    actions.switchItem?.(row.id, true, time);
  };
  const localRow = (row: MediaItem) => <div data-rail-row="" key={row.id} {...menu.touchProps}
    onContextMenu={event => menu.onContextMenu(event, { key: row.id, follow: { asset: row.id }, operations: [] })}
    onKeyDown={event => menu.onKeyDown(event, { key: row.id, follow: { asset: row.id }, operations: [] })}>
    <AriaButton type="button" data-queue-item={row.id} isDisabled={row.id === item.id} onClick={() => void choose(row)}>
      <span data-mix-item-pic="" dangerouslySetInnerHTML={{ __html: queueThumbHtml(row, helpers.javImage()) }} />
      <span><strong>{row.id === item.id ? t('catalog:organizer.currentVersion') : row.code || row.name}</strong>
        <span>{String(active === 'versions' ? row.name || row.code : row.catalog_title || row.name || '')}</span>
        <small>{[row.duration && fmtDur(row.duration), row.height && row.height + 'p', row.size && fmtSize(row.size),
          Array.isArray(row.why) && row.why.join(' · ')].filter(Boolean).join(' · ')}</small></span>
    </AriaButton>
    {row.id !== item.id && <div data-rail-actions="">
      <IconButton size="small" icon={RiTimeLine} disabled={props.readOnly} aria-pressed={later[row.id] ?? !!row.watch_later} aria-label={t('catalog:organizer.later')} title={t('catalog:organizer.later')}
        onClick={() => void props.watchLater({ ...row, watch_later: later[row.id] ?? row.watch_later }, on => setLater(values => ({ ...values, [row.id]: on })))} />
      {active !== 'versions' && row.code && <IconButton size="small" icon={RiSearchLine} aria-label={t('catalog:organizer.find')} title={t('catalog:organizer.find')} onClick={() => setDownload({ code: row.code, title: String(row.catalog_title || row.name || '') })} />}
      <IconButton size="small" icon={RiSkipForwardLine} aria-label={t('catalog:organizer.playNext')} title={t('catalog:organizer.playNext')} onClick={() => props.add(row, true)} />
      <IconButton size="small" icon={RiPlayListAddLine} aria-label={t('catalog:organizer.append')} title={t('catalog:organizer.append')} onClick={() => props.add(row, false)} />
    </div>}
  </div>;
  const prefill = (work: ActressCatalogItem) => ({ code: work.code, title: work.title, cover: work.cover_url, performers: name });
  const resize = (width: number) => {
    const box = root.current!.parentElement!.getBoundingClientRect();
    // 给标签行保留可用宽度，拖到最宽时播放器仍占至少一半。
    const next = Math.max(350, Math.min(width, box.width / 2)) + 'px';
    props.setWidth(next);
    localStorage.setItem('peach.rail.width', next);
  };
  const backLabel = location.pathname === '/follow' ? t('shell:routeTitle.following')
    : location.pathname === '/discover' ? t('navigation:sidebar.jav') : '';
  const remote = active === 'performer' && performerCatalog;
  const pending = remote ? catalog.isPending : list.isPending;
  const error = remote ? catalog.error?.message || catalog.data?.pages.at(-1)?.online_error : list.error?.message;
  return <aside ref={root} data-playback-rail="">{menu.menu}
    <div data-rail-resize="" role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t('catalog:organizer.resize')}
      onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(root.current!.getBoundingClientRect().right - e.clientX) }}
      onDoubleClick={() => resize(400)}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        resize(root.current!.offsetWidth + (e.key === 'ArrowLeft' ? 10 : -10));
      }} />
    <nav data-rail-tabs="">{tabs.map(value => <AriaButton type="button" key={value} data-rail-tab={value} aria-pressed={active === value}
      onClick={() => select(value)}>{t('catalog:organizer.' + value)}</AriaButton>)}</nav>
    <div data-rail-panel="queue" hidden={active !== 'queue'}>{props.queue}</div>
    <div data-rail-panel="details" hidden={active !== 'details'}>{props.children}</div>
    {active !== 'queue' && active !== 'details' && <div data-rail-panel="browse" key={active}>
      {active === 'performer' && <div data-rail-filters="">
        {item.performers?.map(person => <AriaButton type="button" key={person} aria-pressed={person === name} onClick={() => setName(person)}>{person}</AriaButton>)}
        {item.is_jav && <div>{Object.entries({ owned: t('catalog:organizer.library'), released: t('catalog:actressCatalog.released'),
          unowned: t('catalog:actressCatalog.scopeUnownedIdle'), all: t('catalog:actressCatalog.scopeAllIdle') }).map(([key,label]) =>
          <AriaButton type="button" key={key} aria-pressed={scope === key} onClick={() => { setScope(key); setEdition('') }}>{label}</AriaButton>)}</div>}
        {item.is_jav && scope === 'owned' && <div>{['4k', 'uc'].map(key => <AriaButton type="button" key={key}
          aria-pressed={edition === key} onClick={() => setEdition(edition === key ? '' : key)}>{key.toUpperCase()}</AriaButton>)}</div>}
        {item.is_jav && <div>{Object.entries({ s: t('catalog:organizer.solo'), d: t('catalog:organizer.magnets'), l: 'LTX', c: t('catalog:organizer.subs') }).map(([key, label]) =>
          <AriaButton type="button" key={key} aria-pressed={filters.includes(key)} onClick={() => {
            const next = filters.includes(key) ? filters.filter(k => k !== key) : [...filters, key];
            setFilters(next);
          }}>{label}</AriaButton>)}</div>}
      </div>}
      {active === 'versions' && <>
        <h3 className="px-1.5 text-body-medium">{t('catalog:organizer.old')}</h3>
        {localRow(asQueueItem(item))}
      </>}
      {pending ? <p role="status">{t('catalog:actressCatalog.loadingOnline')}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {active !== 'versions' && !error && !pending && !(remote ? works.length : list.data?.length) && <p>{t('catalog:organizer.empty')}</p>}
      {remote ? works.map(work => work.asset_id ? localRow({ id: work.asset_id, name: work.title, code: work.code, is_jav: true,
        duration: work.duration, size: work.size, has_cover: true }) :
        <div data-rail-row="" key={work.key}>
          <AriaButton type="button" onClick={() => showTrailer(work)}>
            <span data-mix-item-pic="">{work.cover_url && <img src={work.cover_url} loading="lazy" alt="" />}</span>
            <span><strong>{work.code}</strong><span>{work.title}</span><small>{work.release_date} · {t('catalog:actressCatalog.trailer')}</small></span>
          </AriaButton>
          {work.release_state !== 'upcoming' && <IconButton size="small" icon={RiSearchLine} aria-label={t('catalog:actressCatalog.findResources')} title={t('catalog:actressCatalog.findResources')} onClick={() => setDownload(prefill(work))} />}
        </div>) : list.data?.map(localRow)}
      {active === 'versions' && item.code && <>
        <hr className="my-3 border-separator-border" />
        <h3 className="mb-3 px-1.5 text-body-medium">{t('catalog:organizer.javdbVersions')}</h3>
        <ResourceSearch key={item.id} autoSearch versionsOnly initialCode={item.code}
          choose={(uri, code, selection) => setDownload({ code, title: item.title, resource: { uri, selection } })} />
      </>}
      {remote && catalog.hasNextPage && <Button size="small" disabled={catalog.isFetchingNextPage} onClick={() => void catalog.fetchNextPage()}>{t('catalog:organizer.loadMore')}</Button>}
    </div>}
    <footer data-rail-footer="">{props.footer}</footer>
    {trailer && <Suspense fallback={<span role="status">{t('catalog:actressCatalog.loadingOnline')}</span>}>
      <Trailer item={{ ...trailer, download: trailer.release_state === 'upcoming' ? undefined : prefill(trailer) }}
        close={() => showTrailer(null)} search={value => { showTrailer(null); setDownload(value) }} />
    </Suspense>}
    {download && <CloudDownloadDialog provider="xunlei" prefill={download} close={() => setDownload(null)} receipt={value => actions.toast(value)} />}
    {tools && createPortal(<div data-rail-toolbar="">
      <IconButton data-rail-back="" size="small" icon={RiArrowLeftLine} aria-label={t('shell:shared.back')}
        title={[t('shell:shared.back'), backLabel].filter(Boolean).join(' · ')} onClick={() => actions.close()} />
      <strong>{[item.code, item.title || item.name].filter(Boolean).join(' · ')}</strong>
      <IconButton size="small" icon={item.liked ? RiHeartFill : RiHeartLine} disabled={props.readOnly} aria-label={t('catalog:organizer.like')} title={t('catalog:organizer.like')} aria-pressed={!!item.liked} onClick={() => controls('[aria-keyshortcuts="L"]')} />
      <IconButton size="small" icon={RiTimeLine} disabled={props.readOnly} aria-label={t('catalog:organizer.later')} title={t('catalog:organizer.later')} aria-pressed={!!item.watch_later} onClick={() => controls('[aria-keyshortcuts="W"]')} />
      <IconButton size="small" icon={RiStarLine} disabled={props.readOnly} aria-label={t('catalog:shared.rating')} title={t('catalog:shared.rating')} aria-expanded={rating} onClick={() => setRating(!rating)} />
      {rating && <div data-rail-score="">{[1,2,3,4,5].map(star => <AriaButton type="button" key={star} onClick={() => {
        controls('[data-rate="' + star + '"]'); setRating(false);
      }}>{star} ★</AriaButton>)}</div>}
      {item.code && <IconButton size="small" icon={RiSearchLine} aria-label={t('catalog:organizer.find')} title={t('catalog:organizer.find')} onClick={props.search} />}
      <IconButton size="small" icon={RiDeleteBinLine} disabled={props.readOnly} aria-label={t(item.disposal === 'trash' ? 'catalog:mediaActions.restore' : 'catalog:shared.moveToTrash')} title={t(item.disposal === 'trash' ? 'catalog:mediaActions.restore' : 'catalog:shared.moveToTrash')} onClick={() => controls('[data-item-delete]')} />
      <IconButton size="small" icon={RiMoreLine} aria-label={t('catalog:detailJavdb.moreActions')} title={t('catalog:detailJavdb.moreActions')} onClick={() => {
        applyTheaterMode(false); select('details'); requestAnimationFrame(() => controls('[data-item-more-trigger]'));
      }} />
      <IconButton size="small" icon={RiPlayListLine} aria-label={t('catalog:organizer.showList') + ' (B)'} title={t('catalog:organizer.showList') + ' (B)'} aria-keyshortcuts="B"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          const stage = root.current?.closest('dialog');
          if (stage && document.fullscreenElement === stage.parentElement) stage.toggleAttribute('data-theater');
          else applyTheaterMode(!stage?.hasAttribute('data-theater'));
        }} />
    </div>, tools)}
  </aside>;
}
