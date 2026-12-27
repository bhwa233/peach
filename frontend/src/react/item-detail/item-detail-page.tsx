import { cx } from '@/utils/cx';
/* 作品详情（ADR-0031）：舞台里那一整块——播放区、右侧队列、侧栏与下方的「接着看」。
 *
 * 舞台（`<dialog id="stage">`）、它的进出场、小窗与 Video.js 都归舞台岛（`../stage/`），关注详情
 * 也在用；这里只画舞台里的内容，播放区的媒体框画好之后经 `actions.mountPlayer` 交给舞台挂播放器。
 * 点身份、标签、地区回列表或资料页，队列里换一条，都经壳：地址与顶栏上下文要换。队列里换条时舞台
 * 原地换内容，浮窗不重开。
 *
 * 写操作（评分、移入回收站、播放列表排序与移出）都在岛里发，成功后把服务端回的那几个字段换进
 * `['item', id]`，目录网格缓存里的同一张卡一起换，不重读列表。 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button as AriaButton, Input as AriaInput, Popover, VisuallyHidden } from 'react-aria-components';
import { fmtDur, fmtSize, icon, registerEntityLink, requestErrorMessage } from '@peach/legacy/core';
import { appSettingsStore } from '@peach/appearance';
import {
  cardCoverUrl, coverUrl, logoUrl, mixLabel, performerLabel, queueThumbHtml,
} from '@peach/card-art';
import { confirmModal } from '@peach/legacy/ui';

import { apiSend } from '../../api';
import { codedText } from '../../core/server-text';
import { EDITION_TONE, javTitleParts } from '../../core/jav-title';
import { entityDisplayName } from '../../core/entity-names';
import { useEntityNames } from '../use-entity-names';
import { WhoLabel } from '../components/card-meta';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { CLEANUP_TOOL_PATHS } from '../../cleanup-routes';
import { MENU_ITEM, MENU_ITEM_INTERACTIVE, MENU_POPOVER_SURFACE } from '@/components/base/dropdown/menu-styles';
import { Note } from '../components/note';
import { RiArrowDownSLine, RiExternalLinkLine, RiMoreFill, RiSubtractLine } from '@remixicon/react';
import { Glyph as BrandGlyph } from '../entity-hero/glyph';
import { OpenDetailsIcon } from '../components/action-icons';
import { CastPopover } from '../components/cast-popover';
import { ColumnFilterAvatar } from '../components/column-filter-avatar';
import { FilterMenuScroll } from '../components/filter-menu-scroll';
import { ImageWithFallback } from '../components/image-with-fallback';
import { MenuDialog } from '../components/menu-dialog';
import { UserCreatedChip } from '../components/user-created-mark';
import { CollapseChevron } from '../components/collapse-region';
import { useFoldedTitle } from '../components/folded-title';
import type { WorkContextOperation } from '../components/work-context-menu';
import { AFTER_PLAYBACK_CHOICES, afterPlaybackLabel, type AfterPlayback } from '../../player/after-playback';
import { PlaybackRail, type RailTab } from './playback-rail';
import { replaceCatalogItem } from '../catalog-grid/catalog-grid';
import type { MediaItem } from '../catalog-grid/types';
import { DetailFailure } from '../components/detail-failure';
import { PendingWork, pendingRefetch, usePendingWorkRefetch } from '../components/pending-work';
import { MixQueue, MixQueueRow } from '../components/mix-queue';
import { NavigationDropLine } from '../components/navigation-order';
import { useSidebarReorder } from '../sidebar/use-sidebar-reorder';
import { CloudDownloadDialog } from '../activity/cloud-download-dialog';
import { DetailTags } from '../components/detail-tags';
import { RatingStars } from '../components/rating-stars';
import { IdentityCell } from '../components/identity-cell';
import { StageClose } from '../components/modal-frame';
import { busyProps } from '../settings/use-action';
import { LIBRARY_PROCESSING_URL } from '../library-processing/library-processing';
import { ExternalPlayback } from './external-playback';
import { prefetchPlayerMemory } from '../../player/memory';
import { prefetchDetailStreamSource } from '../../player/stream';
import { isPlayerGuidePreview } from '../../player/guide-preview';
import { queryClient } from '../query';
import { missingPreviewIds } from '../library-processing/library-completion';
import { DeferredComponent } from '../router/deferred-component';
import { routeChunk } from '../router/route-chunk';
import {
  FEEDBACK_URL, PLAYLIST_URL, PREFERENCE_URL, WATCH_LATER_URL, asQueueItem, chooseItem, clampRating, detailTags, feedbackReceipt, fetchItem, fetchQueue,
  identityGroups, isVanished, itemKey, mediaGate, nextRating, editionChips, partLabel, partLabelHtml, playlistQueue,
  queueCopy, queueKey, queueNext, ratingStars, ratingText, sameOrder,
  withPartLabel, warmItemDetail, WARM_ITEM_WINDOW_MS, ITEM_FRESH_MS,
  type DetailEntityRef, type DetailItem, type DetailJavdbPerformerLink, type DetailQueue, type ItemDetailActions,
  type ItemDetailHelpers, type ItemDetailProps, type MediaGate, type PlaylistPayload,
} from './item-detail';
import { ItemCoverCrop, ItemEditDialog, applySavedItem } from './item-edit';
import { t } from '../../i18n';
import { ActionSpinner } from '../components/action-spinner';

/* 低频子面板按需加载：打开普通作品播放时不拖进树形拖拽、AI 分析与补图提示等重型模块。 */
const libraryAiChunk = routeChunk(() => import('./library-ai-panel'), { priority: 'none' });
const objectOrderChunk = routeChunk(() => import('../components/object-order-dialog'), { priority: 'none' });
const reviewsChunk = routeChunk(() => import('../jav-detail/jav-detail-page'), { priority: 'none' });
const pickReviews = (module: typeof import('../jav-detail/jav-detail-page')) => module.Reviews;
const libraryCompletionChunk = routeChunk(() => import('../library-processing/library-completion-prompt'), { priority: 'none' });
const pickLibraryAI = (module: typeof import('./library-ai-panel')) => module.LibraryAIPanel;
const pickObjectOrder = (module: typeof import('../components/object-order-dialog')) => module.ObjectOrderDialog;
const pickLibraryCompletion = (module: typeof import('../library-processing/library-completion-prompt')) => module.LibraryCompletionPrompt;

/** 字形原样取壳那一份 `icon()`：骨架与遗留详情画的就是它，换成别的字形接管那一拍会跳。 */
const Glyph = ({ name }: { name: string }) => (
  <span className="contents" dangerouslySetInnerHTML={{ __html: icon(name) }} />
);
const Html = ({ html }: { html: string }) => <span className="contents" dangerouslySetInnerHTML={{ __html: html }} />;

/** 文件大小：没记下或记成 0 的写「大小未知」，同卡片上那一格。 */
const sizeText = (size: unknown) => (Number(size) > 0 ? fmtSize(Number(size)) : t('catalog:shared.unknownSize'));

export function ItemDetailPage(props: ItemDetailProps) {
  const { queue: ref, actions } = props;
  const [source, setSource] = useState(props.source);
  const [tab, setTab] = useState<RailTab>('details');
  const [needle, setNeedle] = useState('');
  const [removed, setRemoved] = useState<number[]>([]);
  const [inserted, setInserted] = useState<MediaItem[]>();
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const more = async () => {
    if (!source?.more || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const page = await source.more(controller.signal);
      if (controller.signal.aborted) return;
      setSource({ ...source, ...page });
      setInserted(rows => {
        if (!rows) return rows;
        const known = new Set([...rows, ...source.items].map(row => row.id));
        return [...rows, ...page.items.filter(row => !known.has(row.id))];
      });
      return page.items;
    } catch (error) {
      if (!controller.signal.aborted) actions.failure(t('catalog:organizer.loadMore'), error);
    } finally {
      pending.current = null;
      setLoading(false);
    }
  };
  const queueResult = useQuery({
    queryKey: ref ? queueKey(ref) : ['item-queue', 'none'],
    queryFn: ({ signal }) => fetchQueue(ref!, props.helpers, signal),
    enabled: !!ref,
  });
  const queue = ref ? queueResult.data || null : null;
  const preferredId = queue?.kind === 'editions' && ref?.fresh
    ? Number(localStorage.getItem('peach.edition.default.' + queue.seedId)) : null;
  const id = queue ? chooseItem(queue, preferredId && queue.items.some(row => row.id === preferredId && !row.disposal)
    ? preferredId : props.id) : ref ? null : props.id;
  const result = useQuery({
    queryKey: itemKey(id ?? 0),
    queryFn: ({ signal }) => fetchItem(id!, signal),
    enabled: id != null,
    // 换条时由舞台负责刷新，避免查询观察器在切换 key 时重复拉取刚预热的详情。
    staleTime: ITEM_FRESH_MS,
    refetchInterval: pendingRefetch,
  });
  usePendingWorkRefetch(result.data?.pending_work, itemKey(id ?? 0));
  if (!result.data || (ref && !queue)) {
    const error = result.error || queueResult.error;
    // 整页没取到：不在黑色舞台里画红色横条，弹层正中一句说明加重试（与番号、关注详情同一个）。
    if (error) return (
      <div data-stage-grid="" data-item-detail="">
        <div data-detail-failure="">
          <StageClose onClose={actions.close} />
          <DetailFailure detail={requestErrorMessage(error)} busy={result.isFetching || queueResult.isFetching}
            onRetry={() => { if (queueResult.error) void queueResult.refetch(); if (result.error) void result.refetch() }} />
        </div>
      </div>
    );
    return (
      <div data-stage-grid="" data-item-detail="">
        <div data-stage-media="" data-item-media="none">
          <StageClose onClose={actions.close} />
          <div data-item-placeholder="" />
        </div>
      </div>
    );
  }
  const item = withPartLabel(result.data, queue);
  const original = queue?.items ?? source?.items ?? [];
  const rows = (inserted ?? original).filter(row => !removed.includes(row.id) && (!row.medium || row.medium === 'video') && row.location !== 'online');
  if (!rows.some(row => row.id === item.id)) rows.unshift(asQueueItem(item));
  const list: DetailQueue = queue && !inserted ? { ...queue, items: rows }
    : { kind: 'filter', items: rows, title: source?.title || t('catalog:organizer.queue'), hasMore: !!source?.more };
  const add = (row: MediaItem, next: boolean) => {
    const updated = rows.filter(value => value.id !== row.id);
    updated.splice(next ? updated.findIndex(value => value.id === item.id) + 1 : updated.length, 0, row);
    setNeedle('');
    setInserted(updated);
    actions.toast(t('catalog:organizer.added'));
  };
  return <Detail key={item.id} {...props} item={item} queue={queue} list={list}
    session={{ tab, setTab, needle, setNeedle, add, loading, more: source?.more && !queue ? more : undefined,
      change: (id, trash) => setRemoved(ids => trash ? [...ids, id] : ids.filter(value => value !== id)) }} />;
}

interface Session {
  tab: RailTab; setTab(value: RailTab): void;
  needle: string; setNeedle(value: string): void;
  add(row: MediaItem, next: boolean): void;
  change(id: number, trash: boolean): void;
  more?: () => Promise<MediaItem[] | undefined>; loading: boolean;
}

function Detail(props: ItemDetailProps & { item: DetailItem; queue: DetailQueue | null; list: DetailQueue; session: Session }) {
  const { item, queue, actions, helpers, session, list } = props;
  const write = useDetailWrite(item, actions, list, session);
  const [search, setSearch] = useState(false);
  const [width, setWidth] = useState(() => localStorage.getItem('peach.rail.width') || '400px');
  const settings = appSettingsStore();
  useSyncExternalStore(settings.subscribe, settings.version);
  const mode = settings.value.afterPlayback;
  const setMode = (value: AfterPlayback) => { settings.value.afterPlayback = value; settings.save() };

  /* 画出来的是哪一条只报一次：写完换进来的是同一条的新对象，不能因此重推地址、重画顶栏。 */
  const presented = useRef(item);
  useLayoutEffect(() => { actions.present(presented.current, queue) }, [actions]);
  /* 播放列表记下续播位置：每打开一条报一次，失败不打扰（下次打开照旧从记下的那一条开始）。 */
  useEffect(() => {
    if (queue?.kind !== 'playlist') return;
    apiSend(PLAYLIST_URL, { action: 'progress', id: queue.playlistId, asset_id: item.id }).catch(() => {});
  }, []);

  const gate = isPlayerGuidePreview() ? '' : mediaGate(item, helpers.sourceOffline(String(item.root_id || item.location || '')));
  /* 播完按「播完之后」接：下一卷、队列下一条，或同一条从头再播。 */
  const prepared = useRef<number | null>(null);
  const prepareNext = (video: HTMLVideoElement) => {
    // 沿用详情请求的复用窗口，过早取数会在换条时再次刷新。
    if (video.paused || video.seeking || !Number.isFinite(video.duration)
        || video.duration <= 0 || (video.duration - video.currentTime) * 1000 > WARM_ITEM_WINDOW_MS) return;
    const mode = appSettingsStore().value.afterPlayback;
    if (mode === 'shuffle') return;
    const next = queueNext(list, item.id, mode);
    if (!next || next.id === item.id || prepared.current === next.id || next.location !== 'local'
        || next.cost === 'metered' || helpers.sourceOffline(String(next.root_id || next.location))) return;
    prepared.current = next.id;
    warmItemDetail(next.id);
    prefetchPlayerMemory(`item:${next.id}`);
    prefetchDetailStreamSource(next, true);
  };
  const continueQueue = async (video: HTMLVideoElement | null) => {
    const mode = appSettingsStore().value.afterPlayback;
    if (mode === 'stop') return;
    let next = queueNext(list, item.id, mode);
    if (!next && session.more && mode === 'next') {
      const rows = await session.more();
      if (!video?.isConnected || !rows) return;
      next = queueNext({ ...list, items: rows }, item.id, mode);
    }
    if (!next) return;
    if (next.id === item.id) {
      if (video) { video.currentTime = 0; void video.play()?.catch(() => {}) }
      return;
    }
    write.switchTo(next.id, true);
  };
  return (
    <div data-stage-grid="" data-item-detail="" data-rail-layout="" style={{ '--rail-width': width } as CSSProperties}
      onTimeUpdateCapture={event => {
        if (event.target instanceof HTMLVideoElement && event.target.closest('[data-item-media]')) prepareNext(event.target);
      }}>
      <MediaFrame item={item} gate={gate} helpers={helpers} actions={actions} versions={() => session.setTab('versions')}
        autoplay={props.queue?.autoplay} onEnded={continueQueue} />
      <PlaybackRail readOnly={write.readOnly} watchLater={props.grid.actions.watchLater} item={item} helpers={helpers} actions={actions} limit={props.relatedLimit}
        tab={session.tab} select={session.setTab} add={session.add} setWidth={setWidth} search={() => setSearch(true)}
        queue={<Queue queue={list} itemId={item.id} helpers={helpers} actions={actions} session={session} play={write.switchTo} />}
        footer={<>
          <label><AriaInput type="checkbox" checked={mode !== 'stop'} onChange={e => setMode(e.target.checked ? 'next' : 'stop')} />
            {t('catalog:organizer.autoPlay')}</label>
          <select aria-label={t('settings:playbackEnd.title')} value={mode} onChange={e => setMode(e.target.value as AfterPlayback)}>
            {AFTER_PLAYBACK_CHOICES.map(value => <option key={value} value={value}>{afterPlaybackLabel(value)}</option>)}
          </select>
        </>}>
        <Side showReviews={session.tab === 'details'} item={item} queue={queue} write={write} helpers={helpers} actions={actions} search={search} setSearch={setSearch} />
      </PlaybackRail>
    </div>
  );
}

/* ── 播放区 ── */

function MediaFrame({ item, gate, helpers, actions, autoplay, onEnded, versions }: {
  versions(): void;
  item: DetailItem; gate: MediaGate; helpers: ItemDetailHelpers; actions: ItemDetailActions;
  autoplay?: boolean; onEnded(video: HTMLVideoElement | null): void;
}) {
  /* 计费来源先挡一层说明，点了才拉流；没挂载与在线拦截的那两种不挂播放器。 */
  const [started, setStarted] = useState<'auto' | 'clicked' | ''>(gate ? '' : 'auto');
  const [unavailable, setUnavailable] = useState(false);
  /* 播放器挂在这块框里，`<video>` 由舞台建：Video.js 会把它包进自己的 div，从小窗展开回来时
     整个实例还要搬进来，那一截 DOM 不归 React。 */
  const frameRef = useRef<HTMLDivElement>(null);
  const mounting = useRef(item);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node || !started || unavailable) return;
    // Video.js 的媒体包装元素也会转发 ended。复用时这次转发可能已落在下一部的播放框里。
    const complete = (event: Event) => {
      if (event.target instanceof HTMLVideoElement) ended.current(event.target);
      else if (event.target === node) ended.current(node.querySelector('video'));
    };
    const missing = () => setUnavailable(true);
    node.addEventListener('peach-file-unavailable', missing);
    node.addEventListener('ended', complete, true);
    const unmount = actions.mountPlayer(node, mounting.current, null,
      started === 'clicked' ? { autoplay: true } : autoplay === undefined ? undefined : { autoplay });
    return () => {
      node.removeEventListener('peach-file-unavailable', missing);
      node.removeEventListener('ended', complete, true);
      unmount();
    };
  }, [actions, started, unavailable]);
  const badge = helpers.badgeHtml(item.location || '', item.cost || '', 'srcbig');
  return (
    <div ref={frameRef} data-stage-media="" data-item-media={gate || 'video'}>
      <StageClose onClose={actions.close} />
      <div data-player-toolbar="">
        <span data-player-stats-slot="" />
        <span data-player-net-slot="" />
      </div>
      {unavailable ? <div role="alert" data-item-gate="offline">
        <b>{t('catalog:detailGate.fileUnavailable')}</b>
        <span className="max-w-full wrap-anywhere">{item.name}</span>
        <span>{t('catalog:detailGate.checkPath')}</span>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="small" onClick={() => setUnavailable(false)}>{t('catalog:detailGate.refreshStatus')}</Button>
          {item.code ? <Button size="small" variant="secondary" onClick={versions}>{t('catalog:organizer.versions')}</Button> : null}
          <ButtonLink size="small" variant="secondary" href={CLEANUP_TOOL_PATHS['resource-sync']} target="_blank" rel="noopener">
            {t('cleanup:tools.resourceSync')}
          </ButtonLink>
        </div>
      </div> : gate === 'offline' ? <OfflineGate item={item} badge={badge} helpers={helpers} actions={actions} />
        : gate === 'disc' ? (
          <div role="status" data-item-gate="disc">
            <b>{t('catalog:detailGate.isoDisc')}</b>
            <span>{t('catalog:detailGate.isoHint')}</span>
            <ExternalPlayback key={item.id} id={item.id} networkOnly={item.network_playback_only} onOpened={() => actions.toast(t('catalog:detailGate.externalPlayerRequested'))} />
          </div>
        ) : gate === 'online' ? (
          <div id="onlineGate" role="status" data-item-gate="online">
            <Html html={badge} />
            <b>{t('catalog:shared.onlineVideo')}</b>
            <span>{t('catalog:detailGate.onlineUnresolved')}</span>
            <Button size="small" variant="secondary" id="openSavedFollow" onClick={actions.openSavedFollow}>{t('catalog:detailGate.openSavedFollow')}</Button>
          </div>
        ) : gate === 'metered' && !started ? (
          <AriaButton id="gate" type="button" data-item-gate="metered" onPress={() => setStarted('clicked')}>
            <Html html={badge} />
            <span>{t('catalog:detailGate.startStreaming', { size: sizeText(item.size) })}</span>
          </AriaButton>
        ) : null}
    </div>
  );
}

function OfflineGate({ item, badge, helpers, actions }: {
  item: DetailItem; badge: string; helpers: ItemDetailHelpers; actions: ItemDetailActions;
}) {
  const [checking, setChecking] = useState(false);
  const [still, setStill] = useState(false);
  const [problem, setProblem] = useState('');
  const source = String(item.root_id || item.location || '');
  const retry = async () => {
    setChecking(true);
    setProblem('');
    setStill(false);
    try {
      const online = await actions.checkSource(source);
      if (online === true) actions.reopen();
      else if (online === false) setStill(true);
      else setProblem(t('catalog:detailGate.sourceStatusUnknown'));
    } catch (error) {
      setProblem(requestErrorMessage(error));
    } finally {
      setChecking(false);
    }
  };
  return (
    <div id="offlineGate" role="status" data-item-gate="offline">
      <Html html={badge} />
      <b>{t('catalog:detailGate.directoryUnavailable')}</b>
      <span>{helpers.offlineReason(source)}</span>
      <Button size="small" variant="secondary" id="offlineRetry" leadingIcon={checking ? ActionSpinner : undefined}
        {...busyProps(checking)} onClick={() => { if (!checking) void retry() }}>
        {still ? t('catalog:detailGate.stillUnavailable') : t('catalog:detailGate.refreshStatus')}
      </Button>
      {problem ? <Note tone="error" className="w-full max-w-md" title={
        <span data-copy-key="catalog.detailGate.sourceStatusFailed">{t('catalog:detailGate.sourceStatusFailed')}</span>
      }>{problem}</Note> : null}
    </div>
  );
}

/* ── 队列 ── */

function Queue({ queue, itemId, helpers, actions, session, play }: {
  session: Session; play(id: number, autoplay: boolean): void;
  queue: DetailQueue; itemId: number; helpers: ItemDetailHelpers; actions: ItemDetailActions;
}) {
  const copy = queueCopy(queue);
  const query = session.needle.trim().toLowerCase();
  const matches = queue.items.filter(row => [row.code, row.name, row.catalog_title, row.performers?.join(' ')]
    .join(' ').toLowerCase().includes(query));
  const position = queue.items.findIndex(row => row.id === itemId) + 1;
  const [sorting, setSorting] = useState(false);
  const sortButton = useRef<HTMLButtonElement>(null);
  const closeSorting = () => {
    setSorting(false);
    requestAnimationFrame(() => sortButton.current?.focus({ preventScroll: true }));
  };
  const list = useRef<HTMLDivElement | null>(null);
  const reorder = usePlaylistReorder(queue, itemId, actions);
  const playlist = queue.kind === 'playlist';
  const drag = useSidebarReorder(list, queue.items.map(row => String(row.id)),
    keys => { void reorder.save(keys.map(Number)).catch(() => {}) }, () => {}, 'y', 'tab', [], 'row');
  const openSystemPlayer = () => {
    void apiSend<{ opened: boolean }>(`/api/local-playback?id=${itemId}&player=default`, {}, 'POST')
      .then(({ opened }) => {
        if (!opened) return;
        document.querySelector<HTMLVideoElement>('#stage video')?.pause();
        actions.toast(t('catalog:detailGate.externalPlayerRequested'));
      })
      .catch(error => actions.failure(t('catalog:externalPlayback.openInPlayer'), error));
  };
  const saveMix = useSaveMix(queue, actions);
  const head = queue.kind === 'mix'
    ? <button type="button" data-save-mix="" title={t('catalog:detailQueue.saveAsPlaylist')} aria-label={t('catalog:detailQueue.saveAsPlaylist')} onClick={saveMix}
      dangerouslySetInnerHTML={{ __html: icon('playlist') }} />
    : queue.kind === 'playlist'
      ? <button ref={sortButton} type="button" data-edit-playlist="" title={t('catalog:detailQueue.editPlaylist')} aria-label={t('catalog:detailQueue.editPlaylist')}
        onClick={() => setSorting(true)}
        dangerouslySetInnerHTML={{ __html: icon('playlist') }} />
      : null;
  return (
    <MixQueue kind={queue.kind} title={queue.kind === 'filter' && !queue.filterId ? queue.title : copy.title}
      summary={`${position} / ${queue.items.length}${session.more ? '+' : ''}`}
      onClose={actions.close} actions={<>{head}
        <button type="button" title={t('catalog:externalPlayback.openInPlayer')} aria-label={t('catalog:externalPlayback.openInPlayer')} onClick={openSystemPlayer}><Glyph name="play" /></button>
      </>} listRef={list} beforeList={<AriaInput type="search" data-rail-search="" aria-label={t('catalog:organizer.filterQueue')}
        placeholder={t('catalog:organizer.filterQueue')} value={session.needle} onChange={event => session.setNeedle(event.target.value)} />}
      listProps={{
        onScroll: event => {
          const box = event.currentTarget;
          if (box.scrollTop + box.clientHeight >= box.scrollHeight && !query && !session.loading) void session.more?.();
        },
        ...(playlist && !query ? { 'data-navigation-order': 'playlist-queue', 'data-navigation-axis': 'y', 'data-drop-on-row': '',
          'data-reordering': drag.picked ? '' : undefined, onClickCapture: drag.clickCapture } : {}),
      }}>
      {!matches.length && <p className="p-3 text-sm">{t('catalog:organizer.queueEmpty')}</p>}
      {matches.map((row, number) => {
        // 版本字样放第二行、拆成几枚，第一行整行留给番号与标题；第二行接着是署名，写法同「接着看」卡。
        const chips = queue.kind === 'editions' ? editionChips(row).map((chip) => (
          <i key={chip.text} className={cx('javedition', chip.edition ? EDITION_TONE[row.edition ?? ''] || 'censored' : 'censored')}
            data-queue-edition="">{chip.text}</i>)) : [];
        if (Number(row.height) >= 2160 && !chips.some(chip => chip.key === '4K')) chips.push(<i key="4K" data-queue-edition="">4K</i>);
        const named = javTitleParts(row);
        const heading = named.code ? [named.code, named.title].filter(Boolean).join(' ') : '';
        const performer = (row.performers || [])[0];
        // 署名的取法同 `mixLabel`：JAV 先取女优，其余先取创作者，再退回女优。
        const credit = row.is_jav && performer ? entityDisplayName('performer', performer)
          : row.creator ? entityDisplayName('creator', row.creator) : performer ? entityDisplayName('performer', performer) : '';
        const part = queue.kind === 'parts' || (queue.kind === 'editions' && row.part_label) ? partLabel(row) : '';
        // 已消失的条目照旧列在播放列表里、能移出，但文件不在盘上，这一行不能点开去播放。
        const gone = queue.kind === 'playlist' && isVanished(row);
        const open = () => { if (row.id !== itemId) play(row.id, true) };
        const remove = () => reorder.remove(row.id);
        const operations: WorkContextOperation[] = [];
        if (!gone) operations.push({ id: 'open', label: t('catalog:mediaActions.open'), icon: OpenDetailsIcon, run: open });
        if (queue.kind === 'playlist') operations.push({ id: 'remove', label: t('catalog:detailQueue.removeFromPlaylist'),
          icon: RiSubtractLine, run: remove });
        const key = String(row.id);
        const bindings = drag.bindings(key, '[data-mix-item]');
        const nudge = drag.nudge(key);
        return (
          <MixQueueRow key={row.id} current={row.id === itemId} data-queue-item={row.id}
            aria-keyshortcuts={playlist && !query ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
            row={playlist && !query ? {
              'data-queue-row': row.id, 'data-tab': key, 'aria-label': helpers.displayName(row),
              'data-dragging': drag.picked?.key === key ? '' : undefined,
              style: { '--sidebar-nudge': `${nudge.distance}px`, '--sidebar-delay': `${nudge.delay}ms` } as CSSProperties,
              ...bindings,
              onPointerDown: event => {
                if (event.pointerType === 'mouse' || (event.target as Element).closest('[data-queue-grip]')) bindings.onPointerDown(event);
              },
            } : { 'data-queue-row': row.id }}
            disabled={gone} title={gone ? t('catalog:detailQueue.fileGone') : undefined}
            {...(gone ? { 'data-queue-vanished': '' } : {})}
            onClick={gone ? undefined : open} contextOperations={operations}
            data-order={String(number + 1).padStart(2, '0')}
            pic={<><Html html={queueThumbHtml(row, helpers.javImage())} />
              {row.leave_ratio ? <progress value={row.leave_ratio} max={1} /> : null}<i className="mono" data-mix-item-duration="">{fmtDur(row.duration)}</i></>}

            after={queue.kind === 'playlist' ? (
              <span data-queue-edit="">
                <i data-queue-grip="" aria-hidden="true"><Glyph name="grip-vertical" /></i>
                <button type="button" data-queue-remove={row.id} title={t('catalog:detailQueue.removeFromPlaylist')} aria-label={t('catalog:detailQueue.removeFromPlaylist')}
                  onClick={remove}><Glyph name="x" /></button>
              </span>
            ) : null}>
            {/* 有番号时第一行是「番号 标题」、从尾部省略，番号总是完整；没有番号的文件名照旧从中间省略。 */}
            <span data-queue-head="">{heading
              ? <b className="text-body-medium" data-queue-title="" title={heading}>{heading}</b>
              : <b className="text-body-medium" data-middle-truncate="">{helpers.displayName(row)}</b>}</span>
            <span data-queue-meta="">
              {chips}
              {part ? <i className="javedition censored" data-queue-edition="">{part}</i> : null}
              {gone ? <span data-truncate-end="">{t('catalog:detailQueue.gone')}</span>
                : credit ? <span data-queue-who=""><WhoLabel name={credit} /></span>
                  : part ? null : <span data-truncate-end="">{mixLabel(row, helpers.tagLabel)}</span>}
            </span>
          </MixQueueRow>
        );
      })}
      {session.more && <Button size="small" variant="ghost" disabled={session.loading} onClick={() => void session.more?.()}>{t('catalog:organizer.loadMore')}</Button>}
      {playlist ? <><NavigationDropLine reorder={drag} /><VisuallyHidden role="status" aria-live="polite">{drag.announcement}</VisuallyHidden></> : null}
      {sorting && queue.kind === 'playlist' ? <DeferredComponent chunk={objectOrderChunk} pick={pickObjectOrder} props={{
        dropOnRow: true,
        title: t('catalog:playlistOrder.dialogTitle', { name: queue.title }),
        items: queue.items.map(row => ({ id: String(row.id), name: helpers.displayName(row) })),
        save: (keys: string[]) => reorder.save(keys.map(Number)),
        close: closeSorting,
      }} /> : null}
    </MixQueue>
  );
}

/** 保存 Mix：壳弹表单（舞台是原生模态，弹层要进同一层），确认时由这里写库。 */
function useSaveMix(queue: DetailQueue, actions: ItemDetailActions) {
  const save = useMutation({
    mutationFn: (name: string) => apiSend<{ playlist: PlaylistPayload }>(PLAYLIST_URL, {
      action: 'create', name, asset_ids: queue.items.map((row) => row.id), source_kind: 'mix', source_seed_asset_id: queue.seedId,
    }).then((result) => result.playlist),
  });
  return () => actions.saveMix({ title: queue.title, count: queue.items.length, save: (name) => save.mutateAsync(name) });
}

/** 播放列表的排序与移出。两者写完都把服务端回的整份列表换进队列缓存，行原地重排，不重挂舞台；
 *  移出的正是这一条时才经壳换到下一条，列表被移空就回列表页。撤销拿的是动作之前那一份完整顺序，
 *  所以一次拖动无论跨多少行都只需按一次撤销。 */
function usePlaylistReorder(queue: DetailQueue, itemId: number, actions: ItemDetailActions) {
  const key = queueKey({ kind: 'playlist', playlistId: queue.playlistId });
  const apply = (playlist: PlaylistPayload) => {
    queryClient.setQueryData(key, playlistQueue(playlist));
    return playlist;
  };
  const write = (body: Record<string, unknown>) =>
    apiSend<{ playlist: PlaylistPayload }>(PLAYLIST_URL, { id: queue.playlistId, ...body }).then((result) => result.playlist);
  const reorder = useMutation({
    mutationFn: (ids: number[]) => write({ action: 'reorder', asset_ids: ids }),
    onSuccess: (playlist, _ids) => { apply(playlist) },
    onError: (error) => actions.failure(t('catalog:playlistOrder.reorder'), error),
  });
  const ids = queue.items.map((row) => row.id);
  const save = async (next: number[]) => {
    if (sameOrder(next, ids)) return;
    await reorder.mutateAsync(next);
    actions.toast(t('catalog:playlistOrder.reordered'), { undo: async () => { apply(await write({ action: 'reorder', asset_ids: ids })) } });
  };
  return {
    save,
    remove: (assetId: number) => {
      const before = ids;
      void confirmModal({
        title: t('catalog:detailQueue.removeFromPlaylist'), body: t('catalog:detailQueue.removeConfirmBody'), confirmLabel: t('catalog:detailQueue.removeFromPlaylist'),
        onConfirm: async () => {
          const playlist = await write({ action: 'remove', asset_id: assetId });
          /* 撤销要把它放回它那一位：`add` 只会补在末尾，所以补完再按移出之前那份顺序排一次。
             列表被这一下清空时它已经不在页面上，撤销后带回列表页而不是空队列。 */
          actions.toast(t('catalog:detailQueue.removedFromPlaylist'), {
            undo: async () => {
              await write({ action: 'add', asset_ids: [assetId] });
              const restored = apply(await write({ action: 'reorder', asset_ids: before }));
              if (!playlist.items.length || assetId === itemId) {
                actions.openQueueItem({ kind: 'playlist', playlistId: restored.id }, itemId, false);
              }
            },
          });
          if (!playlist.items.length) { actions.openPlaylists(); return }
          apply(playlist);
          if (assetId === itemId) {
            actions.openQueueItem({ kind: 'playlist', playlistId: playlist.id }, playlist.current_asset_id || playlist.items[0]!.id, false);
          }
        },
      });
    },
  };
}

/* ── 侧栏 ── */

const CAST_SINGLE_ROW_MAX = 5;
const CAST_SINGLE_ROW_OVERFLOW = 4;

function Side({ item, queue, write, helpers, actions, search, setSearch, showReviews }: {
  showReviews: boolean;
  search: boolean; setSearch(value: boolean): void;
  item: DetailItem; queue: DetailQueue | null; write: DetailWrite; helpers: ItemDetailHelpers; actions: ItemDetailActions;
}) {
  const online = item.location === 'online';
  const [preferred, setPreferred] = useState(() => Number(localStorage.getItem('peach.edition.default.' + queue?.seedId)));
  const [locating, setLocating] = useState(false);
  const readOnly = write.readOnly;
  const showExternal = (item.medium || 'video') === 'video' && !online && !String(item.name || '').toLowerCase().endsWith('.iso');
  const hasJavdb = Boolean(item.javdb_links?.work || item.javdb_links?.performers?.length);
  const missingPreviews = missingPreviewIds([item], helpers.javImage());
  return (
    <div data-stage-side="" data-item-side="">
      <div data-stage-side-content="">
        <ItemHeader item={item} queue={queue} write={write} helpers={helpers} actions={actions} />
        <SideCover item={item} />
        {online ? null : <span data-title-state="" aria-live="polite">{write.sourceState}</span>}
        <PendingWork work={item.pending_work} />
        <div className="mono" data-stage-meta="" data-reveal-line="">
          {item.width && item.height
            ? <span data-spec-item=""><Glyph name="monitor" /><span>{item.width}×{item.height}</span></span>
            : null}
          <span data-spec-item=""><Glyph name="hard-drive" /><span>{sizeText(item.size)}</span></span>
          {item.release_date ? <span data-spec-item=""><Glyph name="calendar" /><span>{item.release_date}</span></span> : null}
          {item.region_label ? (
            <button type="button" data-spec-item="" data-open-region={item.region || ''}
              title={t('catalog:detailSpecs.openRegion')}
              onClick={() => actions.openRegion(item.region || '')}>
              <Glyph name="globe" /><span>{item.region_settled ? codedText(item, 'region_label') : t('catalog:detailSpecs.regionInferred', { region: codedText(item, 'region_label') })}</span>
            </button>
          ) : null}
        </div>
        <Rating item={item} write={write} />
        <div className="inline-grid w-full grid-cols-3 gap-2">
          {(['like', 'later', 'seen'] as const).map((kind, index) => {
            const active = Boolean(kind === 'like' ? item.liked : kind === 'later' ? item.watch_later : item.feedback === 'seen');
            const shortcut = ['L', 'W', 'S'][index];
            return <Button key={kind} size="small" variant={active ? 'primary' : 'secondary'}
              aria-pressed={active} aria-keyshortcuts={shortcut} title={shortcut} disabled={readOnly || write.busy.has(kind)}
              onClick={() => write.mark(kind)}>{t('catalog:organizer.' + kind)}</Button>;
          })}
        </div>
        {write.permissionError ? <Note tone="warning">{t('catalog:organizer.failedPermission')} · {write.permissionError.message}</Note>
          : readOnly && write.permissionReady ? <Note tone="neutral">{t('catalog:organizer.readonly')}</Note> : null}
        <div className="flex flex-wrap gap-2">
          {([-1, 1] as const).map(step => {
            const id = write.neighbor(step);
            return id ? <Button key={step} size="small" variant="secondary" aria-keyshortcuts={step < 0 ? 'P' : 'N'}
              onClick={() => write.switchTo(id, true)}>{t(step < 0 ? 'catalog:organizer.prev' : 'catalog:organizer.next')}</Button> : null;
          })}
          {item.code ? <Button className="flex-1" size="small" aria-keyshortcuts="R" onClick={() => setSearch(true)}>
            {t('catalog:organizer.find')}</Button> : null}
        </div>
        {queue?.kind === 'editions' && <Button size="small" variant="secondary" aria-pressed={preferred === item.id}
          onClick={() => {
            localStorage.setItem('peach.edition.default.' + queue.seedId, String(item.id));
            setPreferred(item.id);
          }}>{preferred === item.id ? '✓ ' : ''}{t('catalog:organizer.default')}</Button>}
        <details className="rounded-xl border border-separator-border p-3 text-xs text-text-secondary">
          <summary aria-keyshortcuts="?" className="cursor-pointer">{t('catalog:organizer.keys')} · ?</summary>
          <p className="mt-3 leading-relaxed">{t('catalog:organizer.help')}</p>
          <p className="my-2 break-all">{String(item.path || item.name || '')}</p>
          <p>{[item.vcodec, item.acodec, item.fps && String(item.fps) + ' fps',
            item.size && item.duration ? t('catalog:organizer.estimated') + ' ' + (item.size * 8 / item.duration / 1e6).toFixed(2) + ' Mbps' : null,
          ].filter(Boolean).join(' · ')}</p>
          <label className="mt-3 flex flex-wrap items-center justify-between gap-2">{t('catalog:organizer.after')}
            <select className="rounded-lg bg-background-secondary-default p-2" value={write.after}
              onChange={e => { localStorage.setItem('peach.trash.after', e.target.value); write.setAfter(e.target.value) }}>
              {['back', 'play', 'pause'].map(key => <option key={key} value={key}>{t('catalog:organizer.' + key)}</option>)}
            </select>
          </label>
        </details>
        {search && <CloudDownloadDialog provider="xunlei" close={() => setSearch(false)} receipt={message => actions.toast(message)}
          prefill={{ code: String(item.code), title: item.title, local: [item.width && item.height ? item.width + '×' + item.height : '', sizeText(item.size), item.name].filter(Boolean).join(' · ') }} />}
        {!online || hasJavdb ? (
          <div data-item-primary-actions="">
            {showExternal
              ? <ExternalPlayback key={item.id} id={item.id} networkOnly={item.network_playback_only} onOpened={() => actions.toast(t('catalog:detailGate.externalPlayerRequested'))} />
              : null}
            {!online && <Button variant="secondary" size="small" disabled={locating} onClick={async () => {
              setLocating(true);
              try { write.setSourceState(await actions.reveal(item.id)) }
              finally { setLocating(false) }
            }}>
              <Glyph name="folder-open" />{t(locating ? 'catalog:detailSource.locating' : 'catalog:detailSource.folder')}
            </Button>}
            <JavdbLinks item={item} />
          </div>
        ) : null}
        <Identity item={item} helpers={helpers} actions={actions} />
        <Tags item={item} helpers={helpers} actions={actions} />
        <DeferredComponent chunk={libraryCompletionChunk} pick={pickLibraryCompletion} when={missingPreviews.length > 0}
          props={{ assetIds: missingPreviews, onComplete: () => { void queryClient.invalidateQueries({ queryKey: itemKey(item.id) }) } }} />
        {showReviews && item.is_jav && item.code ? <DeferredComponent key={item.code} chunk={reviewsChunk} pick={pickReviews}
          props={{ code: item.code, released: item.release_date ?? undefined, defaultOpen: true }} /> : null}
      </div>
    </div>
  );
}

/** 右侧信息栏里的封面缩略图：复用首页卡片封面缓存，点击在顶层弹窗中放大查看高清原图。 */
function SideCover({ item }: { item: DetailItem }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const hasCover = Boolean(item.has_cover && (item.cover_key || item.code));
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  if (!hasCover) return null;
  const thumbSrc = cardCoverUrl(item);
  const fullSrc = coverUrl(item, true);
  const alt = t('catalog:catalogPicture.coverAlt', { code: item.code || item.title || '' });
  return (
    <div className="my-1 flex items-start">
      <button type="button" onClick={() => setOpen(true)} title={t('catalog:shared.cover')} aria-label={alt}
        className="group relative overflow-hidden rounded-lg border border-white/10 bg-black/30 transition hover:border-white/30 focus-visible:outline-2 focus-visible:outline-white/60 cursor-zoom-in">
        <img src={thumbSrc} alt={alt} className="block h-36 w-auto max-w-64 object-cover transition duration-200 group-hover:scale-105" />
      </button>
      {open ? createPortal(
        <dialog ref={dialogRef} aria-label={alt} onClose={() => setOpen(false)}
          onCancel={event => { event.preventDefault(); setOpen(false) }}
          onClick={event => { if (event.target === dialogRef.current) setOpen(false) }}
          className="m-0 h-dvh w-screen max-h-none max-w-none bg-black/85 p-6 backdrop:bg-black/80 cursor-zoom-out">
          <div className="flex size-full items-center justify-center" onClick={() => setOpen(false)}>
            <img src={fullSrc} alt={alt} onClick={event => event.stopPropagation()}
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl cursor-default" />
          </div>
        </dialog>,
        document.body,
      ) : null}
    </div>
  );
}

/** 标题与右上角低频管理菜单：编辑、AI、裁剪封面、文件操作收口到「更多操作」。 */
function ItemHeader({ item, queue, write, helpers, actions }: {
  item: DetailItem; queue: DetailQueue | null; write: DetailWrite; helpers: ItemDetailHelpers; actions: ItemDetailActions;
}) {
  const html = helpers.badgeHtml(item.location || '', item.cost || '', 'srcbig') + helpers.titleHtml(item) + partLabelHtml(item, queue);
  const { text, expanded, foldable, toggle } = useFoldedTitle(String(item.title || item.name || ''));
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [sourceBusy, setSourceBusy] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const online = item.location === 'online';
  const canCrop = Boolean(item.has_cover && (item.cover_key || item.code));
  const canAI = !item.disposal && (item.medium || 'video') === 'video';
  const disposeLabel = t(item.disposal === 'trash' ? 'catalog:mediaActions.restore' : 'catalog:shared.moveToTrash');

  const runReveal = async () => {
    if (sourceBusy) return;
    setMenuOpen(false);
    setSourceBusy('reveal');
    write.setSourceState('');
    write.setSourceState(await actions.reveal(item.id));
    setSourceBusy('');
  };
  const runSync = async () => {
    if (sourceBusy) return;
    setMenuOpen(false);
    setSourceBusy('sync');
    write.setSourceState(t('catalog:detailSource.checkingDirectory'));
    const result = await actions.sync(item.id);
    write.setSourceState(result.text);
    setSourceBusy('');
    if (result.removed.includes(item.id)) actions.close();
  };
  const runRecollect = async () => {
    if (sourceBusy) return;
    setMenuOpen(false);
    setSourceBusy('recollect');
    write.setSourceState('');
    try {
      const state = await apiSend<{ recheck?: boolean }>(LIBRARY_PROCESSING_URL,
        { stage: 'metadata', asset_ids: [item.id], recheck: true });
      write.setSourceState(t(state.recheck ? 'catalog:detailSource.recollectStarted' : 'catalog:detailSource.recollectBusy'));
    } catch (error) {
      write.setSourceState(requestErrorMessage(error));
    }
    setSourceBusy('');
  };

  return (
    <div data-item-title="" data-item-header="">
      <div data-stage-title="" data-title-line="" data-reveal-line="">
        <span ref={text} data-detail-title="" data-expanded={expanded ? '' : undefined}
          data-foldable={foldable ? '' : undefined}
          onClick={() => { if (foldable && !String(getSelection() || '')) toggle() }}
          dangerouslySetInnerHTML={{ __html: html }} />
        <span data-header-controls="">
          {foldable ? (
            <button type="button" data-title-fold="" aria-expanded={expanded}
              aria-label={t(expanded ? 'catalog:titleFold.collapse' : 'catalog:titleFold.expand')}
              title={t(expanded ? 'catalog:titleFold.collapse' : 'catalog:titleFold.expandFull')} onClick={toggle}>
              <CollapseChevron />
            </button>
          ) : null}
          <button type="button" disabled={write.readOnly} data-item-delete="" data-fb="dispose" aria-label={disposeLabel}
            aria-keyshortcuts={item.disposal === 'trash' ? undefined : 'Delete'}
            title={item.disposal === 'trash' ? disposeLabel : `${disposeLabel} (Delete)`}
            {...write.busyAttrs('dispose')}
            onClick={event => void write.dispose(item.disposal !== 'trash', event.currentTarget)}>
            <Glyph name={item.disposal === 'trash' ? 'rotate-ccw' : 'trash'} />
          </button>
          <button ref={triggerRef} type="button" data-item-more-trigger="" aria-haspopup="menu" aria-expanded={menuOpen}
            aria-label={t('catalog:detailJavdb.moreActions')} title={t('catalog:detailJavdb.moreActions')}
            onClick={() => setMenuOpen((open) => !open)}>
            {sourceBusy ? <ActionSpinner label={t('catalog:detailSource.locating')} /> : <RiMoreFill aria-hidden="true" />}
          </button>
        </span>
      </div>
      <Popover triggerRef={triggerRef} isOpen={menuOpen} onOpenChange={setMenuOpen} placement="bottom end" offset={4}
        className={cx(MENU_POPOVER_SURFACE, 'peach-react w-52 overflow-hidden p-1')}>
        <MenuDialog aria-label={t('catalog:detailJavdb.moreActions')} className="flex flex-col gap-0.5 outline-none" data-item-more-menu="">
          <button type="button" data-item-edit-open="" className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
            onClick={() => { setMenuOpen(false); setEditOpen(true) }}>
            <span data-menu-glyph=""><Glyph name="pencil" /></span>
            <span>{t('catalog:itemEdit.open')}</span>
          </button>
          {canAI ? (
            <button type="button" data-item-ai-open="" className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
              onClick={() => { setMenuOpen(false); setAiOpen(true) }}>
              <span data-menu-glyph=""><Glyph name="bot-orb" /></span>
              <span>{t('catalog:aiLibrary.title')}</span>
            </button>
          ) : null}
          {canCrop ? (
            <button type="button" data-item-crop-open="" className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
              onClick={() => { setMenuOpen(false); setCropOpen(true) }}>
              <span data-menu-glyph=""><Glyph name="crop" /></span>
              <span>{t('catalog:coverCrop.title')}</span>
            </button>
          ) : null}
          {!online ? (
            <>
              <div className="my-1 border-t border-separator-border" role="separator" />
              <button type="button" data-reveal={item.id} className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
                onClick={() => void runReveal()}>
                <span data-menu-glyph=""><Glyph name="folder-open" /></span>
                <span>{t('catalog:detailSource.reveal')}</span>
              </button>
              <button type="button" data-sync={item.id} className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
                onClick={() => void runSync()}>
                <span data-menu-glyph=""><Glyph name="folder-sync" /></span>
                <span>{t('catalog:detailSource.syncDeletions')}</span>
              </button>
              {item.code ? (
                <button type="button" data-recollect={item.id} className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
                  onClick={() => void runRecollect()}>
                  <span data-menu-glyph=""><Glyph name="refresh-cw" /></span>
                  <span>{t('catalog:detailSource.recollect')}</span>
                </button>
              ) : null}
            </>
          ) : null}
        </MenuDialog>
      </Popover>
      {editOpen ? (
        <ItemEditDialog item={item} helpers={helpers} close={() => setEditOpen(false)} onSaved={(saved) => {
          applySavedItem(saved);
          actions.toast(t('catalog:itemEdit.saved'));
        }} />
      ) : null}
      {canAI && aiOpen ? (
        <DeferredComponent key={item.id} chunk={libraryAiChunk} pick={pickLibraryAI} props={{
          id: item.id, code: item.code, cover: coverUrl(item, 2),
          open: aiOpen, onOpenChange: setAiOpen,
          onSaved: () => { void queryClient.invalidateQueries({ queryKey: itemKey(item.id) }) },
        }} />
      ) : null}
      {canCrop ? <ItemCoverCrop item={item} open={cropOpen} onOpenChange={setCropOpen} /> : null}
    </div>
  );
}

/* 评分：右侧栏保留的唯一互动控件。 */
function Rating({ item, write }: { item: DetailItem; write: DetailWrite }) {
  const on = ratingStars(item.rating);
  return (
    <div id="detailRating" role="group" data-item-rating="" aria-label={t('catalog:shared.rating')} data-value={clampRating(item.rating)}>
      <RatingStars value={on} onRate={write.readOnly ? undefined : star => write.rate(star)}
        busyStar={[1, 2, 3, 4, 5].find(star => write.busy.has(`rate:${star}`))}
        busyAttrs={star => write.busyAttrs(`rate:${star}`)} />
      <span data-rating-value="" aria-live="polite">{ratingText(item.rating)}</span>
    </div>
  );
}

/* 播放页 JavDB 单行入口：左侧是作品按钮，右侧单女优直出、多人收进浮层，永远只占一行。 */
function JavdbLinks({ item }: { item: DetailItem }) {
  useEntityNames();
  const links = item.javdb_links;
  const work = links?.work || null;
  const performers = links?.performers || [];
  if (!work && !performers.length) return null;
  const workText = work?.code || t('catalog:detailJavdb.workFallback');
  const workLabel = work
    ? t(work.fallback ? 'catalog:detailJavdb.searchWork' : 'catalog:detailJavdb.openWork', { code: workText })
    : '';
  const single = performers.length === 1 ? performers[0]! : null;
  const singleName = single ? entityDisplayName('performer', single.name, single.id) : '';
  const singleLabel = single
    ? t(single.fallback ? 'catalog:detailJavdb.searchPerformer' : 'catalog:detailJavdb.openPerformer', { name: singleName })
    : '';
  return (
    <div data-item-javdb="" aria-label={t('catalog:detailJavdb.label')}>
      {work ? (
        <a data-button-link="" data-javdb-link="work" data-javdb-fallback={work.fallback ? '' : undefined}
          href={work.url} target="_blank" rel="noopener noreferrer" title={workLabel} aria-label={workLabel}>
          <span data-javdb-brand="" aria-hidden="true"><BrandGlyph name="mark-javdb" /></span>
          <span data-javdb-link-text="" className="mono">{workText}</span>
          <RiExternalLinkLine aria-hidden="true" />
        </a>
      ) : null}
      {single ? (
        <a data-button-link="" data-javdb-link="performer" data-javdb-fallback={single.fallback ? '' : undefined}
          href={single.url} target="_blank" rel="noopener noreferrer" title={singleLabel} aria-label={singleLabel}>
          {!work ? <span data-javdb-brand="" aria-hidden="true"><BrandGlyph name="mark-javdb" /></span> : null}
          <span data-javdb-link-text="">{singleName}</span>
          <RiExternalLinkLine aria-hidden="true" />
        </a>
      ) : performers.length > 1 ? (
        <JavdbPerformersPopover performers={performers} refs={item.entity_refs?.performer || []} showBrand={!work} />
      ) : null}
    </div>
  );
}

function JavdbPerformersPopover({ performers, refs, showBrand }: {
  performers: DetailJavdbPerformerLink[]; refs: DetailEntityRef[]; showBrand: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const refMap = useMemo(() => {
    const byId = new Map<number, DetailEntityRef>();
    const byName = new Map<string, DetailEntityRef>();
    for (const ref of refs) {
      if (ref.id != null) byId.set(ref.id, ref);
      byName.set(ref.name, ref);
    }
    return { byId, byName };
  }, [refs]);
  const triggerText = t('catalog:detailJavdb.performersCount', { count: performers.length });
  return (
    <>
      <button ref={triggerRef} type="button" data-javdb-performers-trigger=""
        aria-haspopup="dialog" aria-expanded={open}
        aria-label={t('catalog:detailJavdb.performersMenu')}
        onClick={() => setOpen((now) => !now)}>
        {showBrand ? <span data-javdb-brand="" aria-hidden="true"><BrandGlyph name="mark-javdb" /></span> : null}
        <span data-javdb-link-text="">{triggerText}</span>
        <RiArrowDownSLine aria-hidden="true" />
      </button>
      <Popover triggerRef={triggerRef} isOpen={open} onOpenChange={setOpen} placement="bottom end" offset={6}
        className={cx(MENU_POPOVER_SURFACE, 'peach-react w-68 overflow-hidden p-0')}>
        <MenuDialog aria-label={t('catalog:detailJavdb.performersMenu')} className="py-1.5 outline-none" data-javdb-performers-popover="">
          <FilterMenuScroll>
            <ul className="flex flex-col gap-0.5 px-1">
              {performers.map((person) => {
                const displayName = entityDisplayName('performer', person.name, person.id);
                const label = t(person.fallback ? 'catalog:detailJavdb.searchPerformer' : 'catalog:detailJavdb.openPerformer',
                  { name: displayName });
                const face = (person.id != null ? refMap.byId.get(person.id) : undefined) || refMap.byName.get(person.name);
                return (
                  <li key={`${person.id ?? 'flat'}:${person.name}`}>
                    <a data-button-link="" data-javdb-popover-link="" href={person.url}
                      target="_blank" rel="noopener noreferrer" title={label} aria-label={label}
                      className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full')}
                      onClick={() => setOpen(false)}>
                      <ColumnFilterAvatar person={face ? { ...face, name: displayName } : { id: person.id, name: displayName }} />
                      <span className="min-w-0 flex-1 truncate">{displayName}</span>
                      <RiExternalLinkLine className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </FilterMenuScroll>
        </MenuDialog>
      </Popover>
    </>
  );
}

/* 身份区：女优严格单行显示，超出人数收进浮层；厂牌、片商、创作者与系列用紧凑芯片排列。 */
function Identity({ item, actions }: { item: DetailItem; helpers: ItemDetailHelpers; actions: ItemDetailActions }) {
  useEntityNames();
  const groups = useMemo(() => identityGroups(item), [item]);
  const hasOverflow = groups.cast.length > CAST_SINGLE_ROW_MAX;
  const visibleCast = hasOverflow ? groups.cast.slice(0, CAST_SINGLE_ROW_OVERFLOW) : groups.cast;
  const overflow = groups.cast.length - visibleCast.length;

  const openEntity = (kind: string, person: DetailEntityRef) => {
    if (!person.id) return;
    registerEntityLink(kind, person.name, person.id);
    actions.openEntity(kind, person.name);
  };

  const chip = (kind: 'studio' | 'creator' | 'series', person: DetailEntityRef, keyPrefix: string) => {
    const displayName = kind === 'series' ? person.name : entityDisplayName(kind, person.name, person.id);
    const leading = kind === 'studio'
      ? (person.has_logo
        ? <span data-meta-chip-logo=""><ImageWithFallback src={logoUrl(person.name, 'icon', person.logo_version)} alt="" width={36} height={36} loading="lazy" decoding="async" /></span>
        : <span data-meta-chip-icon=""><Glyph name="clapperboard" /></span>)
      : kind === 'series'
        ? <span data-meta-chip-icon=""><Glyph name="tags" /></span>
        : <span data-meta-chip-icon=""><Glyph name="user-round" /></span>;
    const inner = <>
      {leading}
      <span data-meta-chip-text="">{displayName}</span>
      {person.user_created ? <UserCreatedChip className="ms-1" /> : null}
    </>;
    return person.id ? (
      <button key={`${keyPrefix}:${person.name}`} type="button" data-meta-chip={kind}
        data-entity-kind={kind} data-entity-name={person.name} title={displayName}
        onClick={() => openEntity(kind, person)}>{inner}</button>
    ) : (
      <span key={`${keyPrefix}:${person.name}`} data-meta-chip={kind} title={displayName}>{inner}</span>
    );
  };

  const studioChips = [
    ...groups.studios.map((ref) => chip('studio', ref, 'studio')),
    ...groups.makers.map((ref) => chip('studio', ref, 'maker')),
  ];
  const creatorChips = groups.creators.map((ref) => chip('creator', ref, 'creator'));
  const seriesChips = groups.series.map((ref) => chip('series', ref, 'series'));
  const metaRows: { key: string; label: string; nodes: ReactNode[] }[] = [];
  if (studioChips.length) metaRows.push({ key: 'studio', label: t('catalog:shared.label'), nodes: studioChips });
  if (creatorChips.length) metaRows.push({ key: 'creator', label: t('catalog:shared.sellers'), nodes: creatorChips });
  if (seriesChips.length) metaRows.push({ key: 'series', label: t('shell:shared.series'), nodes: seriesChips });

  return (
    <div data-item-identity="">
      {groups.unowned ? (
        <section data-id-group="unowned">
          <h5 data-id-label="">{t('catalog:detailCredit.title')}</h5>
          <div data-id-row="">
            <button type="button" data-id-cell="unowned" data-open-unowned="" title={t('catalog:detailCredit.openUncredited')}
              onClick={actions.openUnowned}>
              <span data-id-face=""><Glyph name="user-round" /></span><span data-id-name="">{t('catalog:shared.uncredited')}</span>
            </button>
          </div>
        </section>
      ) : visibleCast.length ? (
        <section data-id-group="performer">
          <h5 data-id-label="">{performerLabel(item)}</h5>
          <div data-id-row="" data-id-single-row="">
            {visibleCast.map((ref) => (
              <IdentityCell key={`performer:${ref.name}`} kind="performer" person={ref} onOpen={actions.openEntity} />
            ))}
            {overflow > 0 ? (
              <CastPopover people={groups.cast} label={t('catalog:detailCredit.showMore', { count: overflow })} subscribe={item.is_jav} triggerButton
                onOpenPerson={person => actions.openEntity('performer', person.name)} />
            ) : null}
          </div>
        </section>
      ) : null}
      {metaRows.length ? (
        <div data-identity-chips="">
          {metaRows.map((row) => (
            <section key={row.key} data-meta-chip-group={row.key}>
              <h5 data-id-label="">{row.label}</h5>
              <div data-meta-chip-row="">{row.nodes}</div>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ── 标签 ── */

/* 侧栏只读：点开标签看同标签的片；增删在右上角菜单「编辑资料」里做。 */
function Tags({ item, helpers, actions }: { item: DetailItem; helpers: ItemDetailHelpers; actions: ItemDetailActions }) {
  return <div data-item-tags="">
    <DetailTags key={item.id} id="detailTags" tags={detailTags(item, helpers)} candidates={helpers.tagCandidates()} label={helpers.tagLabel}
      onOpen={actions.openTag} />
  </div>;
}

/* ── 写操作 ──
 * 每一枚键各有自己的忙态（`aria-busy` + `aria-disabled`，控件仍可聚焦，重复触发由壳的
 * `wireBusyActions` 拦住）。成功后把服务端回的那几个字段换进 `['item', id]` 与目录缓存里同一张卡；
 * 撤销也是一次真实写回，写完同样换进去。 */
type DetailWrite = ReturnType<typeof useDetailWrite>;
type Patch = Partial<DetailItem>;

function useDetailWrite(item: DetailItem, actions: ItemDetailActions, queue: DetailQueue, session: Session) {
  const permission = useQuery({
    queryKey: ['file-browser-permission'], enabled: !!actions.readOnly,
    queryFn: ({ signal }) => actions.readOnly!(signal),
  });
  const [after, setAfter] = useState(() => localStorage.getItem('peach.trash.after') || 'back');
  const players = queue.items.filter(row => !row.disposal || row.id === item.id);
  const index = players.findIndex(row => row.id === item.id);
  const neighbor = (step: number) => index >= 0 ? players[index + step]?.id : undefined;
  const switchTo = (next: number, autoplay: boolean) => {
    session.setTab('queue');
    if (queue.kind !== 'filter' || queue.filterId) actions.openQueueItem({ kind: queue.kind, seedId: queue.seedId, playlistId: queue.playlistId, filterId: queue.filterId, autoplay }, next);
    else actions.switchItem?.(next, autoplay);
  };
  const id = item.id;
  const key = itemKey(id);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [sourceState, setSourceState] = useState('');
  const mark = (name: string, on: boolean) => setBusy((now) => {
    const next = new Set(now);
    if (on) next.add(name); else next.delete(name);
    return next;
  });
  const current = () => queryClient.getQueryData<DetailItem>(key) || item;
  const apply = (patch: Patch | ((item: DetailItem) => DetailItem)) => {
    const next = typeof patch === 'function' ? patch(current()) : { ...current(), ...patch };
    queryClient.setQueryData(key, next);
    const card = { liked: next.liked, feedback: next.feedback, disposal: next.disposal, watch_later: next.watch_later, rating: next.rating, o_count: next.o_count };
    replaceCatalogItem(id, card);
    return next;
  };
  const post = <T,>(url: string, body: Record<string, unknown>) => apiSend<T>(url, { id, ...body });

  type Run = { name: string; action: string; run(): Promise<void> };
  const task = useMutation({
    mutationFn: ({ run }: Run) => run(),
    onError: (error, { action }) => actions.failure(action, error),
    onSettled: (_result, _error, { name }) => mark(name, false),
  });
  const start = (name: string, action: string, run: () => Promise<void>) => {
    if (busy.has(name)) return;
    mark(name, true);
    task.mutate({ name, action, run });
  };

  type FeedbackResult = { feedback?: string | null; disposal?: string | null; o_count?: number; rating?: number | null };
  const sendFeedback = async (kind: string, value?: number) => {
    const result = await post<FeedbackResult>(FEEDBACK_URL, value === undefined ? { kind } : { kind, value });
    if (kind === 'rate') apply({ rating: result.rating ?? null });
    else apply({ feedback: result.feedback ?? undefined, o_count: result.o_count });
    return result;
  };

  return {
    permissionError: permission.error,
    readOnly: !!actions.readOnly && permission.data?.ledger_read_only !== false,
    permissionReady: !actions.readOnly || permission.isSuccess,
    busy, sourceState, setSourceState, after, setAfter, neighbor, switchTo,
    busyAttrs: (name: string) => (busy.has(name) ? { 'aria-busy': true, 'aria-disabled': true } as const : {}),

    rate: (star: number) => start(`rate:${star}`, t('catalog:shared.rating'), async () => {
      const before = current().rating || 0;
      const value = nextRating(before, star);
      await sendFeedback('rate', value);
      actions.toast(value ? t('catalog:detailFeedback.rated', { count: ratingStars(value) }) : t('catalog:detailFeedback.ratingRemoved'), { undo: async () => { await sendFeedback('rate', before) } });
    }),

    mark: (kind: 'like' | 'later' | 'seen') => start(kind, t('catalog:organizer.' + kind), async () => {
      const before = current();
      if (kind === 'like') {
        const result = await post<{ liked: boolean }>(PREFERENCE_URL, { liked: !before.liked, reason: before.like_reason || '' });
        apply({ liked: result.liked });
      } else if (kind === 'later') {
        const result = await post<{ watch_later: boolean }>(WATCH_LATER_URL, {});
        apply({ watch_later: result.watch_later });
      } else await sendFeedback('seen');
    }),

    dispose: async (trash: boolean, button: HTMLButtonElement) => {
      const video = button.closest('[data-item-detail]')?.querySelector<HTMLVideoElement>('[data-item-media] video');
      const resume = video && !video.paused;
      if (resume) video.pause();
      const next = trash && after !== 'back' ? neighbor(1) : undefined;
      const label = t(trash ? 'catalog:shared.moveToTrash' : 'catalog:mediaActions.restore');
      const result = await confirmModal({
        title: label, confirmLabel: label, danger: trash,
        body: trash ? t('catalog:detailFeedback.trashTip') : label,
        items: [String(item.title || item.name || item.code || id)],
        onConfirm: async () => {
          if (!button.isConnected) throw new Error(t('catalog:detailQueue.groupGone'));
          await updateTrash(trash);
        },
      });
      if (!result.confirmed) {
        if (resume && video.isConnected) void video.play().catch(error => actions.failure(label, error));
        return;
      }
      actions.toast(feedbackReceipt('dispose', current()), {
        undo: async () => {
          await updateTrash(!trash);
          await actions.trashChanged(current().disposal || null, true, id);
        },
      });
      if (next && button.isConnected) switchTo(next, after === 'play');
      else await actions.trashChanged(current().disposal || null, false, id);
    },
  };

  async function updateTrash(trash: boolean) {
    const operation = trash ? 'dispose' : 'restore';
    await apiSend('/api/batch', { ids: [id], operation });
    session.change(id, trash);
    apply({ disposal: trash ? 'trash' : undefined });
    for (const group of ['catalog-grid', 'entity-items', 'xunlei-actress-catalog', 'item-queue']) {
      void queryClient.invalidateQueries({ queryKey: [group], refetchType: group === 'item-queue' ? 'none' : 'active' });
    }
  }
}
