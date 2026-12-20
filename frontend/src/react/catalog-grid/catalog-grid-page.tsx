/* 馆藏卡片网格：目录与回收站（由路由树画进 `#grid`）、资料页作品区、详情页的接着看。
 *
 * 取数、排法与续页都在这里；打开、选择、稍后看与回收站操作是壳递进来的动作。换筛选或壳要求
 * 重读时查询换键；筛选与排序控件常驻，等待新结果时只在网格铺共用骨架。
 * 内容与骨架交叉淡化；数据到达即可呈现，缓存命中时直接落内容。
 *
 * 网格每接一页经 `onCount` 报一次总数与显示的卡数，读数画在首页筛选条（`catalog-filter` 岛）的
 * 下排。无限滚动见下面的 `LoadMore`：哨兵进入视口下方一屏
 * 内自动取下一页，点它等于手动取；失败在哨兵后面留一条可重试的 Note，之后只有手动才重试。 */
import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode,
} from 'react';
import { useInfiniteQuery, useQuery, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { mixFace as mixArtwork, mixLabel, relayoutCovers, type Artwork } from '@peach/card-art';
import { isOverlayPath, peachHistory } from '@peach/history';
import { requestErrorMessage } from '@peach/legacy/core';
import { activityStatusHtml, LOAD_MORE_STATUS } from '@peach/legacy/ui';

import { PLAYBACK_PROGRESS_EVENT, type PlaybackProgress } from '../../player/telemetry';
import { LOAD_MORE_MARGIN, RetryNote } from '../components/grid-reveal';
import { SkeletonContent } from '../components/skeleton-content';
import { CatalogColumnFilterChips } from '../components/column-filter-chips';
import { cardRatio, MediaCard, type MediaCardVariant } from '../components/media-card';
import { MIX_FLIP_FACES, MixCard } from '../components/mix-card';
import {
  arrangeTiles, catalogCardProps, catalogListChunk, catalogListScope, catalogParams, catalogQuery, catalogSummary, entityQuery, latestCatalogPages, mixHasPicture,
  replaceCatalogItem, videoWallChunk, type GridPage, type Tile,
} from './catalog-grid';
import type { CatalogGridProps, MediaCardLayout, MediaCardHelpers, MediaItem } from './types';
import { finiteWallFilters, wallHasCover } from '../video-wall/wall-layout';
import { wallEmpty } from '../video-wall/wall-empty';
import { EmptyStateView } from '../components/empty-state';
import { meteredPreviewIds, missingPreviewIds } from '../library-processing/library-completion';
import { useCatalogView } from './catalog-view';
import { queryClient } from '../query';
import { useCatalogListPosition } from './catalog-list-position';
import { catalogColumns } from './catalog-table-columns';
import { t } from '../../i18n';
import { useRectangleSelection } from '../components/rectangle-selection';
import { DeferredComponent } from '../router/deferred-component';
import { routeChunk } from '../router/route-chunk';

const libraryCompletionChunk = routeChunk(() => import('../library-processing/library-completion-prompt'));
const pickCatalogListPage = (module: typeof import('./catalog-list-page')) => module.CatalogListPage;
const pickLibraryCompletion = (module: typeof import('../library-processing/library-completion-prompt')) => module.LibraryCompletionPrompt;

export function CatalogGridPage(props: CatalogGridProps) {
  const view = useCatalogView();
  const [position, setPosition] = useCatalogListPosition(catalogListScope(props));
  if (props.mode === 'items') return <ItemsGrid {...props} />;
  const key = props.mode === 'entity'
    ? `entity:${props.entityKey || ''}:${props.revision}`
    : `catalog:${catalogParams(props.filters || {}, !!props.excludeVertical)}:${props.batchSize || 60}:${props.revision}`;
  if (view === 'list' && !props.wall) return <DeferredComponent key={key} chunk={catalogListChunk} pick={pickCatalogListPage}
    props={{ ...props, position, setPosition }} />;
  const scope = props.mode === 'entity' ? 'entity' : `catalog:${!!props.wall}`;
  const encoded = position.filters.column_filters;
  return <GridBody key={scope} {...catalogCardProps(props, encoded)}
    filterBar={!props.wall && encoded ? <CatalogColumnFilterChips encoded={encoded} columns={catalogColumns} tagLabel={props.helpers.tagLabel}
      onChange={next => {
        const filters: Record<string, string> = next ? { column_filters: next } : {};
        setPosition(current => ({ ...current, filters, pagination: { ...current.pagination, pageIndex: 0 } }));
      }} /> : undefined} />;
}

function initialGridColumns(): number {
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  return width >= 1440 ? 5 : width >= 1024 ? 4 : width >= 640 ? 2 : 1;
}

/** 元信息按实际网格列数选择固定或自然高度，并回传列数供首屏前两排封面提权。 */
function MediaGrid({ children, selectMode, onColumns }: {
  children: ReactNode; selectMode?: boolean; onColumns?(cols: number): void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [single, setSingle] = useState(false);
  const reportColumns = useRef(onColumns);
  reportColumns.current = onColumns;
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node) return;
    const measure = () => {
      const count = getComputedStyle(node).gridTemplateColumns.split(' ').filter(Boolean).length;
      setSingle(count === 1);
      if (count > 0) reportColumns.current?.(count);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node); measure();
    return () => observer.disconnect();
  }, []);
  return <div ref={grid} data-media-grid="" data-catalog-view-mode="cards" data-single-column={single ? '' : undefined}
    data-select-mode={selectMode ? '' : undefined}>{children}</div>;
}

/** 壳手上已有的一批（详情页的接着看）：不取数，只画卡。`next` 那一排的卡直接排进壳的横排。 */
function ItemsGrid(props: CatalogGridProps) {
  const { actions } = props;
  const onOpen = useCallback((item: MediaItem, anchor: HTMLElement) => actions.open(item, anchor), [actions]);
  const variant: MediaCardVariant = props.variant === 'next' ? 'next' : 'grid';
  const cards = (props.items || []).map((item) => (
    <MediaCard key={item.id} item={item} variant={variant} layout={props.layout}
      selected={props.selected.has(item.id)} selectMode={props.selectMode} seekSeconds={props.seekSeconds}
      helpers={props.helpers} actions={actions} onOpen={onOpen} />
  ));
  if (variant === 'next') return <div data-media-next-row="">{cards}</div>;
  return <MediaGrid selectMode={props.selectMode}>{cards}</MediaGrid>;
}

const readCovered = () => isOverlayPath(peachHistory.navigation.location.pathname);
const listenCovered = (notify: () => void) => peachHistory.listen(notify);

/** 详情或队列压在网格上时（真实地址是覆盖地址）网格停订：结果版本变了也不在背后把已加载的每一页重取一遍，
 *  看片期间后台任务每写一次账本就是一整轮。揭开那一刻，期间被失效过才重取一次。 */
function useCoveredPause(queryKey: QueryKey): boolean {
  const covered = useSyncExternalStore(listenCovered, readCovered);
  const was = useRef(covered);
  useEffect(() => {
    const uncovered = was.current && !covered;
    was.current = covered;
    if (uncovered && queryClient.getQueryState(queryKey)?.isInvalidated) {
      void queryClient.refetchQueries({ queryKey, exact: true });
    }
  }, [covered, queryKey]);
  return covered;
}

/** 心跳回执里的观看进度改写缓存里那张卡：心跳不推账本版本，网格不会为它重取。 */
function usePlaybackProgress(): void {
  useEffect(() => {
    const update = (event: Event) => {
      const { id, ...progress } = (event as CustomEvent<PlaybackProgress>).detail;
      replaceCatalogItem(id, progress);
    };
    document.addEventListener(PLAYBACK_PROGRESS_EVENT, update);
    return () => { document.removeEventListener(PLAYBACK_PROGRESS_EVENT, update) };
  }, []);
}

/** 一次查询的整个生命周期：骨架、首屏、续页、竖屏带与读数。 */
function GridBody(props: CatalogGridProps & { filterBar?: ReactNode }) {
  const { helpers, actions, layout } = props;
  const entity = props.mode === 'entity';
  const trash = !entity && props.filters?.state === 'trash';
  const query = entity ? entityQuery(props) : catalogQuery(props);
  /* 资料页的第一页由壳和页头一起取来：同步落进这一代的缓存，首帧就是卡片，不再发一遍。 */
  const [retained] = useState(() => props.wall ? latestCatalogPages(query.queryKey) : undefined);
  const queryIdentity = JSON.stringify(query.queryKey);
  const restored = useMemo(() => props.restoreNavigation ? latestCatalogPages(query.queryKey) : undefined,
    [queryIdentity, props.restoreNavigation]);
  const initialData = restored || retained || (entity && props.initial
    ? { pages: [{ ...props.initial, items: props.initial.items || [], offset: 0 }], pageParams: [0] }
    : undefined);
  const covered = useCoveredPause(query.queryKey);
  const result = useInfiniteQuery<GridPage, Error, InfiniteData<GridPage, number>, QueryKey, number>({
    queryKey: query.queryKey,
    queryFn: ({ pageParam, signal }) => query.queryFn({ pageParam, signal }),
    initialPageParam: 0,
    getNextPageParam: query.getNextPageParam,
    initialData,
    staleTime: Infinity,
    refetchOnMount: entity && retained ? 'always' : query => query.state.isInvalidated,
    subscribed: !covered,
  });
  usePlaybackProgress();
  const progressive = !entity && !trash && !props.wall;
  const summaryParams = catalogParams(props.filters || {}, !!props.excludeVertical);
  const summary = useQuery({
    queryKey: ['catalog-summary', summaryParams, props.revision || 0],
    queryFn: ({ signal }) => catalogSummary(summaryParams, signal),
    enabled: progressive && !!result.data,
    staleTime: Infinity,
  });

  /* 一次取数落定就告诉壳一次，成功、为空、失败都算：壳里 `await` 这次重读的调用方据此放行。 */
  const settledRevision = useRef<number | null>(null);
  useEffect(() => {
    if (result.isPending || result.isPlaceholderData || settledRevision.current === props.revision) return;
    settledRevision.current = props.revision;
    props.settled?.(props.revision);
  }, [result.isPending, result.isPlaceholderData, props.revision]);

  const { tiles } = useMemo(() => arrangeTiles(result.data?.pages || [], {
    collapse: props.groupCollapse !== false, mix: !!props.mix && !trash, javImage: layout.javImage,
  }), [result.data, props.groupCollapse, props.mix, trash, layout.javImage]);
  const shown = tiles.reduce((count, tile) => count + (tile.kind === 'card' ? 1 : 0), 0);
  const total = Number(result.data?.pages[0]?.total ?? summary.data?.total ?? shown);
  const finiteWall = entity || finiteWallFilters(props.filters);
  const wallAvailable = !trash && !props.selectMode && !!actions.wallPlayer && !!actions.wallDetails;
  const wallItems = tiles.flatMap(tile => tile.kind === 'card' && wallHasCover(tile.item) ? [tile.item] : []);
  const wallPool = wallItems;
  const body = useRef<HTMLDivElement | null>(null);
  const shownItems = tiles.flatMap(tile => tile.kind === 'card' ? [tile.item] : []);
  const missing = trash ? [] : missingPreviewIds(shownItems, layout.javImage, false);
  const metered = trash ? [] : meteredPreviewIds(shownItems, layout.javImage, false);

  /* 读数排到微任务里报：壳画读数会顺带重排页头与选中态，那一路可能走到批量条的 `flushSync`，
     提交阶段里它画不出来。微任务在浏览器绘制前跑完；这一代已卸下就不报。 */
  useLayoutEffect(() => {
    if (!result.data || result.isPlaceholderData) return;
    if (progressive && !summary.data) return;
    let live = true;
    queueMicrotask(() => { if (live) props.onCount?.(total, shown) });
    return () => { live = false };
  }, [result.data, result.isPlaceholderData, total, shown, progressive, summary.data]);
  useEffect(() => { if (progressive && summary.isError) props.onCountFailed?.() }, [progressive, summary.isError]);
  const failed = !result.isPending && !result.data;
  useLayoutEffect(() => {
    if (!failed) return;
    let live = true;
    queueMicrotask(() => { if (live) props.onCountFailed?.() });
    return () => { live = false };
  }, [failed]);

  const open = useCallback((item: MediaItem, anchor: HTMLElement) => actions.open(item, anchor), [actions]);
  const openResource = useCallback(
    (item: MediaItem, anchor: HTMLElement) => actions.openResource(item, anchor), [actions]);

  /* 续页压过后台重读：结果版本一变，壳会作废这份查询，无限查询随即把已接上的每一页按顺序重取
     一遍。续页若搭这一趟的车，就得等它取完全部 N 页，而且等完也不会多出一页。所以续页先停掉
     路上的重读、直接取下一页；被停掉的那次刷新等下一次结果版本变化再补。 */
  const loadNext = useCallback(async () => {
    const next = await result.fetchNextPage();
    if (next.isFetchNextPageError) throw next.error;
  }, [result.fetchNextPage]);

  const [gridCols, setGridCols] = useState(initialGridColumns);
  const onColumns = useCallback((cols: number) => setGridCols(current => current === cols ? current : cols), []);

  const card = (tile: Tile, index: number) => {
    const artPriority = index < gridCols ? 'high' : index < gridCols * 2 ? 'eager' : undefined;
    return tile.kind === 'mix'
      ? <HomeMix key={`mix:${tile.seed.id}`} seed={tile.seed} layout={layout} helpers={helpers} actions={actions} eager={!!artPriority} />
      : (
        <MediaCard key={tile.item.id} item={tile.item} grouped={props.groupCollapse !== false} artPriority={artPriority}
          variant={trash && tile.item.medium && tile.item.medium !== 'video' ? 'resource' : 'grid'} layout={layout}
          selected={props.selected.has(tile.item.id)} selectMode={props.selectMode} seekSeconds={props.seekSeconds}
          helpers={helpers} actions={actions} onOpen={trash ? openResource : open} />
      );
  };

  const rectangle = useRectangleSelection(!result.isPlaceholderData && actions.selectCardRectangle
    ? (keys, add) => actions.selectCardRectangle?.(keys.map(Number), add) : undefined,
    { selecting: props.selectMode, cacheGeometry: true,
      items: ':scope > [data-media-grid] > [data-media-card][data-id]', start: '[data-media-grid]' });
  const content = () => {
    if (wallAvailable && props.wall) {
      const { VideoWall } = videoWallChunk.get();
      return <VideoWall
        key={finiteWall ? 'finite' : 'explore'}
        sessionKey={entity ? `entity:${props.entityKey || ''}` : `catalog:${catalogParams(props.filters || {}, !!props.excludeVertical)}`}
        items={wallPool} finite={finiteWall} hasMore={!!result.hasNextPage} busy={result.isFetchingNextPage}
        loading={result.isPending || (!result.data && result.isFetching)}
        error={!result.data && !result.isPending ? requestErrorMessage(result.error) : ''}
        retry={() => void result.refetch()}
        empty={result.data && !wallPool.length ? wallEmpty({
          libraryEmpty: !!result.data.pages[0]?.libraryEmpty, matches: total, hasMore: !!result.hasNextPage,
          catalogEmpty: props.empty?.({ trash, libraryEmpty: !!result.data.pages[0]?.libraryEmpty }) ?? undefined,
        }) : null}
        loadMore={loadNext} actions={actions} helpers={helpers} javImage={layout.javImage} />;
    }
    if (result.isPending) return null;
    if (!result.data) {
      return <RetryNote message={requestErrorMessage(result.error)} onRetry={() => void result.refetch()} />;
    }
    if (!tiles.length) {
      const empty = props.empty?.({ trash, libraryEmpty: !!result.data.pages[0]?.libraryEmpty });
      return <div data-media-empty="">{empty ? <EmptyStateView content={empty} /> : null}</div>;
    }
    return (
      <>
        <div data-media-sections="" data-select-mode={props.selectMode ? '' : undefined} {...rectangle}>
          <MediaGrid onColumns={onColumns}>{tiles.map(card)}</MediaGrid>
        </div>
        {result.hasNextPage
          ? <LoadMore key={result.data.pages.length} entity={entity} load={loadNext}
            enabled={() => !result.isPlaceholderData && props.canLoadMore?.() !== false} />
          : null}
      </>
    );
  };

  return (
    <div ref={body} data-media-body="" aria-busy={result.isFetching && !result.isFetchingNextPage}>
      {props.filterBar ? <div className="mb-3">{props.filterBar}</div> : null}
      <DeferredComponent chunk={libraryCompletionChunk} pick={pickLibraryCompletion}
        props={{ assetIds: missing, meteredIds: metered }} when={missing.length > 0 || metered.length > 0} />
      {props.wall ? content() : <SkeletonContent pending={result.isPending} skeletonHtml={props.skeletonHtml}>
        {content()}
      </SkeletonContent>}
    </div>
  );
}

/** 续页。目录是一颗滚到附近就自己取的哨兵，资料页是一枚「载入更多」键，两者判据相同。
 *  每接上一页就按新键重挂一次，失败状态不跨页。资料页照片墙与关注页的翻页也用这一枚；关注页那枚键
 *  带字形，`children` 换掉键上的字。 */
export function LoadMore({ entity, load, enabled, children }: {
  entity: boolean; load: () => Promise<void>; enabled: () => boolean; children?: ReactNode;
}) {
  const node = useRef<HTMLElement | null>(null);
  const observer = useRef<IntersectionObserver | null>(null);
  const busy = useRef(false);
  const failed = useRef(false);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  const latest = useRef({ load, enabled });
  latest.current = { load, enabled };
  const run = useCallback(async (manual: boolean) => {
    const el = node.current;
    if (busy.current || !el?.isConnected || el.closest('[inert]') || (!manual && failed.current) || !latest.current.enabled()) return;
    busy.current = true;
    failed.current = false;
    setState({ busy: true, error: '' });
    try {
      await latest.current.load();
      if (node.current) setState({ busy: false, error: '' });
    } catch (error) {
      failed.current = true;
      if (node.current) setState({ busy: false, error: requestErrorMessage(error) });
    } finally {
      busy.current = false;
    }
    /* 这一趟没接上新页（例如被并进别的取数）时哨兵不会重挂，而一直待在视口里的哨兵不会再收到
       相交通知：重新观察一次，让观察器按当前位置再判一遍。 */
    const watching = observer.current;
    if (!failed.current && watching && node.current?.isConnected) {
      watching.unobserve(node.current);
      watching.observe(node.current);
    }
  }, []);
  const attach = useCallback((el: HTMLElement | null) => { node.current = el }, []);
  useEffect(() => {
    const el = node.current;
    if (!el) return undefined;
    const watching = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void run(false);
    }, { rootMargin: LOAD_MORE_MARGIN });
    observer.current = watching;
    watching.observe(el);
    return () => { watching.disconnect(); observer.current = null };
  }, [run]);
  const aria = state.busy ? { 'aria-busy': true, 'aria-disabled': true } as const : {};
  return (
    <>
      {entity
        ? <button ref={attach} type="button" data-entity-more="" {...aria} onClick={() => void run(true)}>{children ?? t('catalog:shared.loadMore')}</button>
        /* 失败时只留下面那条重试：哨兵收起但不卸下，重试接上之后照旧由它续页。 */
        : <div ref={attach} data-load-more="" {...aria} hidden={Boolean(state.error)} onClick={() => void run(true)}
          dangerouslySetInnerHTML={{ __html: activityStatusHtml('linear-dots', LOAD_MORE_STATUS) }} />}
      {state.error ? <RetryNote message={state.error} onRetry={() => void run(true)} /> : null}
    </>
  );
}

/** Mix 的一张画面：番号版式开着时番号作品按这一屏的大图／小图取，其余一律按小图。 */
function mixFace(item: MediaItem, layout: MediaCardLayout, eager: boolean): Artwork {
  return mixArtwork(item, layout.active && item.is_jav ? layout.size : 'small', eager, layout.javImage);
}

/** 目录每一页第 8 位的那张 Mix：以种子为首的相似作品。整张卡是点击区，悬停逐张翻过那一叠。 */
function HomeMix({ seed, layout, helpers, actions, eager = false }: {
  seed: MediaItem; layout: MediaCardLayout; helpers: MediaCardHelpers; actions: CatalogGridProps['actions']; eager?: boolean;
}) {
  const faces = useRef(new Map<string, string>());
  const latest = useRef(layout);
  latest.current = layout;
  const label = mixLabel(seed, helpers.tagLabel);
  const flipImages = useCallback(async () => {
    const current = latest.current;
    const related = await actions.mixRelated(seed.id);
    const list = [seed, ...related].filter((item) => mixHasPicture(item, current.javImage)).slice(0, MIX_FLIP_FACES);
    faces.current = new Map(list.map((item) => [String(item.id), mixFace(item, current, true).html]));
    return list.map((item) => String(item.id));
  }, [seed, actions]);
  const jav = layout.active && !!seed.is_jav;
  const size = jav ? layout.size : 'small';
  const artwork = mixFace(seed, layout, eager);
  return (
    <MixCard data-mix-seed={String(seed.id)} name={`Mix · ${label}`}
      caption={t('catalog:homeMix.caption', { name: helpers.displayName(seed, seed.name || '') })} count={0} badge="Mix" glyph wholeCard
      poster={null} artwork={artwork}
      artworkIdentity={mixFace(seed, { ...layout, size: 'small' }, false).html}
      relayoutArt={(root) => relayoutCovers(root, size)}
      ratio={cardRatio(seed, 'grid', layout)}
      flipImages={flipImages} faceHtml={(id) => faces.current.get(id) || ''} canFlip={actions.canFlip}
      faces={[]} onOpenEntity={actions.openEntity}
      onOpen={(anchor) => actions.openMix(seed.id, anchor)} openLabel={t('catalog:homeMix.open', { label })} />
  );
}
