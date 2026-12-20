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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Popover, VisuallyHidden } from 'react-aria-components';
import { fmtDur, fmtSize, icon, registerEntityLink, requestErrorMessage } from '@peach/legacy/core';
import { appSettingsStore } from '@peach/appearance';
import {
  coverUrl, logoUrl, mixLabel, performerLabel, queueAvatarHtml, queueThumbHtml,
} from '@peach/card-art';
import { confirmModal } from '@peach/legacy/ui';

import { apiGet, apiSend } from '../../api';
import { codedText } from '../../core/server-text';
import { EDITION_TONE, javTitleParts } from '../../core/jav-title';
import { entityDisplayName } from '../../core/entity-names';
import { useEntityNames } from '../use-entity-names';
import { WhoLabel } from '../components/card-meta';
import { Button } from '@/components/base/buttons/button';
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
import { CatalogGridPage } from '../catalog-grid/catalog-grid-page';
import { replaceCatalogItem } from '../catalog-grid/catalog-grid';
import type { MediaItem } from '../catalog-grid/types';
import { DetailFailure } from '../components/detail-failure';
import { PendingWork, pendingRefetch, usePendingWorkRefetch } from '../components/pending-work';
import { MixQueue, MixQueueRow } from '../components/mix-queue';
import { NavigationDropLine } from '../components/navigation-order';
import { useSidebarReorder } from '../sidebar/use-sidebar-reorder';
import { RelatedSection } from '../components/related-section';
import { DetailContinuation } from '../components/detail-continuation';
import { DetailTags } from '../components/detail-tags';
import { RatingStars } from '../components/rating-stars';
import { IdentityCell } from '../components/identity-cell';
import { MediaCarousel } from '../components/media-carousel';
import { CatalogPicture } from './catalog-picture';
import { StageClose } from '../components/modal-frame';
import { fetchJavDetail, javDetailKey } from '../jav-detail/jav-detail';
import { busyProps } from '../settings/use-action';
import { LIBRARY_PROCESSING_URL } from '../library-processing/library-processing';
import { ExternalPlayback } from './external-playback';
import { isPlayerGuidePreview } from '../../player/guide-preview';
import { queryClient } from '../query';
import { missingPreviewIds } from '../library-processing/library-completion';
import { DeferredComponent } from '../router/deferred-component';
import { routeChunk } from '../router/route-chunk';
import {
  FEEDBACK_URL, PLAYLIST_URL, RELATED_URL, chooseItem, clampRating, detailTags, feedbackReceipt, fetchItem, fetchQueue,
  identityGroups, isVanished, itemKey, mediaGate, nextRating, editionChips, partLabel, partLabelHtml, playlistQueue,
  queueCopy, queueKey, queueNext, ratingStars, ratingText, relatedKey, sameOrder,
  withPartLabel,
  type DetailEntityRef, type DetailItem, type DetailJavdbPerformerLink, type DetailQueue, type ItemDetailActions,
  type ItemDetailHelpers, type ItemDetailProps, type MediaGate, type PlaylistPayload,
} from './item-detail';
import { ItemCoverCrop, ItemEditDialog, applySavedItem } from './item-edit';
import { t } from '../../i18n';
import { ActionSpinner } from '../components/action-spinner';

/* 低频子面板按需加载：打开普通作品播放时不拖进树形拖拽、AI 分析与补图提示等重型模块。 */
const libraryAiChunk = routeChunk(() => import('./library-ai-panel'), { priority: 'none' });
const objectOrderChunk = routeChunk(() => import('../components/object-order-dialog'), { priority: 'none' });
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
  const queueResult = useQuery({
    queryKey: ref ? queueKey(ref) : ['item-queue', 'none'],
    queryFn: ({ signal }) => fetchQueue(ref!, props.helpers, signal),
    enabled: !!ref,
  });
  const queue = ref ? queueResult.data || null : null;
  const id = queue ? chooseItem(queue, props.id) : ref ? null : props.id;
  const result = useQuery({
    queryKey: itemKey(id ?? 0),
    queryFn: ({ signal }) => fetchItem(id!, signal),
    enabled: id != null,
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
  return <Detail key={result.data.id} {...props} item={withPartLabel(result.data, queue)} queue={queue} />;
}

function Detail(props: ItemDetailProps & { item: DetailItem; queue: DetailQueue | null }) {
  const { item, queue, actions, helpers } = props;
  const write = useDetailWrite(item, actions);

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
  const continueQueue = (video: HTMLVideoElement | null) => {
    const next = queueNext(queue, item.id, appSettingsStore().value.afterPlayback);
    if (!next || !queue) return;
    if (next.id === item.id) {
      if (video) { video.currentTime = 0; void video.play()?.catch(() => {}) }
      return;
    }
    actions.openQueueItem({ kind: queue.kind, seedId: queue.seedId, playlistId: queue.playlistId, filterId: queue.filterId, autoplay: true }, next.id);
  };
  return (
    <>
      <div data-stage-grid="" data-with-queue={queue ? '' : undefined} data-item-detail="">
        <MediaFrame item={item} gate={gate} helpers={helpers} actions={actions}
          autoplay={props.queue?.autoplay} onEnded={continueQueue} />
        <Side item={item} queue={queue} write={write} helpers={helpers} actions={actions} />
      </div>
      <DetailContinuation queueCards={queue?.kind === 'parts' || queue?.kind === 'editions' ? queue.items.length : undefined}
        queue={queue ? <Queue queue={queue} itemId={item.id} helpers={helpers} actions={actions} /> : null}>
        {props.relatedLimit > 0 && (!queue || queue.kind === 'parts' || queue.kind === 'editions')
          ? <Related {...props} item={queue ? { ...item, id: queue.seedId ?? item.id } : item} /> : null}
      </DetailContinuation>
    </>
  );
}

/* ── 播放区 ── */

function MediaFrame({ item, gate, helpers, actions, autoplay, onEnded }: {
  item: DetailItem; gate: MediaGate; helpers: ItemDetailHelpers; actions: ItemDetailActions;
  autoplay?: boolean; onEnded(video: HTMLVideoElement | null): void;
}) {
  /* 计费来源先挡一层说明，点了才拉流；没挂载与在线拦截的那两种不挂播放器。 */
  const [started, setStarted] = useState<'auto' | 'clicked' | ''>(gate ? '' : 'auto');
  /* 播放器挂在这块框里，`<video>` 由舞台建：Video.js 会把它包进自己的 div，从小窗展开回来时
     整个实例还要搬进来，那一截 DOM 不归 React。 */
  const frameRef = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState(-2);
  /* 样张元数据属于非首屏内容：视频态下等首帧落定（或超时兜底）后再拉，避免开窗瞬间与起播抢连接。 */
  const [samplesReady, setSamplesReady] = useState(false);
  useEffect(() => {
    setSamplesReady(false);
    if (!item.is_jav || !item.code || item.sample_images?.length) return;
    const node = frameRef.current;
    const ready = () => setSamplesReady(true);
    node?.addEventListener('loadeddata', ready, { capture: true, once: true });
    node?.addEventListener('canplay', ready, { capture: true, once: true });
    const timer = window.setTimeout(ready, 2000);
    return () => {
      clearTimeout(timer);
      node?.removeEventListener('loadeddata', ready, true);
      node?.removeEventListener('canplay', ready, true);
    };
  }, [item.id, item.is_jav, item.code, item.sample_images?.length]);
  const refreshSamples = useRef(false);
  const source = useQuery({ queryKey: javDetailKey(item.code || ''),
    queryFn: ({ signal }) => {
      const refresh = refreshSamples.current;
      refreshSamples.current = false;
      return fetchJavDetail(item.code!, signal, refresh);
    }, staleTime: 6 * 3600_000,
    enabled: !!item.is_jav && !!item.code && !item.sample_images?.length && (image !== -2 || samplesReady) });
  const samples = item.sample_images?.length ? item.sample_images.map(sample => ({ index: sample.n, source: false }))
    : Array.from({ length: Math.min(30, Math.max(0, source.data?.preview_count || 0)) }, (_, index) => ({ index: index + 1, source: true }));
  const media = item.is_jav && item.code ? [...(item.has_cover ? [{ index: -1, label: t('catalog:shared.cover') }] : []),
    ...samples.map((sample, index) => ({ ...sample, label: t('catalog:detailMedia.sampleNumber', { number: index + 1 }) })),
    { index: -2, label: t('catalog:detailMedia.fullVideo'), video: true }] : [];
  const hasPictures = media.length > 1;
  const selectImage = (index: number) => {
    if (index !== -2) frameRef.current?.querySelector('video')?.pause();
    setImage(index);
  };
  const mounting = useRef(item);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node || !started) return;
    const complete = (event: Event) =>
      ended.current(event.target instanceof HTMLVideoElement ? event.target : node.querySelector('video'));
    node.addEventListener('ended', complete, true);
    const unmount = actions.mountPlayer(node, mounting.current, null,
      started === 'clicked' || autoplay ? { autoplay: true } : undefined);
    return () => { node.removeEventListener('ended', complete, true); unmount() };
  }, [actions, started]);
  const badge = helpers.badgeHtml(item.location || '', item.cost || '', 'srcbig');
  return (
    <div ref={frameRef} data-stage-media="" data-item-media={gate || 'video'} data-item-gallery={hasPictures ? '' : undefined}
      data-item-picture={image !== -2 ? '' : undefined}>
      <StageClose onClose={actions.close} />
      <div data-player-toolbar="">
        <span data-player-stats-slot="" />
        {hasPictures ? <button type="button" data-jav-preview-toggle="" aria-pressed={image !== -2}
          onClick={() => selectImage(image === -2 ? media[0]!.index : -2)}><Glyph name={image === -2 ? 'image' : 'play'} />{image === -2 ? t('catalog:detailMedia.viewImages') : t('catalog:detailMedia.playFullVideo')}</button>
          : null}
        <span data-player-net-slot="" />
      </div>
      {hasPictures ? <>
        {image !== -2 ? <CatalogPicture key={item.id} item={item} image={image} source={samples.find(sample => sample.index === image)?.source} /> : null}
        <MediaCarousel items={media} position={Math.max(0, media.findIndex(entry => entry.index === image))} onSelect={selectImage}
          below renderThumbnail={entry => <CatalogPicture item={item} image={entry.index === -2 ? media[0]!.index : entry.index}
            source={samples.find(sample => sample.index === (entry.index === -2 ? media[0]!.index : entry.index))?.source} thumbnail />} />
      </> : null}
      {image !== -2 && item.is_jav && item.code && !item.sample_images?.length && (source.isPending || source.error || source.data?.state === 'partial') ?
        <div data-item-samples-state="">{source.isPending ? <span data-skeleton="samples" role="status" aria-label={t('catalog:detailMedia.loadingSamples')} className="relative block h-12 w-20 skeleton-sheen" />
          : <Note tone="warning" action={
            <Button variant="secondary" size="small" {...busyProps(source.isFetching)}
              aria-label={t('catalog:detailMedia.retrySamples')} onClick={() => { refreshSamples.current = true; void source.refetch() }}>
              {t('catalog:shared.retryNow')}
            </Button>
          }>{source.error ? requestErrorMessage(source.error) : source.data?.message || t('shell:artworkGap.previewNotFound')}</Note>}</div> : null}
      {gate === 'offline' ? <OfflineGate item={item} badge={badge} helpers={helpers} actions={actions} />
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
          <button id="gate" type="button" data-item-gate="metered" onClick={() => setStarted('clicked')}>
            <Html html={badge} />
            <span>{t('catalog:detailGate.startStreaming', { size: sizeText(item.size) })}</span>
          </button>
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

function Queue({ queue, itemId, helpers, actions }: {
  queue: DetailQueue; itemId: number; helpers: ItemDetailHelpers; actions: ItemDetailActions;
}) {
  const copy = queueCopy(queue);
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
    keys => { void reorder.save(keys.map(Number)).catch(() => {}) }, () => {}, 'x', 'tab', [], 'row');
  const listRef = useCallback((node: HTMLDivElement | null) => {
    list.current = node;
    if (node) helpers.wireDrag(node);
  }, [helpers]);
  const saveMix = useSaveMix(queue, actions);
  const head = queue.kind === 'mix'
    ? <button type="button" data-save-mix="" title={t('catalog:detailQueue.saveAsPlaylist')} aria-label={t('catalog:detailQueue.saveAsPlaylist')} onClick={saveMix}
      dangerouslySetInnerHTML={{ __html: icon('playlist') }} />
    : queue.kind === 'playlist'
      ? <button ref={sortButton} type="button" data-edit-playlist="" title={t('catalog:detailQueue.editPlaylist')} aria-label={t('catalog:detailQueue.editPlaylist')}
        onClick={() => setSorting(true)}
        dangerouslySetInnerHTML={{ __html: icon('playlist') }} />
      : null;
  const ref = { kind: queue.kind, seedId: queue.seedId, playlistId: queue.playlistId, filterId: queue.filterId };
  return (
    <MixQueue kind={queue.kind} title={copy.title} summary={copy.summary} onClose={actions.close} actions={head} listRef={listRef}
      listProps={playlist ? {
        'data-navigation-order': 'playlist-queue', 'data-navigation-axis': 'x', 'data-drop-on-row': '',
        'data-reordering': drag.picked ? '' : undefined, onClickCapture: drag.clickCapture,
      } : undefined}>
      {queue.items.map((row) => {
        // 版本字样放第二行、拆成几枚，第一行整行留给番号与标题；第二行接着是署名，写法同「接着看」卡。
        const chips = queue.kind === 'editions' ? editionChips(row).map((chip) => (
          <i key={chip.text} className={cx('javedition', chip.edition ? EDITION_TONE[row.edition ?? ''] || 'censored' : 'censored')}
            data-queue-edition="">{chip.text}</i>)) : [];
        const named = javTitleParts(row);
        const heading = named.code ? [named.code, named.title].filter(Boolean).join(' ') : '';
        const performer = (row.performers || [])[0];
        // 署名的取法同 `mixLabel`：JAV 先取女优，其余先取创作者，再退回女优。
        const credit = row.is_jav && performer ? entityDisplayName('performer', performer)
          : row.creator ? entityDisplayName('creator', row.creator) : performer ? entityDisplayName('performer', performer) : '';
        const part = queue.kind === 'parts' || (queue.kind === 'editions' && row.part_label) ? partLabel(row) : '';
        // 已消失的条目照旧列在播放列表里、能移出，但文件不在盘上，这一行不能点开去播放。
        const gone = queue.kind === 'playlist' && isVanished(row);
        const open = () => actions.openQueueItem(ref, row.id);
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
            aria-keyshortcuts={playlist ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
            row={playlist ? {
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
            pic={<><Html html={queueThumbHtml(row, helpers.javImage())} /><i className="mono" data-mix-item-duration="">{fmtDur(row.duration)}</i></>}
            lead={<Html html={queueAvatarHtml(row)} />}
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

function Side({ item, queue, write, helpers, actions }: {
  item: DetailItem; queue: DetailQueue | null; write: DetailWrite; helpers: ItemDetailHelpers; actions: ItemDetailActions;
}) {
  const online = item.location === 'online';
  const showExternal = (item.medium || 'video') === 'video' && !online && !String(item.name || '').toLowerCase().endsWith('.iso');
  const hasJavdb = Boolean(item.javdb_links?.work || item.javdb_links?.performers?.length);
  const missingPreviews = missingPreviewIds([item], helpers.javImage());
  return (
    <div data-stage-side="" data-item-side="">
      <div data-stage-side-content="">
        <ItemHeader item={item} queue={queue} write={write} helpers={helpers} actions={actions} />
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
        {showExternal || hasJavdb ? (
          <div data-item-primary-actions="">
            {showExternal
              ? <ExternalPlayback key={item.id} id={item.id} networkOnly={item.network_playback_only} onOpened={() => actions.toast(t('catalog:detailGate.externalPlayerRequested'))} />
              : null}
            <JavdbLinks item={item} />
          </div>
        ) : null}
        <Identity item={item} helpers={helpers} actions={actions} />
        <Tags item={item} helpers={helpers} actions={actions} />
        <DeferredComponent chunk={libraryCompletionChunk} pick={pickLibraryCompletion} when={missingPreviews.length > 0}
          props={{ assetIds: missingPreviews, onComplete: () => { void queryClient.invalidateQueries({ queryKey: itemKey(item.id) }) } }} />
      </div>
    </div>
  );
}

/** 标题与右上角低频管理菜单：编辑、AI、裁剪封面、文件操作与回收站统一收口到「更多操作」。 */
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
          <div className="my-1 border-t border-separator-border" role="separator" />
          <button type="button" data-item-delete="" data-kind="dispose" data-fb="dispose"
            data-menu-danger={item.disposal === 'trash' ? undefined : ''}
            className={cx(MENU_ITEM, MENU_ITEM_INTERACTIVE, 'w-full text-left')}
            {...write.busyAttrs('dispose')}
            onClick={() => { setMenuOpen(false); write.feedback('dispose') }}>
            <span data-menu-glyph=""><Glyph name={item.disposal === 'trash' ? 'rotate-ccw' : 'trash'} /></span>
            <span>{disposeLabel}</span>
          </button>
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
      <RatingStars value={on} onRate={star => write.rate(star)}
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

/* ── 接着看 ──
   这一排的卡是目录网格的 items 模式：取数在这里，卡只画。空结果与失败留在推荐区，
   拖动与滚轮都靠壳的 `wireDrag`。 */
function Related(props: ItemDetailProps & { item: DetailItem }) {
  const { item, relatedLimit, helpers, grid } = props;
  const result = useQuery({
    queryKey: relatedKey(item.id, relatedLimit),
    queryFn: async ({ signal }) => {
      const page = await apiGet<{ items?: MediaItem[] }>(RELATED_URL(item.id, relatedLimit), signal);
      return page.items || [];
    },
  });
  const [skeleton] = useState(() => helpers.relatedSkeletonHtml());
  return (
    <RelatedSection wireDrag={helpers.wireDrag} busy={result.isPending} empty={result.data?.length === 0}
      error={result.isError ? t('catalog:detailRelated.upNextFailed', { error: requestErrorMessage(result.error) }) : undefined}
      onRetry={() => { void result.refetch() }}>
        {result.data ? (
          <CatalogGridPage mode="items" variant="next" items={result.data} helpers={grid.helpers} actions={grid.actions}
            layout={props.layout} selectMode={props.selectMode} selected={props.selected} seekSeconds={props.seekSeconds}
            revision={0} wireDrag={helpers.wireDrag} skeletonHtml={() => ''} />
        ) : <Html html={skeleton} />}
    </RelatedSection>
  );
}

/* ── 写操作 ──
 * 每一枚键各有自己的忙态（`aria-busy` + `aria-disabled`，控件仍可聚焦，重复触发由壳的
 * `wireBusyActions` 拦住）。成功后把服务端回的那几个字段换进 `['item', id]` 与目录缓存里同一张卡；
 * 撤销也是一次真实写回，写完同样换进去。 */
type DetailWrite = ReturnType<typeof useDetailWrite>;
type Patch = Partial<DetailItem>;

function useDetailWrite(item: DetailItem, actions: ItemDetailActions) {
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
    const card = { feedback: next.feedback, disposal: next.disposal, watch_later: next.watch_later, rating: next.rating, o_count: next.o_count };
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
    else apply({ feedback: result.feedback ?? undefined, disposal: result.disposal ?? undefined, o_count: result.o_count });
    return result;
  };

  return {
    busy, sourceState, setSourceState,
    busyAttrs: (name: string) => (busy.has(name) ? { 'aria-busy': true, 'aria-disabled': true } as const : {}),

    rate: (star: number) => start(`rate:${star}`, t('catalog:shared.rating'), async () => {
      const before = current().rating || 0;
      const value = nextRating(before, star);
      await sendFeedback('rate', value);
      actions.toast(value ? t('catalog:detailFeedback.rated', { count: ratingStars(value) }) : t('catalog:detailFeedback.ratingRemoved'), { undo: async () => { await sendFeedback('rate', before) } });
    }),

    feedback: (kind: string) => start(kind, t('catalog:detailFeedback.genericAction'), async () => {
      const before = { feedback: current().feedback || null };
      const result = await sendFeedback(kind);
      actions.toast(feedbackReceipt(kind, result), {
        undo: async () => {
          if (kind === 'dispose') await sendFeedback('dispose');
          else {
            if (result.feedback) await sendFeedback(result.feedback);
            if (before.feedback) await sendFeedback(before.feedback);
          }
          await actions.trashChanged(current().disposal || null, true);
        },
      });
      if (kind === 'dispose') await actions.trashChanged(result.disposal || null, false);
    }),
  };
}
