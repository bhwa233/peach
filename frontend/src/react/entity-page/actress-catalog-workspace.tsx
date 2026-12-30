import { useNearArt } from '../components/use-near-art';
import { peachHistory } from '../../history';
import { useUrlFilter } from '../use-url-filter';
import { playbackSources } from '../item-detail/playback-source';
import { catalogCoverClass } from '../../card-art/markup';
import { Button as AriaButton, Tab, TabList, Tabs } from 'react-aria-components';
import { Input } from '@/components/base/input/input';
import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RiCheckLine,
  RiNotification3Line,
  RiNotification3Fill,
  RiPlayFill,
  RiExternalLinkLine,
  RiLoader4Line,
  RiSearchLine,
  RiZoomInLine,
  RiSortDesc,
} from '@remixicon/react';
import { cardRatio as layoutRatio } from '@peach/appearance';
import { fmtDur } from '@peach/legacy/core';
import { t } from '../../i18n';
import type { MediaCardLayout, MediaItem, MediaPage, MediaCardHelpers, MediaCardActions } from '../catalog-grid/types';
import { initialGridColumns, MediaGrid } from '../catalog-grid/catalog-grid-page';
import { MediaCard, MediaCardInfo, MediaPicture, identityParts } from '../components/media-card';
import { coverUrl, type FaceRef } from '@peach/card-art';
import { openPhotoLightbox } from '../photo-lightbox/photo-lightbox-dialog';
import { CardDate } from '../components/card-meta';
import { javTitleHtml } from '../../core/jav-title';
import type { WorkContextOperation } from '../components/work-context-menu';
import { CloudDownloadDialog, type DownloadPrefill } from '../activity/cloud-download-dialog';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Button } from '@/components/base/buttons/button';
import { useWorkContextMenu } from '../components/work-context-menu';
import { workCodeKey } from '../activity/work-code';
import { ModalFrame, ModalHeader } from '../components/modal-frame';
import { Note } from '../components/note';
import { QueryErrorNote } from '../components/query-error-note';
import { useAction, busyProps } from '../settings/use-action';
import { fetchJavPart } from '../jav-detail/jav-detail';
import { SourcePicture } from '../components/source-picture';
import { MediaCarousel } from '../components/media-carousel';
import { PreviewVideo } from '../jav-detail/jav-detail-page';
import { fetchActressCatalog, type ActressCatalogItem, batchXunleiTasks, formatBytes,
  useXunleiTasks, type XunleiTask, XUNLEI_TASKS_KEY } from '../xunlei/xunlei-api';

export type CatalogScope = 'owned' | 'released' | 'upcoming' | 'unowned' | 'all';
export type EditionFilter = 'all' | 'ltx' | '4k' | 'uc_cracked' | 'ordinary';
type SortMode = 'ingested' | 'release';

const EDITION_STYLES: Record<string, { labelKey: string; cls: string }> = {
  ltx: {
    labelKey: 'catalog:actressCatalog.tagLtx',
    cls: 'border-transparent bg-status-purple-background text-status-purple-text',
  },
  '4k': {
    labelKey: 'catalog:actressCatalog.tag4k',
    cls: 'border-transparent bg-status-blue-background text-status-blue-text',
  },
  uc: {
    labelKey: 'catalog:actressCatalog.tagUc',
    cls: 'border-transparent bg-status-lime-background text-status-lime-text',
  },
  cracked: {
    labelKey: 'catalog:actressCatalog.tagCracked',
    cls: 'border-transparent bg-status-purple-background text-status-purple-text',
  },
  cn: {
    labelKey: 'catalog:actressCatalog.tagCn',
    cls: 'border-transparent bg-status-cyan-background text-status-cyan-text',
  },
  ordinary: {
    labelKey: 'catalog:actressCatalog.tagOrdinary',
    cls: 'border-separator-border bg-background-tertiary-default text-text-secondary',
  },
};

export interface ActressCatalogToolbarProps {
  openLibrary(): void;
  ownedCount: number;
  scope: CatalogScope;
  edition: EditionFilter;
  query: string;
  sort: SortMode;
  onlineLoaded: boolean;
  catalog: ReturnType<typeof useActressCatalogQuery>;
  isFetchingOnline: boolean;
  onScopeChange(next: CatalogScope): void;
  onEditionChange(next: EditionFilter): void;
  onQueryChange(next: string): void;
  onSortChange(next: SortMode): void;
}

export function ActressCatalogToolbar(props: ActressCatalogToolbarProps) {
  const {
    ownedCount,
    scope,
    edition,
    query,
    sort,
    onlineLoaded,
    catalog,
    isFetchingOnline,
    onScopeChange,
    onEditionChange,
    onQueryChange,
    onSortChange,
  } = props;
  const { filters, setFilters, counts } = catalog;
  const unownedTotal = counts.unowned;
  const allTotal = counts.all;

  const scopes: { id: CatalogScope; label: string }[] = [
    { id: 'owned', label: t('catalog:actressCatalog.scopeOwned', { count: ownedCount }) },
    { id: 'released', label: t('catalog:actressCatalog.released') + (onlineLoaded ? ` (${counts.released})` : '') },
    { id: 'upcoming', label: t('catalog:actressCatalog.upcoming') + (onlineLoaded ? ` (${counts.upcoming})` : '') },
    {
      id: 'unowned',
      label: onlineLoaded
        ? t('catalog:actressCatalog.scopeUnowned', { count: unownedTotal })
        : t('catalog:actressCatalog.scopeUnownedIdle'),
    },
    {
      id: 'all',
      label: onlineLoaded
        ? t('catalog:actressCatalog.scopeAll', { count: allTotal })
        : t('catalog:actressCatalog.scopeAllIdle'),
    },
  ];

  const editions: { id: EditionFilter; label: string }[] = [
    { id: 'all', label: t('catalog:actressCatalog.editionAll') },
    { id: 'ltx', label: t('catalog:actressCatalog.editionLtx') },
    { id: '4k', label: t('catalog:actressCatalog.edition4k') },
    { id: 'uc_cracked', label: t('catalog:actressCatalog.editionUcCracked') },
    { id: 'ordinary', label: t('catalog:actressCatalog.editionOrdinary') },
  ];

  return (
    <div className="peach-react mb-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-separator-border bg-background-secondary-default p-3">
        <div className="contents">
          <Tabs className="min-w-0 w-full lg:flex-1" selectedKey={scope} keyboardActivation="manual"
            onSelectionChange={key => onScopeChange(key as CatalogScope)}>
          <TabList aria-label={t('catalog:actressCatalog.scopeLabel')}
            className="flex w-full min-w-0 items-center gap-1 overflow-x-auto sm:flex-wrap"
          >
            {scopes.map((item) => {
              const active = scope === item.id;
              return (
                <Tab key={item.id} id={item.id}
                  className={`flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 py-2 text-body-2-medium ${active
                    ? 'border-accent-500 text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}>
                  {item.label}
                  {isFetchingOnline && active && item.id !== 'owned' ? (
                    <RiLoader4Line className="size-3.5 animate-spin text-text-primary" />
                  ) : null}
                </Tab>
              );
            })}
          </TabList>
          </Tabs>
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
            {t('catalog:actressCatalog.catalogSource')}
            {(['javdb', 'dmm'] as const).map(source => <AriaButton key={source} type="button"
              aria-pressed={catalog.source === source} onPress={() => catalog.setSource(source)}
              className={`cursor-pointer rounded-md border px-3 py-1.5 ${catalog.source === source
                ? 'border-accent-500 bg-accent-500 text-white' : 'border-separator-border hover:text-text-primary'}`}>
              {source === 'javdb' ? 'JavDB' : 'DMM'}
            </AriaButton>)}
            <Button type="button" variant="secondary" size="small" onClick={props.openLibrary}>
              {t('catalog:actressCatalog.libraryView')}
            </Button>
          </div>
          {catalog.source === 'javdb' ? <div data-javdb-filters=""
            className="flex w-full flex-wrap items-center gap-3 border-y border-separator-border py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {(['solo', 'ltx', 'subtitles'] as const).map(key => <AriaButton key={key} type="button"
                aria-pressed={filters[key]} onPress={() => setFilters({ ...filters, [key]: !filters[key],
                  magnet: key !== 'solo' && filters.magnet === 'no' ? 'any' : filters.magnet })}
                className={`flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 ${filters[key]
                  ? 'border-accent-500 bg-accent-500/10 text-text-primary' : 'border-separator-border text-text-secondary hover:text-text-primary'}`}>
                {filters[key] ? <RiCheckLine aria-hidden className="size-3.5" /> : null}
                {key === 'solo' ? t('catalog:actressCatalog.solo') : key === 'ltx'
                  ? t('catalog:actressCatalog.ltxMagnet') : t('catalog:actressCatalog.subtitles')}
              </AriaButton>)}
            </div>
            <div role="group" aria-label={t('catalog:actressCatalog.magnetFilterLabel')} className="flex items-center gap-1 rounded-lg bg-background-primary-default p-1">
              {(['any', 'yes', 'no'] as const).map(value => <AriaButton key={value} type="button"
                aria-pressed={filters.magnet === value}
                onPress={() => setFilters({ ...filters, magnet: value, ltx: value !== 'no' && filters.ltx, subtitles: value !== 'no' && filters.subtitles })}
                className={`cursor-pointer rounded-md px-3 py-1.5 ${filters.magnet === value
                  ? 'bg-background-tertiary-default font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>
                {value === 'any' ? t('catalog:actressCatalog.anyMagnet') : value === 'yes'
                  ? t('catalog:actressCatalog.hasMagnet') : t('catalog:actressCatalog.noMagnet')}
              </AriaButton>)}
            </div>
            <AriaButton type="button" className="ml-auto cursor-pointer text-text-secondary hover:text-text-primary"
              onPress={() => setFilters(initialFilters)}>{t('catalog:actressCatalog.clearOnline')}</AriaButton>
            {scope === 'upcoming' && catalog.source === 'javdb' ? <span>{t('catalog:actressCatalog.preorderHint')}</span> : null}
            {filters.magnet === 'no' ? <span className="w-full text-text-secondary">{t('catalog:actressCatalog.noMagnetHint')}</span> : null}
          </div> : null}

          {scope !== 'unowned' && scope !== 'upcoming' ? (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs text-text-secondary">{t('catalog:actressCatalog.localEdition')}</span>
              {editions.map((ed) => {
                const active = edition === ed.id;
                return (
                  <AriaButton key={ed.id} type="button" aria-pressed={active} onPress={() => onEditionChange(ed.id)}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-xs ${active
                      ? 'border-accent-500 bg-accent-500/10 text-text-primary' : 'border-separator-border text-text-secondary hover:text-text-primary'}`}>
                    {ed.label}
                  </AriaButton>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Right search & sort controls when custom full-catalog grid is active */}
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            <div className="min-w-0 flex-1">
              <Input value={query} onChange={onQueryChange} leadingIcon={RiSearchLine}
                aria-label={t('catalog:actressCatalog.searchPlaceholder')} placeholder={t('catalog:actressCatalog.searchPlaceholder')} />
            </div>
            <Button type="button" variant="secondary" leadingIcon={RiSortDesc}
              onClick={() => onSortChange(sort === 'ingested' ? 'release' : 'ingested')}>
              {sort === 'ingested' ? t('catalog:actressCatalog.sortIngested') : t('catalog:actressCatalog.sortRelease')}
            </Button>
          </div>
      </div>
    </div>
  );
}

export interface ActressCatalogGridProps {
  catalog: ReturnType<typeof useActressCatalogQuery>;
  performer: string;
  layout: MediaCardLayout;
  scope: CatalogScope;
  edition: EditionFilter;
  query: string;
  sort: SortMode;
  firstPage: MediaPage | undefined;
  fetchPage(offset: number, signal: AbortSignal): Promise<MediaPage>;
  revision: number;
  performerRef: FaceRef;
  helpers: MediaCardHelpers;
  actions: MediaCardActions;
  selectMode: boolean;
  selected: ReadonlySet<number>;
  receipt(message: string): void;
}

const initialFilters = { solo: false, magnet: 'any' as 'any' | 'yes' | 'no', ltx: false, subtitles: false };

export function useActressCatalogQuery(performer: string, enabled: boolean, includeOnline: boolean) {
  const [source, setSource] = useUrlFilter<'javdb' | 'dmm'>('source', 'javdb', ['javdb','dmm']);
  const [solo, setSolo] = useUrlFilter<boolean>('solo', false);
  const [ltx, setLtx] = useUrlFilter<boolean>('ltx', false);
  const [subtitles, setSubtitles] = useUrlFilter<boolean>('subtitles', false);
  const [magnet, setMagnet] = useUrlFilter<typeof initialFilters.magnet>('magnet', 'any', ['yes','no','any']);
  const filters = { solo, ltx, subtitles, magnet };
  const setFilters = (next: typeof initialFilters) => {
    setSolo(next.solo); setLtx(next.ltx); setSubtitles(next.subtitles); setMagnet(next.magnet);
  };
  const javdb = source === 'javdb';
  const tags = javdb ? [filters.solo && 's', filters.magnet === 'yes' && 'd',
    filters.ltx && 'l', filters.subtitles && 'c'].filter(Boolean).join(',') : '';
  const online = includeOnline || (javdb && (tags !== '' || filters.magnet === 'no'));
  const onlineQuery = useInfiniteQuery({
    queryKey: ['xunlei-actress-catalog', performer, source, tags],
    initialPageParam: 1,
    queryFn: ({ signal, pageParam }) => fetchActressCatalog(performer, true, source, tags, pageParam, signal),
    getNextPageParam: last => last.pages === null || last.page < last.pages ? last.page + 1 : undefined,
    enabled: Boolean(performer) && enabled && online,
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
  });
  // 首次打开已有只取本地作品，回切时复用在线页里已合并的馆藏和各分类计数。
  const useLocal = !online && !onlineQuery.data;
  const localQuery = useInfiniteQuery({
    queryKey: ['xunlei-actress-catalog', performer, 'local'],
    initialPageParam: 1,
    queryFn: ({ signal }) => fetchActressCatalog(performer, false, source, '', 1, signal),
    getNextPageParam: () => undefined,
    enabled: Boolean(performer) && enabled && useLocal,
    refetchOnWindowFocus: false,
  });
  const catalog = useLocal ? localQuery : onlineQuery;
  const tasks = useXunleiTasks(enabled && online);
  const works = useMemo(() => {
    const unique = new Map<string, ActressCatalogItem>();
    for (const page of catalog.data?.pages ?? []) {
      for (const item of page.items) {
        // JavDB 只有含磁链的正向筛选；没有在线卡片的本地作品不能当作无磁链。
        if (javdb && filters.magnet === 'no' && item.has_magnet !== false) continue;
        const previous = unique.get(item.key);
        if (!previous || (previous.has_magnet == null && item.has_magnet != null)
            || (!previous.release_date && item.release_date) || (!previous.dmm_url && item.dmm_url)) unique.set(item.key, item);
      }
    }
    return [...unique.values()];
  }, [catalog.data, javdb, filters.magnet]);
  const items = useTaskItems(works, tasks.data?.tasks);
  const counts = useMemo(() => ({
    owned: items.filter(i => i.status === 'owned').length,
    unowned: items.filter(i => i.status !== 'owned' && i.task?.status !== 'completed' && i.release_state !== 'upcoming').length,
    released: items.filter(i => i.release_state === 'released').length,
    upcoming: items.filter(i => i.release_state === 'upcoming').length,
    all: items.length,
  }), [items]);
  return { ...catalog, online, items, counts, tasks, source, setSource, filters, setFilters };
}

export function useTaskItems<T extends ActressCatalogItem>(works: T[], tasks: XunleiTask[] | undefined) {
  return useMemo(() => {
    const byCode = new Map<string, XunleiTask[]>();
    for (const task of tasks ?? []) {
      const code = workCodeKey(task.code);
      if (!code) continue;
      const group = byCode.get(code) ?? [];
      group.push(task);
      byCode.set(code, group);
    }
    return works.map(item => {
      const group = byCode.get(workCodeKey(item.code)) ?? [];
      const task = group.find(row => row.status === 'running' || row.status === 'pending')
        ?? group.find(row => row.peach_status === 'ready_to_ingest')
        ?? group.find(row => row.status !== 'completed') ?? group[0];
      const asset = group.find(row => row.peach_status === 'ingested')?.peach_asset;
      return { ...item, group, task, asset_id: item.asset_id ?? asset?.id ?? null,
        status: asset ? 'owned' as const : item.status };
    });
  }, [tasks, works]);
}

type TrailerItem = ActressCatalogItem & { download?: DownloadPrefill };

export function Trailer({ item, close, search }: { item: TrailerItem; close(): void; search(data: DownloadPrefill): void }) {
  const { code } = item;
  const [position, setPosition] = useState(0);
  const player = useRef<HTMLDivElement>(null);
  const preview = useQuery({ queryKey: ['jav-trailer', code, 'javdb'],
    queryFn: ({ signal }) => fetchJavPart(code, 'preview', signal, 'javdb'), refetchOnWindowFocus: false });
  const metadata = useQuery({ queryKey: ['jav-gallery', code], refetchOnWindowFocus: false,
    queryFn: ({ signal }) => fetchJavPart(code, 'metadata', signal, 'auto', false) });
  const media = [
    { index: 0, video: true, label: t('catalog:actressCatalog.trailerTile') },
    ...Array.from({ length: metadata.data?.preview_count ?? 0 }, (_, index) =>
      ({ index: index + 1, label: t('catalog:detailMedia.sampleNumber', { number: index + 1 }) })),
  ];
  const src = preview.data?.preview_video_url;
  const pictureItem = { code, has_cover: false, source_image: true };
  return <ModalFrame isOpen width="collections" surfaceData={{ 'data-preview-window': '' }} onOpenChange={open => { if (!open) close() }}>
    <div className="peach-react flex min-h-0 flex-1 flex-col">
      <ModalHeader description={item.title} title={code + ' · ' + t('catalog:actressCatalog.mediaPreview')} onClose={close}
        closeLabel={t('manage:cloudDownloadDialog.closePanel')} />
      <div data-modal-body="" data-modal-content="" data-catalog-viewer="" className="flex flex-1 flex-col gap-3 overflow-auto">
        <div data-catalog-screen="">
          <div ref={player} data-stage-media="" data-catalog-trailer="" hidden={position !== 0}>
            {preview.isPending ? <p role="status" className="flex items-center gap-2 text-sm text-white">
              <RiLoader4Line aria-hidden className="size-4 animate-spin" />
              {t('catalog:actressCatalog.tryJavdb')}
            </p>
              : preview.error ? <QueryErrorNote query={preview} titleKey="catalog:javDetail.sampleVideoFailed" />
              : src ? <PreviewVideo key={src} src={src} />
              : <Note tone="neutral" action={<Button size="small" onClick={() => void preview.refetch()}>{t('catalog:shared.retryNow')}</Button>}>
                {preview.data?.preview_message || t('catalog:actressCatalog.noTrailer')}</Note>}
          </div>
          {position > 0 ? <SourcePicture key={position} item={pictureItem} image={String(position - 1)} /> : null}
        </div>
        <MediaCarousel items={media} position={position} filmstrip onSelect={index => {
          if (index !== 0) player.current?.querySelector('video')?.pause();
          setPosition(index);
        }} renderThumbnail={entry => entry.video ? <>
          {item.cover_url ? <img src={item.cover_url} alt="" referrerPolicy="no-referrer" /> : null}
          <span data-trailer-label="">{entry.label}</span>
        </> : <SourcePicture item={pictureItem} image={String(entry.index - 1)} thumbnail />} />
        {metadata.isPending ? <p role="status" className="text-xs text-text-secondary">{t('catalog:actressCatalog.loadingImages')}</p>
          : metadata.error ? <QueryErrorNote query={metadata} titleKey="catalog:actressCatalog.loadFailed" />
          : media.length === 1 ? <Note tone="neutral">{metadata.data?.message || t('catalog:actressCatalog.noImages')}</Note> : null}
      </div>
      <div data-modal-footer="spread" className="border-t border-separator-border text-sm text-text-secondary">
          <span>{item.asset_id != null ? t('catalog:actressCatalog.statusOwned') : item.release_date}</span>
          <a href={metadata.data?.source_url || item.javdb_url} target="_blank" rel="noopener noreferrer">JavDB ↗</a>
          {item.download ? <Button className="ml-auto" size="small" onClick={() => search(item.download!)}>
            {t('catalog:actressCatalog.findResources')}</Button> : null}
      </div>
    </div>
  </ModalFrame>;
}

function matchesEdition(item: ActressCatalogItem, edition: EditionFilter): boolean {
  if (edition === 'all') return true;
  if (item.status !== 'owned') return false;
  const set = new Set(item.editions);
  if (edition === 'ltx') return set.has('ltx');
  if (edition === '4k') return set.has('4k');
  if (edition === 'uc_cracked') return set.has('uc') || set.has('cracked');
  if (edition === 'ordinary') return set.has('ordinary');
  return true;
}

export function ActressCatalogGrid(props: ActressCatalogGridProps) {
  const { performer, scope, edition, query, sort, firstPage } = props;
  const { catalog } = props;

  // 资料页已经取过首页卡片数据。只补齐未加载的馆藏分页，避免逐张请求详情。
  const rest = useQuery({
    queryKey: ['entity-items', 'performer', performer, 'catalog-rest', props.revision, firstPage?.items.length],
    enabled: !!firstPage && (firstPage.has_more ?? firstPage.items.length < (firstPage.total ?? 0)) && scope !== 'unowned' && scope !== 'upcoming',
    queryFn: async ({ signal }) => {
      const rows: MediaItem[] = [];
      let page = firstPage!;
      while (page.items.length && (page.has_more ?? firstPage!.items.length + rows.length < (firstPage!.total ?? 0))) {
        page = await props.fetchPage(firstPage!.items.length + rows.length, signal);
        rows.push(...page.items);
      }
      return { items: rows };
    },
  });
  const library = useMemo(() => {
    const byId = new Map<number, MediaItem>();
    const byCode = new Map<string, MediaItem>();
    for (const row of [...(firstPage?.items ?? []), ...(rest.data?.items ?? [])]) {
      byId.set(row.id, row);
      if (row.code) byCode.set(workCodeKey(row.code), row);
    }
    return { byId, byCode };
  }, [firstPage, rest.data]);
  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => catalog.items.filter(item => {
    if (scope === 'owned' && item.status !== 'owned') return false;
    if (scope === 'unowned' && (item.status === 'owned' || item.task?.status === 'completed' || item.release_state === 'upcoming')) return false;
    if ((scope === 'released' || scope === 'upcoming') && item.release_state !== scope) return false;
    return matchesEdition(item, edition) && `${item.code} ${item.title} ${item.name}`.toLowerCase().includes(needle);
  }).sort((a, b) => {
    if (sort === 'ingested' && a.first_seen_raw !== b.first_seen_raw) return b.first_seen_raw.localeCompare(a.first_seen_raw);
    return scope === 'upcoming' ? a.release_date.localeCompare(b.release_date) : b.release_date.localeCompare(a.release_date);
  }), [catalog.items, scope, edition, needle, sort]);
  const page = catalog.data?.pages.at(-1);
  return <div className="peach-react flex flex-col gap-3">
    {catalog.tasks.error ? <QueryErrorNote titleKey="catalog:actressCatalog.tasksFailed" query={catalog.tasks} />
      : catalog.tasks.data?.error ? <Note tone="warning">{catalog.tasks.data.error}</Note> : null}
    {catalog.isPending ? <div role="status" className="flex items-center justify-center gap-2 py-14 text-sm text-text-secondary">
      <RiLoader4Line className="size-4 animate-spin text-text-primary" />{t('catalog:actressCatalog.loadingOnline')}
    </div> : null}
    {catalog.error && !catalog.isFetchNextPageError ? <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={catalog} /> : null}
    {catalog.online && page?.online_loaded ? <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
      <span>{page.pages === null ? t('catalog:actressCatalog.loadedPages', { page: page.page, count: visible.length })
        : t('catalog:actressCatalog.page', { page: page.page, pages: page.pages, count: visible.length })}</span>
      <a className="text-text-primary" href="/xunlei">{t('manage:xunlei.title')} ↗</a>
    </div> : null}
    {page && !visible.length ? <Note tone="neutral">{catalog.hasNextPage
      ? t('catalog:actressCatalog.noLoadedMatch') : t('catalog:actressCatalog.empty')}</Note> : null}
    {rest.error ? <QueryErrorNote titleKey="catalog:actressCatalog.loadFailed" query={rest} /> : null}
    <WorkGrid {...props} visible={visible} library={library} />
    {catalog.isFetchNextPageError ? <Note tone="error">{String(catalog.error)}</Note> : null}
    {catalog.online && catalog.hasNextPage ? <div className="flex justify-center py-3"><Button variant="secondary" {...busyProps(catalog.isFetchingNextPage)}
      onClick={() => void catalog.fetchNextPage()}>{catalog.isFetchNextPageError ? t('catalog:shared.retryNow') : t('catalog:actressCatalog.more')}</Button></div> : null}
  </div>;
}

type GridWork = ReturnType<typeof useActressCatalogQuery>['items'][number];

export function WorkGrid(props: Pick<ActressCatalogGridProps, 'layout' | 'actions' | 'helpers' | 'selectMode' | 'selected' | 'receipt' | 'scope'> & {
  performer?: string; performerRef?: FaceRef;
  visible: GridWork[];
  playbackItems?: GridWork[];
  library: { byId: Map<number, MediaItem>; byCode: Map<string, MediaItem> };
  release?: (item: GridWork) => { names: string[]; refs: FaceRef[]; label: string; read(after?: () => void): void; toggle(): void; toggleLabel: string; watch(): void; watched: boolean; watchLabel: string };
}) {
  const { layout, scope, actions, helpers, receipt, visible, library } = props;
  const [columns, setColumns] = useState(initialGridColumns);
  const client = useQueryClient();
  const menu = useWorkContextMenu();
  const ingest = useAction();
  const [trailer, setTrailer] = useState<TrailerItem | null>(null);
  const [download, setDownload] = useState<DownloadPrefill | null>(null);
  const refreshTasks = () => client.invalidateQueries({ queryKey: XUNLEI_TASKS_KEY });
  const importTask = (id: string) => void ingest.run(id,
    () => batchXunleiTasks({ action: 'ingest', task_ids: [id] }), result => {
      void refreshTasks();
      if (result.errors.length) { ingest.setError(result.errors.map(e => e.error).join(' · ')); return }
      void client.invalidateQueries({ queryKey: ['entity-items'] });
      void client.invalidateQueries({ queryKey: props.release ? ['release-feed'] : ['xunlei-actress-catalog', props.performer] });
      receipt(t('manage:xunlei.receipts.ingest', { count: result.affected }));
    });
  return <div className="peach-react flex flex-col gap-3">
    {ingest.error ? <Note tone="error">{ingest.error}</Note> : null}
    <MediaGrid selectMode={props.selectMode} onColumns={setColumns}>
      {visible.map((item, index) => {
        const { code, asset_id: id, task } = item;
        const local = id == null ? undefined : library.byId.get(id) ?? library.byCode.get(workCodeKey(code));
        const release = props.release?.(item);
        const names = release?.names ?? [props.performer!];
        const performer = names.join(' · ');
        const owned = id != null;
        const priority = index < columns ? 'high' : index < columns * 2 ? 'eager' : undefined;
        const upcoming = item.release_state === 'upcoming';
        const active = task && (task.status === 'running' || task.status === 'pending');
        const ready = task?.peach_status === 'ready_to_ingest';
        const canSearch = !upcoming && (!task || task.status === 'error' || task.peach_status === 'ingested');
        const prefill = { code, title: item.title, performers: performer, cover: item.cover_url, release_date: item.release_date,
          origin: 'performer:' + code, local: owned ? [item.resolution, item.size ? formatBytes(item.size) : '', ...item.editions.map(ed => t(EDITION_STYLES[ed].labelKey))].filter(Boolean).join(' · ') : undefined };
        const showTrailer = () => setTrailer({ ...item, download: canSearch ? prefill : undefined });
        const status = active ? t('catalog:actressCatalog.statusDownloading', { progress: task.progress })
          : ready ? t('manage:xunlei.peach.readyToIngest')
          : task?.status === 'paused' ? t('manage:xunlei.status.paused')
          : task?.status === 'error' ? t('manage:xunlei.status.error')
          : task?.peach_status === 'duplicate' ? t('catalog:organizer.duplicates')
          : owned ? t('catalog:actressCatalog.statusOwned')
          : task?.status === 'completed' ? t('catalog:actressCatalog.mapping')
          : upcoming ? t('catalog:actressCatalog.preOrder')
          : item.release_state === 'released' ? t('catalog:actressCatalog.scopeUnownedIdle') : t('catalog:actressCatalog.unknown');
        const detailUrl = '/works/' + encodeURIComponent(code);
        const openDetails = () => {
          const navigate = () => peachHistory.push(detailUrl);
          release?.read();
          navigate();
        };
        const taskUrl = '/xunlei?code=' + encodeURIComponent(code);
        const trailerLabel = t('catalog:actressCatalog.trailer');
        const searchLabel = t(owned ? 'catalog:actressCatalog.upgrade' : 'catalog:actressCatalog.findResources');
        const operations: WorkContextOperation[] = [];
        if (code) operations.push({ id: 'trailer', label: trailerLabel, icon: RiPlayFill, run: showTrailer });
        if (code && canSearch) operations.push({ id: 'search', label: searchLabel, icon: RiSearchLine, run: () => setDownload(prefill) });
        if (item.javdb_url) operations.push({ id: 'javdb', label: t('catalog:actressCatalog.openJavdb'), icon: RiExternalLinkLine,
          run: () => { window.open(item.javdb_url, '_blank', 'noopener,noreferrer') } });
        if (!owned && code) operations.push({ id: 'details', label: t('shell:mediaCard.openDetails'), icon: RiExternalLinkLine,
          run: openDetails });
        if (task) operations.push({ id: 'tasks', label: t('catalog:organizer.tasks'), icon: RiExternalLinkLine,
          run: () => { peachHistory.push(taskUrl) } });
        if (release) operations.push({ id: 'subscribe', label: release.watchLabel, icon: RiNotification3Line, run: release.watch });
        if (release) operations.push({ id: 'read', label: release.toggleLabel, icon: RiCheckLine, run: release.toggle });
        const pending = task && task.peach_status !== 'ingested';
        const showStatus = pending || (owned ? scope !== 'owned' : upcoming ? scope !== 'upcoming'
          : item.release_state !== 'released' || scope !== 'unowned');
        const cover = local?.has_cover && (local.cover_key || local.code) ? coverUrl(local)
          : item.cover_url.startsWith('/cover?') ? item.cover_url.replace('&thumb=2', '') : item.cover_url;
        const coverLabel = t('catalog:catalogPicture.coverAlt', { code: code || item.title });
        const overlay = <>
          {cover && !props.selectMode ? <div data-work-actions="" data-cover-preview="" onClick={event => event.stopPropagation()}>
            <IconButton size="small" icon={RiZoomInLine} title={t('catalog:catalogPicture.previewCover')} aria-haspopup="dialog"
              aria-label={t('catalog:catalogPicture.previewCover') + ' · ' + (code || item.title)}
              onClick={() => void openPhotoLightbox(0, [{ src: cover, thumb: item.cover_url || cover, name: coverLabel }])} />
          </div> : null}
          {showStatus || release?.label ? <span data-work-state="" data-state={pending ? task.status : owned ? 'owned' : upcoming ? 'upcoming' : 'released'}>
            {release?.label ? release.label + ' · ' : ''}{status}{item.group.length > 1 ? ' · ' + item.group.length : ''}
          </span> : null}
          {code ? <div data-work-actions="" data-local={owned ? '' : undefined} onClick={event => event.stopPropagation()}>
            {release && <IconButton size="small" icon={release.watched ? RiNotification3Fill : RiNotification3Line}
              title={release.watchLabel} aria-label={release.watchLabel + ' · ' + code} onClick={release.watch} />}
            {owned || release ? <IconButton size="small" icon={RiPlayFill} aria-label={trailerLabel} title={trailerLabel} onClick={showTrailer} /> : null}
            {ready ? <IconButton size="small" icon={RiCheckLine} disabled={!!ingest.busy} {...busyProps(ingest.busy === task.id)}
              title={t('manage:xunlei.actions.ingestNow')} aria-label={t('manage:xunlei.actions.ingestNow')} onClick={() => importTask(task.id)} /> : pending ? <a href={taskUrl} aria-label={status}
                title={item.group.map(row => row.name + ' · ' + row.progress + '%').join('\n')}><RiExternalLinkLine aria-hidden className="size-4" /></a> : null}
            {canSearch ? <IconButton size="small" icon={RiSearchLine} title={searchLabel} aria-label={searchLabel} onClick={() => setDownload(prefill)} /> : null}
            {upcoming && item.dmm_url ? <a href={item.dmm_url} target="_blank" rel="noopener noreferrer" aria-label="DMM">
              <RiExternalLinkLine aria-hidden className="size-4" /></a> : null}
          </div> : null}
        </>;
        if (id != null) {
          const media: MediaItem = local ?? { id, code, name: item.name, is_jav: true, performers: names,
            duration: item.duration, size: item.size, release_date: item.release_date, first_seen: item.first_seen,
            catalog_title: item.title, has_cover: item.cover_url.startsWith('/cover?'),
            has_local_poster: item.cover_url.startsWith('/poster?') };
          return <MediaCard key={item.key} item={media} variant="grid" layout={layout} artPriority={priority}
            actions={actions} helpers={helpers} onOpen={(row, anchor) => {
              release?.read();
              playbackSources.set(anchor, { title: performer, items: (props.playbackItems ?? visible).flatMap(work => work.asset_id == null ? [] :
                [library.byId.get(work.asset_id) ?? { id: work.asset_id, code: work.code, name: work.title, duration: work.duration,
                  is_jav: true, performers: names, has_cover: work.cover_url.startsWith('/cover?') }]) });
              actions.open(row, anchor);
            }} selected={props.selected.has(media.id)}
            selectMode={props.selectMode} extra={{ overlay, operations,
              tags: item.editions.filter(ed => {
                const badges = Array.isArray(media.edition_badges) ? media.edition_badges : [];
                if (ed === '4k') return !(Math.min(Number(media.width), Number(media.height)) >= 2160);
                if (ed === 'uc') return !badges.some(badge => String(badge).startsWith('uncensored'));
                if (ed === 'cracked') return !badges.includes('uncensored-crack');
                if (ed === 'cn') return !badges.includes('chinese-subtitles');
                return false;
              }).map(ed => <span key={ed} data-media-tag="" className={EDITION_STYLES[ed].cls}>{t(EDITION_STYLES[ed].labelKey)}</span>),
            }} />;
        }
        const context = { key: item.key, follow: { code, names }, operations: [...operations,
          { id: 'copy', label: t('catalog:organizer.copy'), icon: RiExternalLinkLine, run: () => navigator.clipboard.writeText(code) }] };
        const identity = identityParts({ is_jav: true, performers: names, performer_entities: release?.refs ?? [props.performerRef!] });
        const date = t('catalog:actressCatalog.releaseDate', { date: item.release_date });
        return <article key={item.key} data-media-card="" data-variant="grid" data-jav-item="" data-online-work={code}
          {...menu.touchProps} onContextMenu={e => menu.onContextMenu(e, context)} onKeyDown={e => menu.onKeyDown(e, context)}
          onClick={event => {
            if ((event.target as Element).closest('[data-entity-kind]')) actions.openEntity('performer', (event.target as Element).closest<HTMLElement>('[data-entity-name]')?.dataset.entityName ?? names[0]!);
            else if (release || (event.target as Element).closest('[data-media-title]')) {
              openDetails();
            }
            else showTrailer();
          }}>
          <AriaButton type="button" data-media-open="" data-open="" aria-label={(release ? t('shell:mediaCard.openDetails') : trailerLabel) + ' · ' + code} />
          <MediaPicture ratio={layoutRatio(layout)}>
            <CatalogArt>{item.cover_url ? <img src={gridImage(item.cover_url)} alt="" decoding="async"
              className={catalogCoverClass(layout.size)} data-cover-code={code}
              loading={priority ? 'eager' : 'lazy'} fetchPriority={priority === 'high' ? 'high' : undefined} /> : null}</CatalogArt>
            {item.duration > 0 ? <span data-media-duration="">{fmtDur(item.duration)}</span> : null}
            {overlay}
            {active ? <div data-media-progress="" role="progressbar" aria-label={status} aria-valuenow={task.progress}>
              <i style={{ '--media-fill': task.progress + '%' } as CSSProperties} /></div> : null}
          </MediaPicture>
          <MediaCardInfo {...identity} titleHtml={javTitleHtml({ code, name: item.title, is_jav: true })}
            facts={item.release_date ? <CardDate value={item.release_date} title={date} label={date} /> : null}>
            {item.has_magnet != null ? <div data-media-tags="">{item.editions.map(ed =>
              <span key={ed} data-media-tag="" className={EDITION_STYLES[ed].cls}>{t(EDITION_STYLES[ed].labelKey)}</span>)}<span data-magnet={String(item.has_magnet)}>
              {t(item.has_magnet ? 'catalog:actressCatalog.hasMagnet' : 'catalog:actressCatalog.noMagnet')}
            </span></div> : null}
          </MediaCardInfo>
        </article>;
      })}
    </MediaGrid>
    {menu.menu}
    {trailer ? <Trailer item={trailer} close={() => setTrailer(null)} search={data => { setTrailer(null); setDownload(data) }} /> : null}
    {download ? <CloudDownloadDialog prefill={download} close={() => setDownload(null)} provider="xunlei"
      receipt={message => { receipt(message); void refreshTasks() }} /> : null}
  </div>;
}

function CatalogArt({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const near = useNearArt(ref);
  return <span ref={ref} data-media-art="cover">{near && children}</span>;
}

function gridImage(url: string) {
  const tier = window.devicePixelRatio > 1 ? 2 : 3;
  if (url.startsWith('/cover-image?')) return url + '&thumb=' + tier;
  return url.startsWith('/cover?') ? url.replace('&thumb=2', '&thumb=' + tier) : url;
}
