/* 卡片下方的磁链候选。可见时查询，提交复用云下载的幂等与失败分类。 */
import { writeClipboardText } from '../../ui-kit/clipboard';
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { RiHardDrive2Line, RiFileList2Line,
  RiCalendarLine, RiPriceTag3Line, RiExternalLinkLine, RiFileCopyLine, RiCloudLine, RiRefreshLine } from '@remixicon/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { apiGet, apiSend, errorMessage } from '../../api';
import { withBackoff } from '../../polling';
import type { DownloadsSnapshot, DownloadSubmitResult } from '../bundle';
import { DOWNLOADS_KEY, DOWNLOADS_URL } from '../activity/downloads-panel';
import { ActivityStatus } from '../components/activity-motion';
import { Note } from '../components/note';
import { busyProps, useAction } from '../settings/use-action';
import type { Want } from './wants';
import { recordWantMagnets, recordFoundWants, invalidateWants } from './wants';
import { Disclosure } from '../settings/section';
import { cachedResources, rememberResources, resourcesFresh } from './resource-cache';
import { providerIcon, ScrapeSourceLabel } from '../components/source-label';
import { createXunleiTasks } from '../xunlei/xunlei-api';
import { resourceSize, resourceSourceKey, sourceDisplayName } from './resource-display';
import { ResourceWarningNotes, type ResourceWarnings } from './resource-warning-notes';
import { codedText, serverLabel } from '../../core/server-text';
import { editionText } from '../../core/jav-title';
import { t } from '../../i18n';
import './want-magnets.css';

export interface MagnetCandidate {
  id: string; protocol: 'magnet' | 'ed2k' | 'url'; info_hash: string; uri: string;
  name: string; size: string; files: string; date: string;
  attributes: string[]; source: string; source_url: string; origins: string[];
  /** 有译文的来源名带 code（评论区链接的 `source` 是 `javdb-comments`）；`source` 原值仍用来判断条目种类。 */
  source_code?: string;
}
export interface MagnetResult extends ResourceWarnings {
  state: 'ready' | 'error' | 'busy' | 'unavailable'; items: MagnetCandidate[];
  error: string; checked_at: string | null;
  error_code?: string; error_params?: Record<string, unknown>;
  source_url?: string;
  source_pages?: { source: string; label: string; url: string }[];
  job?: string;
  queued?: boolean;
  cached?: boolean;
  sources?: Record<string, { state: 'pending' | 'searching' | 'ready' | 'timeout' | 'error' | 'cooldown' | 'cancelled'; count?: number; until?: number }>;
  cache_stale?: boolean;
  complete?: boolean;
}

export interface ResourceSourcePage { source: string; label: string; url: string }

/** 同一查询的多个组件共用一个订阅。查询中依靠事件推送，四秒轮询兜底，排队时定期续租。 */
const queryWatchers = new WeakMap<object, string>();
export const magnetsInterval = withBackoff<MagnetResult>((data) => (data?.state === 'busy' ? (data.queued ? 1500 : 4000) : false));

/** 服务端资源的取值（`catalog_vocabulary`）：评论区链接的来源，与列表里不单列的高清属性。 */
const COMMENT_SOURCE = 'javdb-comments';
const HD_ATTRIBUTE = 'high-definition';

function ResourceFact({ icon: Icon, children, title }: { icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>; children: ReactNode; title?: string }) {
  return <span title={title} className="inline-flex items-center gap-1"><Icon aria-hidden className="size-(--icon-inline) shrink-0" />{children}</span>;
}

export function WantMagnets({ want, readOnly, downloads, provider, toast, onSources, queryUrl, eager = false, compact = false }: {
  want: Pick<Want, 'id' | 'code' | 'title' | 'release_date'>; readOnly: boolean; downloads?: DownloadsSnapshot; provider: string; toast(message: string): void;
  onSources?(pages: ResourceSourcePage[]): void;
  queryUrl?: string;
  eager?: boolean;
  compact?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager || typeof IntersectionObserver === 'undefined');
  const [submitted, setSubmitted] = useState<string[]>([]);
  const action = useAction();
  const reconciliation = useAction();
  const client = useQueryClient();
  const [stopped, setStopped] = useState(false);
  const refresh = useRef(false);
  const retrySource = useRef('');
  const [retrying, setRetrying] = useState('');
  const cacheCode = queryUrl ? `comment-resources:${queryUrl}:${want.code}` : `all-sources:${want.code || ''}`;
  const cached = useMemo(() => cachedResources(cacheCode, want.release_date), [cacheCode, want.release_date]);
  useEffect(() => {
    if (!root.current || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '100px' });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [visible]);
  const queryKey = queryUrl ? ['work-resources', queryUrl, want.code] : ['want-magnets', want.id, want.code];
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const forced = refresh.current;
      const url = queryUrl || `/api/wants/magnets?id=${want.id}`;
      const source = retrySource.current;
      const previous = client.getQueryData<MagnetResult>(queryKey);
      const owner = client.getQueryCache().find({ queryKey, exact: true })!;
      const watcher = queryWatchers.get(owner) ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      queryWatchers.set(owner, watcher);
      const params = new URLSearchParams({ progressive: '1', watcher });
      if (want.release_date) params.set('released', want.release_date);
      if (previous?.job && !forced && !source) params.set('job', previous.job);
      else if (source) params.set('retry_source', source);
      else if (forced) params.set('refresh', '1');
      const result = await apiGet<MagnetResult>(url + (url.includes('?') ? '&' : '?') + params,
        AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
      if (!result.queued) {
        refresh.current = false;
        retrySource.current = '';
      }
      if (result.state !== 'busy') setRetrying('');
      rememberResources(cacheCode, result);
      return result;
    },
    initialData: cached?.result, initialDataUpdatedAt: cached?.saved,
    enabled: visible && !stopped, retry: false,
    // 发行日期与来源时间戳判定有效性，定时器只负责一天内的内存回收。
    staleTime: (state) => resourcesFresh(state.state.data,
      Date.parse(state.state.data?.checked_at || '') || state.state.dataUpdatedAt, want.release_date) ? Infinity : 0,
    gcTime: 86_400_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchInterval: state => state.state.error ? false : magnetsInterval(state),
  });
  const sourcePages = useMemo(() => {
    const pages = new Map<string, ResourceSourcePage>();
    for (const page of query.data?.source_pages || []) {
      const source = resourceSourceKey(page.source);
      if (!pages.has(source)) pages.set(source, { ...page, source });
    }
    if (query.data?.source_url) pages.set('javdb',
      { source: 'javdb', label: 'JavDB', url: query.data.source_url });
    for (const item of query.data?.items || []) {
      const source = resourceSourceKey(item.source);
      if (item.source_url && !pages.has(source)) pages.set(source,
        { source, label: serverLabel(item.source_code ?? '', item.source), url: item.source_url });
    }
    return [...pages.values()];
  }, [query.data]);
  useEffect(() => { onSources?.(sourcePages) }, [sourcePages, onSources]);
  useEffect(() => {
    if (!queryUrl && query.data && (query.data.state === 'ready' || query.data.items.length > 0)) {
      const available = query.data.items.some(item => item.protocol === 'magnet');
      const previous = recordWantMagnets(want.id, available);
      if (!readOnly && available && previous && (previous.phase === 'given_up'
          || previous.phase === 'searching' && previous.last_search_outcome !== 'found'))
        void reconciliation.run(`found:${want.id}`, signal => recordFoundWants([want.id], signal), () => { void invalidateWants() });
    }
  }, [query.data, query.dataUpdatedAt, queryUrl, want.id, readOnly]);
  const configured = downloads?.providers.find((row) => row.key === provider && row.configured);
  const canDownload = (candidate: MagnetCandidate) =>
    candidate.protocol === 'magnet' || (candidate.protocol === 'ed2k' && configured?.key === 'xunlei');
  const add = (candidate: MagnetCandidate) => {
    if (readOnly || !downloads?.available || !configured || !canDownload(candidate)) return;
    if (candidate.protocol === 'ed2k' && configured.key === 'xunlei') {
      void action.run(candidate.id, async () => {
        const res = await createXunleiTasks({
          items: [{
            url: candidate.uri,
            name: '',
            file_name: '',
            file_size: 0,
            file_count: 1,
          }],
          target_dir: configured.target,
        });
        if (res.submitted <= 0) {
          throw new Error(res.errors[0]?.error || t('catalog:wantMagnets.addFailed'));
        }
        return res;
      }, () => {
        setSubmitted((current) => [...current, candidate.id]);
        toast(t('catalog:wantMagnets.downloadAdded', { name: candidate.name }));
      });
      return;
    }
    void action.run(candidate.id, async (signal) => {
      const result = await apiSend<DownloadSubmitResult>(DOWNLOADS_URL, {
        magnet: candidate.uri, provider: configured.key, target: configured.target,
        code: want.code, title: want.title, origin: queryUrl ? `work:${want.code}` : `wishlist:${want.id}`,
      }, 'POST', signal);
      if (!result.ok) throw new Error(codedText(result.task, 'failure_detail')
        || (result.task.failure_label && serverLabel(`download.failure.${result.task.failure}`, result.task.failure_label))
        || t('catalog:wantMagnets.addFailed'));
      return result;
    }, (result) => {
      setSubmitted((current) => [...current, candidate.id]);
      toast(result.outcome === 'submitted' ? t('catalog:wantMagnets.downloadAdded', { name: candidate.name }) : t('catalog:wantMagnets.linkedExisting', { name: candidate.name }));
      void client.invalidateQueries({ queryKey: DOWNLOADS_KEY });
    });
  };
  const copy = (candidate: MagnetCandidate) => {
    void action.run(`copy:${candidate.id}`, () => writeClipboardText(candidate.uri),
      () => toast(t('catalog:wantMagnets.linkCopied')));
  };
  const waiting = !stopped && (query.isFetching || (!query.error && query.data?.state === 'busy'));
  const cancel = async () => {
    const job = query.data?.job;
    setStopped(true);
    setRetrying('');
    refresh.current = false;
    retrySource.current = '';
    const owner = client.getQueryCache().find({ queryKey, exact: true });
    if (!owner || owner.getObserversCount() > 1) return;
    await client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<MagnetResult>(queryKey, current => current && ({
      ...current, job: undefined, state: 'unavailable', complete: false, queued: false,
    }));
    if (job) {
      try { await apiSend('/api/resources/cancel', { job, watcher: queryWatchers.get(owner) }) }
      catch (error) { toast(errorMessage(error)) }
    }
  };
  const run = (source = '') => {
    if (waiting) return;
    retrySource.current = source;
    setRetrying(source);
    refresh.current = !source;
    setStopped(false);
    void query.refetch();
  };
  const failure = query.error ? errorMessage(query.error) : codedText(query.data, 'error');
  const incomplete = !query.error && query.data?.error_code === 'labels.magnetChain.incomplete';
  const result = query.data;
  const warningCount = result?.warnings?.length || 0;
  const warningNotes = result && warningCount > 0 ? <ResourceWarningNotes result={result} busy={retrying}
    onRetry={waiting ? undefined : run} /> : null;
  return (
    <div ref={root} data-want-magnets="" data-resource-compact={compact || undefined}
      className={compact ? 'flex min-w-0 flex-col gap-3' : 'flex min-w-0 flex-col gap-3 border-t border-separator-border pt-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body-medium text-text-primary">{t('catalog:wantMagnets.title')}{query.data?.items.length ? ` · ${query.data.items.length}` : ''}</h4>
        {waiting ? <Button variant="secondary" size="small" onClick={() => void cancel()}>{t('shell:shared.cancel')}</Button>
          : <Button variant="secondary" size="small" leadingIcon={RiRefreshLine} onClick={() => run()}>{t('catalog:wantMagnets.refresh')}</Button>}
      </div>
      {result?.sources && <div className="flex flex-wrap gap-2" data-resource-progress="">
        {Object.entries(result.sources).map(([key, info]) => {
          const phase = stopped && ['pending', 'searching'].includes(info.state) ? 'cancelled' : info.state;
          const retry = !waiting && phase !== 'ready' && phase !== 'cooldown';
          const time = info.until ? new Date(info.until * 1000).toLocaleTimeString() : '';
          const text = sourceDisplayName(key) + ' · ' + t(`catalog:resourceProgress.${phase}`, { count: info.count ?? 0, time });
          return retry ? <Button key={key} variant="secondary" size="small" leadingIcon={RiRefreshLine}
            aria-label={text + ' · ' + t('shell:shared.retry')} onClick={() => run(key)}>{text}</Button>
            : <Chip key={key} variant="caption" color={phase === 'ready' ? 'lime' : phase === 'searching' ? 'blue' : phase === 'cooldown' ? 'yellow' : 'neutral'}>{text}</Chip>;
        })}
      </div>}
      {(result?.cached || result?.cache_stale) && result.checked_at && <span className="text-xs text-text-secondary">
        {t('catalog:resourceProgress.cache', { time: new Date(result.checked_at).toLocaleString() })}</span>}
      {waiting ? <ActivityStatus kind="radar" size={result?.sources || result?.items.length ? 'inline' : 'block'}
        label={t(result?.queued ? 'catalog:resourceProgress.queued' : 'catalog:wantMagnets.searching')} /> : null}
      {failure && (!incomplete || !query.data?.warnings?.length) ? <Note tone="error" title={t('catalog:wantMagnets.notFound')}>{failure}</Note> : null}
      {warningNotes && (compact && result?.items.length ? <Disclosure
        summary={t('catalog:javBatch.sourceWarnings', { count: warningCount })} contentClassName="flex flex-col gap-2">
        {warningNotes}
      </Disclosure> : warningNotes)}
      {!onSources && sourcePages.length ? <div className="flex flex-wrap gap-2">{sourcePages.map(page =>
        <ButtonLink key={page.source} data-button-link="" variant="secondary" size="small" trailingIcon={RiExternalLinkLine}
          href={page.url} target="_blank" rel="noopener noreferrer"><ScrapeSourceLabel source={page.source} label={page.label} /></ButtonLink>)}</div> : null}
      {query.data?.state === 'ready' && !query.data.items.length && !query.data.warnings?.length
        ? <Note tone="neutral">{t('catalog:wantMagnets.noneYet')}</Note> : null}
      {action.error ? <Note tone="error" title={t('catalog:shared.actionFailed')}>{action.error}</Note> : null}
      {reconciliation.error ? <Note tone="error" title={t('catalog:wants.actionFailed')}>{reconciliation.error}</Note> : null}
      {query.data?.items.length ? (() => {
        const rows = query.data.items.map((candidate) => {
          const added = submitted.includes(candidate.id) || downloads?.tasks.some((task) => candidate.protocol === 'magnet' &&
            task.info_hash === candidate.info_hash && (task.cancellable || task.state === 'ingested'));
          return <li key={candidate.id} data-resource-protocol={candidate.protocol}>
            <div data-resource-main="" className="flex min-w-0 flex-col gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Chip variant="caption" color={candidate.protocol === 'magnet' ? 'blue' : candidate.protocol === 'ed2k' ? 'purple' : 'neutral'}>
                  {candidate.protocol === 'magnet' ? t('catalog:wantMagnets.protocolMagnet') : candidate.protocol === 'ed2k' ? 'ED2K' : t('catalog:wantMagnets.protocolWeb')}
                </Chip>
                <p data-resource-title="" title={candidate.name} className="min-w-0 flex-1 text-body-2-medium text-text-primary">{candidate.name}</p>
              </div>
              <div data-resource-facts="" className="flex flex-wrap gap-x-2 gap-y-1 text-caption-1-regular text-text-secondary">
                <ScrapeSourceLabel source={resourceSourceKey(candidate.source)} label={serverLabel(candidate.source_code ?? '', candidate.source)} />
                <ResourceFact icon={RiHardDrive2Line} title={candidate.size ? t('catalog:wantMagnets.sourceSize', { size: candidate.size }) : undefined}>{resourceSize(candidate.size)}</ResourceFact>
                {/* i18n-exempt: 来源给的文件数是内容，只把繁体量词规范成简体 */}
                {candidate.files ? <ResourceFact icon={RiFileList2Line}>{candidate.files.replaceAll('個', '个')}</ResourceFact> : null}
                <ResourceFact icon={RiCalendarLine} title={candidate.source === COMMENT_SOURCE ? t('catalog:wantMagnets.commentDate') : t('catalog:wantMagnets.listedDate')}>{candidate.date ? candidate.date.slice(0, 10) : t('catalog:wantMagnets.unknownDate')}</ResourceFact>
                {candidate.attributes.filter(value => value !== HD_ATTRIBUTE).map((value) => <ResourceFact key={value} icon={RiPriceTag3Line}>{editionText(value)}</ResourceFact>)}
              </div>
            </div>
            <div data-resource-actions="" className="flex flex-wrap gap-2">
              <ButtonLink data-button-link="" variant="secondary" size="small" trailingIcon={RiExternalLinkLine} href={candidate.source_url} target="_blank" rel="noopener noreferrer">
                <span data-external-link-label="">{t('catalog:wantMagnets.linkSource')}</span>
              </ButtonLink>
              <Button variant="secondary" size="small" leadingIcon={RiFileCopyLine} {...busyProps(action.busy === `copy:${candidate.id}`)}
                onClick={() => copy(candidate)}>{t('catalog:wantMagnets.copyLink')}</Button>
              {canDownload(candidate) ?
              <Button variant="primary" size="small" leadingIcon={configured ? providerIcon(configured.key) : RiCloudLine} title={configured ? t('catalog:wantMagnets.downloadTo', { provider: configured.label }) : undefined} disabled={readOnly || !downloads?.available || !configured || added}
                {...busyProps(action.busy === candidate.id)} onClick={() => add(candidate)}>
                {added ? t('catalog:wantMagnets.added') : t('catalog:wantMagnets.addDownload')}
              </Button> : null}
            </div>
          </li>;
        });
        return <>
          <ul className="flex min-w-0 flex-col gap-4">{rows.slice(0, 3)}</ul>
          {rows.length > 3 ? <Disclosure summary={t('catalog:wantMagnets.moreLinks', { count: rows.length - 3 })}>
            <ul className="flex min-w-0 flex-col gap-4">{rows.slice(3)}</ul>
          </Disclosure> : null}
        </>;
      })() : null}
    </div>
  );
}
