import { IconButton } from '@/components/base/buttons/icon-button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Input } from '@/components/base/input/input';
import { type CSSProperties, useMemo, useState } from 'react';
import { apiGet } from '../../api';
import type { DownloadsSnapshot } from '../bundle';
import { DOWNLOADS_KEY, DOWNLOADS_URL } from '../activity/tasks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RiAddLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiArrowRightUpLine,
  RiBrushLine,
  RiDeleteBinLine,
  RiDownloadCloud2Line,
  RiFolderDownloadLine,
  RiFolderOpenLine,
  RiPauseLine,
  RiPlayLine,
  RiRefreshLine,
  RiSearchLine,
  RiSettings3Line,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { t } from '../../i18n';
import {
  batchXunleiTasks,
  useXunleiTasks,
  formatBytes,
  formatEta,
  formatSpeed,
  revealXunleiLocalPath,
  XUNLEI_TASKS_KEY,
  type XunleiConfig,
  type XunleiSummary,
  type XunleiTask,
} from './xunlei-api';
import { XunleiBatchModal } from './xunlei-batch-modal';
import { XunleiSettingsModal } from './xunlei-settings-modal';

type FilterTab = 'pending' | 'upgrade' | 'duplicates' | 'check' | 'all' | 'running' | 'completed' | 'paused' | 'error';
type SortMode = 'recent' | 'progress' | 'size';

const PAGE_SIZE = 20;

const EMPTY_CONFIG: XunleiConfig = {
  address: '',
  device_space: '',
  download_dir: '',
  path_mappings: [],
  auto_ingest: true,
  skip_existing: true,
  filter_small_files: true,
  min_file_size_mb: 500,
  token_set: false,
  configured: false,
};

const EMPTY_SUMMARY: XunleiSummary = {
  total: 0,
  running: 0,
  completed: 0,
  paused: 0,
  error: 0,
  ready_to_ingest: 0,
  ingested: 0,
  total_speed: 0,
  disk_used: 0,
  disk_total: 0,
  quota_used: 0,
  quota_total: 0,
  device_name: '',
  device_space: '',
  download_paths: [],
  mount_label: '',
};

export interface XunleiPageProps {
  openItem: (id: number) => void;
  receipt: (message: string) => void;
  failure: (action: string, error: unknown) => void;
}

import { ReplacementJobs } from '../follow-feed/replacement-actions';

export function XunleiPage({ openItem, receipt, failure }: XunleiPageProps) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<FilterTab>(() => {
    const view = new URLSearchParams(location.search).get('view');
    return view === 'pending' || view === 'upgrade' || view === 'duplicates' || view === 'check' ? view : 'all';
  });
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('code') ?? '');
  const [onlyUntracked, setOnlyUntracked] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busyAction, setBusyAction] = useState('');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const query = useXunleiTasks();
  const permission = useQuery({ queryKey: DOWNLOADS_KEY,
    queryFn: ({ signal }) => apiGet<DownloadsSnapshot>(`${DOWNLOADS_URL}?limit=50`, signal) });
  const writable = permission.data?.available === true;

  const data = query.data;
  const config = data?.config ?? EMPTY_CONFIG;
  const summary = data?.summary ?? EMPTY_SUMMARY;
  const allTasks = data?.tasks ?? [];

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allTasks.filter((task) => {
      if (tab === 'pending' && task.peach_status !== 'ready_to_ingest' && task.peach_status !== 'partial') return false;
      if (tab === 'upgrade' && !task.upgrade_reason) return false;
      if (tab === 'duplicates' && task.peach_status !== 'duplicate') return false;
      if (tab === 'check' && !(task.status === 'completed' && task.peach_status === 'untracked')) return false;
      if (tab === 'running' && task.status !== 'running' && task.status !== 'pending') return false;
      if (tab === 'completed' && task.status !== 'completed') return false;
      if (tab === 'paused' && task.status !== 'paused') return false;
      if (tab === 'error' && task.status !== 'error') return false;
      if (onlyUntracked && task.peach_status === 'ingested') return false;
      if (q) {
        const hay = `${task.name} ${task.code} ${task.url} ${task.local_path}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorted = [...list];
    if (sortMode === 'progress') {
      sorted.sort((a, b) => b.progress - a.progress);
    } else if (sortMode === 'size') {
      sorted.sort((a, b) => b.file_size - a.file_size);
    } else {
      sorted.sort((a, b) => (b.created_time || '').localeCompare(a.created_time || ''));
    }
    return sorted;
  }, [allTasks, tab, search, onlyUntracked, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageTasks = filteredTasks.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const allOnPageSelected =
    pageTasks.length > 0 && pageTasks.every((task) => selectedIds.has(task.id));

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const task of pageTasks) next.delete(task.id);
      } else {
        for (const task of pageTasks) next.add(task.id);
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: XUNLEI_TASKS_KEY });
  };

  const runBatch = async (
    action: 'pause' | 'resume' | 'delete' | 'ingest' | 'clear_ingested',
    ids: string[] = [],
  ) => {
    if (action !== 'clear_ingested' && !ids.length) return;
    setBusyAction(action);
    try {
      const res = await batchXunleiTasks({
        action,
        task_ids: action === 'clear_ingested' ? undefined : ids,
      });
      if (action === 'delete' || action === 'clear_ingested') {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (action === 'clear_ingested') next.clear();
          else for (const id of ids) next.delete(id);
          return next;
        });
      }
      if (res.affected || !res.errors.length) receipt(t(`manage:xunlei.receipts.${action}`, { count: res.affected }));
      if (res.errors.length) failure(t(`manage:xunlei.batch.${action}`), new Error(res.errors.map(row => row.error).join('\n')));
      if (action === 'ingest' && res.affected) {
        for (const group of ['catalog-grid', 'entity-items', 'xunlei-actress-catalog', 'release-feed', 'release-media']) {
          void qc.invalidateQueries({ queryKey: [group] });
        }
      }
      refresh();
    } catch (err) {
      failure(t(`manage:xunlei.batch.${action}`), err);
    } finally {
      setBusyAction('');
    }
  };

  const handleReveal = async (task: XunleiTask) => {
    try {
      await revealXunleiLocalPath({ local_path: task.local_path, nas_path: task.nas_path });
    } catch (err) {
      failure(t('manage:xunlei.actions.reveal'), err);
    }
  };

  const readyToIngestIds = useMemo(
    () => allTasks.filter((item) => item.peach_status === 'ready_to_ingest' && item.code && !item.peach_asset).map((item) => item.id),
    [allTasks],
  );

  const diskFree = Math.max(0, summary.disk_total - summary.disk_used);
  const diskRatio = summary.disk_total > 0 ? Math.min(100, (summary.disk_used / summary.disk_total) * 100) : 0;

  return (
    <div className="peach-react mx-auto flex w-full max-w-295 flex-col gap-5 px-4 py-6 sm:px-6">
      <ReplacementJobs />
      {/* Header + 3 compact shadcn KPI cards */}
      <div className="flex flex-col gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
              {t('manage:xunlei.title')}
            </h1>
            {data?.configured ? (
              <span
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${
                  data.connected
                    ? 'border-status-lime-text/30 bg-status-lime-background text-status-lime-text'
                    : 'border-status-rose-text/30 bg-status-rose-background text-status-rose-text'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    data.connected ? 'bg-status-lime-text' : 'bg-status-rose-text'
                  }`}
                />
                {data.connected
                  ? `${summary.device_name || 'NAS'} · ${t('manage:xunlei.status.online')}`
                  : t('manage:xunlei.status.offline')}
              </span>
            ) : null}
            {summary.mount_label ? (
              <span className="whitespace-nowrap rounded-md border border-separator-border bg-background-secondary-default px-2 py-0.5 font-mono text-xs text-text-secondary">
                {summary.mount_label}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-text-secondary">{t('manage:xunlei.subtitle')}</p>
        </div>

        <div className="inline-grid grid-cols-2 items-center gap-3 rounded-xl border border-separator-border bg-background-secondary-default p-4 md:grid-cols-3 xl:flex xl:justify-between">
          <div className="min-w-0 px-1">
            <div className="text-caption-2-regular text-text-secondary">{t('manage:xunlei.kpi.speed')}</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-text-primary">
              {formatSpeed(summary.total_speed)}
            </div>
          </div>
          <div className="min-w-0 px-1 max-md:order-last max-md:col-span-2 max-md:border-t max-md:border-separator-border max-md:pt-2 md:border-x md:border-separator-border md:px-5 xl:flex-1">
            <div className="text-caption-2-regular text-text-secondary">{t('manage:xunlei.kpi.diskFree')}</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-text-primary">
              {summary.disk_total > 0
                ? `${formatBytes(diskFree)} / ${formatBytes(summary.disk_total)}`
                : '--'}
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-background-tertiary-default">
              <div
                className="h-full w-(--progress) rounded-full bg-accent-500 transition-all duration-300 ease-out"
                style={{ '--progress': `${diskRatio}%` } as CSSProperties}
              />
            </div>
          </div>
          <div className="min-w-0 px-1">
            <div className="text-caption-2-regular text-text-secondary">{t('manage:xunlei.kpi.overview')}</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-text-primary">
              {t('manage:xunlei.kpi.overviewValue', {
                running: summary.running,
                ready: summary.ready_to_ingest,
              })}
            </div>
          </div>
          <Button
            className="max-xl:col-span-full"
            type="button"
            variant="primary"
            size="small"
            leadingIcon={RiAddLine}
            disabled={!writable || !data?.configured}
            onClick={() => setBatchModalOpen(true)}
          >
            {t('manage:xunlei.actions.batchAdd')}
          </Button>
        </div>
      </div>

      {/* Top action toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Input leadingIcon={RiSearchLine} value={search}
            aria-label={t('manage:xunlei.searchPlaceholder')} placeholder={t('manage:xunlei.searchPlaceholder')}
            onChange={value => { setSearch(value); setPage(1) }} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary.ingested > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="small"
              leadingIcon={RiBrushLine}
              disabled={!writable || busyAction !== ''}
              onClick={() => void runBatch('clear_ingested')}
            >
              {t('manage:xunlei.actions.clearIngested', { count: summary.ingested })}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="small"
            leadingIcon={RiFolderDownloadLine}
            disabled={!readyToIngestIds.length || !writable || busyAction !== ''}
            onClick={() => void runBatch('ingest', readyToIngestIds)}
          >
            {t('manage:xunlei.actions.ingestAllReady', { count: readyToIngestIds.length })}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="small"
            iconOnly
            leadingIcon={RiSettings3Line}
            aria-label={t('manage:xunlei.actions.settings')}
            title={t('manage:xunlei.actions.settings')}
            onClick={() => setSettingsOpen(true)}
          />
        </div>
      </div>

      {permission.error ? <p role="alert">{permission.error.message}</p> :
        permission.data && !writable ? <p role="status" className="text-sm text-status-yellow-text">{t('catalog:actressCatalog.readOnlyDownload')}</p> : null}
      {/* Unconfigured or error banner */}
      {!query.isLoading && !data?.configured ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-separator-border bg-background-secondary-default px-6 py-14 text-center">
          <RiDownloadCloud2Line className="size-10 text-text-secondary" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-primary">
              {t('manage:xunlei.empty.notConfiguredTitle')}
            </h2>
            <p className="max-w-md text-xs text-text-secondary">
              {t('manage:xunlei.empty.notConfiguredBody')}
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            size="small"
            leadingIcon={RiSettings3Line}
            onClick={() => setSettingsOpen(true)}
          >
            {t('manage:xunlei.empty.configureBtn')}
          </Button>
        </div>
      ) : (
        <>
          {data?.error ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-status-rose-text/30 bg-status-rose-background px-4 py-2.5 text-xs text-status-rose-text">
              <span>{data.error}</span>
              <Button type="button" variant="secondary" size="xs" onClick={() => setSettingsOpen(true)}>
                {t('manage:xunlei.actions.settings')}
              </Button>
            </div>
          ) : null}

          {['pending', 'duplicates', 'upgrade', 'check'].includes(tab) && <p className="text-sm text-text-secondary">{t('catalog:organizer.reviewInfo')}</p>}
          {/* Tabs + Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-separator-border bg-background-secondary-default p-1"
            >
              {(
                [
                  ['all', summary.total],
                  ['running', summary.running],
                  ['pending', summary.ready_to_ingest],
                  ['upgrade', allTasks.filter(task => task.upgrade_reason).length],
                  ['duplicates', allTasks.filter(task => task.peach_status === 'duplicate').length],
                  ['check', allTasks.filter(task => task.status === 'completed' && task.peach_status === 'untracked').length],
                  ['completed', summary.completed],
                  ['paused', summary.paused],
                  ['error', summary.error],
                ] as const
              ).map(([key, count]) => {
                const active = tab === key;
                return (
                  <Button size="small" variant={active ? 'secondary' : 'ghost'}
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setTab(key);
                      setPage(1);
                    }}>
                    <span>{t(['pending', 'upgrade', 'duplicates', 'check'].includes(key) ? `catalog:organizer.${key}` : `manage:xunlei.tabs.${key}`)}</span>
                    <span className="tabular-nums text-caption-2-regular opacity-75">{count}</span>
                  </Button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button size="small" variant={onlyUntracked ? 'secondary' : 'ghost'}
                type="button"
                aria-pressed={onlyUntracked}
                onClick={() => {
                  setOnlyUntracked((prev) => !prev);
                  setPage(1);
                }}>
                {t('manage:xunlei.filters.onlyUntracked')}
              </Button>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label={t('manage:xunlei.filters.sortLabel')}
                className="h-8 rounded-md border border-separator-border bg-background-secondary-default px-2.5 text-xs text-text-primary outline-none focus:border-accent-500"
              >
                <option value="recent">{t('manage:xunlei.sort.recent')}</option>
                <option value="progress">{t('manage:xunlei.sort.progress')}</option>
                <option value="size">{t('manage:xunlei.sort.size')}</option>
              </select>

              <Button
                type="button"
                variant="secondary"
                size="small"
                leadingIcon={RiRefreshLine}
                disabled={query.isFetching}
                onClick={refresh}
              >
                {t('manage:xunlei.actions.refresh')}
              </Button>
            </div>
          </div>

          {/* Contextual Bulk Action Bar */}
          {selectedIds.size > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent-500/40 bg-background-secondary-default px-3.5 py-2">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-medium text-text-primary tabular-nums">
                  {t('manage:xunlei.bulk.selected', { count: selectedIds.size })}
                </span>
                <Button size="xs" variant="ghost"
                  type="button"
                  onClick={() => setSelectedIds(new Set())}>
                  {t('manage:xunlei.bulk.clearSelection')}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiPauseLine}
                  disabled={!writable || busyAction !== ''}
                  onClick={() => void runBatch('pause', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.pause')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiPlayLine}
                  disabled={!writable || busyAction !== ''}
                  onClick={() => void runBatch('resume', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.resume')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  leadingIcon={RiFolderDownloadLine}
                  disabled={!writable || busyAction !== ''}
                  onClick={() => void runBatch('ingest', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.ingest')}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="xs"
                  leadingIcon={RiDeleteBinLine}
                  disabled={!writable || busyAction !== ''}
                  onClick={() => void runBatch('delete', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.delete')}
                </Button>
              </div>
            </div>
          ) : null}

          {/* shadcn DataTable */}
          <div className="overflow-hidden rounded-xl border border-separator-border bg-background-secondary-default">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs max-lg:block">
                <thead className="max-lg:block max-lg:[&_th:not(:first-child)]:hidden">
                  <tr className="border-b border-separator-border text-caption-2-regular font-medium text-text-secondary">
                    <th className="w-10 px-3 py-2.5">
                      <Checkbox
                        aria-label={t('manage:xunlei.table.selectAll')}
                        isSelected={allOnPageSelected}
                        onChange={toggleSelectAllOnPage}
                        />
                    </th>
                    <th className="px-3 py-2.5">{t('manage:xunlei.table.task')}</th>
                    <th className="w-48 px-3 py-2.5">{t('manage:xunlei.table.peachStatus')}</th>
                    <th className="w-56 px-3 py-2.5">{t('manage:xunlei.table.progress')}</th>
                    <th className="w-40 px-3 py-2.5">{t('manage:xunlei.table.sizePath')}</th>
                    <th className="w-28 px-3 py-2.5 text-right">{t('manage:xunlei.table.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-separator-border max-lg:block">
                  {query.isLoading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-text-secondary">
                        {t('manage:xunlei.loading')}
                      </td>
                    </tr>
                  ) : pageTasks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-text-secondary">
                        {t('manage:xunlei.empty.noTasks')}
                      </td>
                    </tr>
                  ) : (
                    pageTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        selected={selectedIds.has(task.id)}
                        busy={!writable || busyAction !== ''}
                        onToggle={() => toggleSelectOne(task.id)}
                        onOpenAsset={openItem}
                        onPause={() => void runBatch('pause', [task.id])}
                        onResume={() => void runBatch('resume', [task.id])}
                        onIngest={() => void runBatch('ingest', [task.id])}
                        onReveal={() => void handleReveal(task)}
                        onDelete={() => void runBatch('delete', [task.id])}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Table Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border px-4 py-2.5 text-xs text-text-secondary tabular-nums">
              <span>
                {t('manage:xunlei.table.footerSummary', {
                  total: filteredTasks.length,
                  selected: selectedIds.size,
                })}
              </span>
              <div className="flex items-center gap-2">
                <span>
                  {t('manage:xunlei.table.pageIndicator', { page: safePage, total: totalPages })}
                </span>
                <IconButton size="small" icon={RiArrowLeftSLine}
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label={t('manage:xunlei.table.prevPage')} />
                <IconButton size="small" icon={RiArrowRightSLine}
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label={t('manage:xunlei.table.nextPage')} />
              </div>
            </div>
          </div>
        </>
      )}

      <XunleiBatchModal
        open={batchModalOpen}
        connected={Boolean(data?.connected)}
        config={config}
        summary={summary}
        onClose={() => setBatchModalOpen(false)}
        onSubmitted={(count) => {
          receipt(t('manage:xunlei.receipts.submitted', { count }));
          refresh();
        }}
        onOpenAsset={(id) => {
          setBatchModalOpen(false);
          openItem(id);
        }}
      />

      <XunleiSettingsModal
        open={settingsOpen}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => {
          receipt(t('manage:xunlei.receipts.saved'));
          refresh();
        }}
      />
    </div>
  );
}

function TaskRow({
  task,
  selected,
  busy,
  onToggle,
  onOpenAsset,
  onPause,
  onResume,
  onIngest,
  onReveal,
  onDelete,
}: {
  task: XunleiTask;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpenAsset: (id: number) => void;
  onPause: () => void;
  onResume: () => void;
  onIngest: () => void;
  onReveal: () => void;
  onDelete: () => void;
}) {
  const eta = formatEta(task.eta_seconds);
  const barColor =
    task.status === 'completed'
      ? 'bg-status-lime-text'
      : task.status === 'running'
        ? 'bg-accent-500'
        : task.status === 'error'
          ? 'bg-status-rose-text'
          : 'bg-text-secondary';

  return (
    <tr className="transition-colors duration-150 hover:bg-background-tertiary-default/50 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:py-2 max-lg:[&_td]:py-1.5">
      <td className="px-3 py-3 align-middle max-lg:order-first">
        <Checkbox
          isSelected={selected}
          onChange={onToggle}
          aria-label={task.name}
          />
      </td>
      <td className="min-w-0 px-3 py-3 align-middle max-lg:order-first max-lg:flex-1 lg:max-w-xs">
        <div className="truncate font-medium text-text-primary" title={task.name}>
          {task.name || task.file_name || task.id}
        </div>
        <div className="mt-0.5 flex items-center gap-2 truncate text-caption-2-regular text-text-secondary">
          {task.code ? <span className="font-mono text-text-primary/80">{task.code}</span> : null}
          {task.performer ? (
            <span className="truncate text-text-primary/75">
              {task.performer}
              {task.followed ? ` · ${t('manage:xunlei.peach.followed')}` : ''}
            </span>
          ) : null}
          <span className="truncate">
            {task.url.startsWith('magnet:')
              ? t('manage:xunlei.source.magnet')
              : task.url.startsWith('ed2k:')
                ? t('manage:xunlei.source.ed2k')
                : t('manage:xunlei.source.direct')}
          </span>
        </div>
      </td>

      <td className="px-3 py-3 align-middle max-lg:w-full">
        <div className="flex flex-wrap items-center gap-1.5">
          {task.intake && <span className="w-full text-xs text-text-secondary">{t('catalog:releaseCenter.intake.' + task.intake)}</span>}
          {task.peach_asset && task.peach_status !== 'ingested' ? <details className="min-w-0 text-xs text-text-secondary">
            <summary className="cursor-pointer text-accent-500">{t('catalog:organizer.compare')}</summary>
            <div className="inline-grid w-full gap-2 whitespace-normal break-all py-2">
              <span>{[t('catalog:organizer.old'), formatBytes(task.peach_asset.size), task.peach_asset.resolution, task.peach_asset.path].filter(Boolean).join(' · ')}</span>
              <span>{[t('catalog:organizer.new'), formatBytes(task.file_size), task.name, task.upgrade_reason].filter(Boolean).join(' · ')}</span>
              <Button size="xs" variant="secondary" onClick={() => onOpenAsset(task.peach_asset!.id)}>{t('catalog:actressCatalog.play')}</Button>
              {task.peach_status === 'duplicate' && task.status === 'completed' && task.local_path ?
                <Button size="xs" disabled={busy} onClick={onIngest}>{t('catalog:organizer.keep')}</Button> : null}
            </div>
          </details> : null}
          {task.peach_status === 'ingested' ? (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-status-lime-text/30 bg-status-lime-background px-2 py-0.5 text-caption-2-regular font-medium text-status-lime-text">
                <span className="size-1.5 rounded-full bg-status-lime-text" />
                {t('manage:xunlei.peach.ingested')}
              </span>
              {task.peach_asset ? (
                <Button size="xs" variant="ghost"
                  type="button"
                  onClick={() => onOpenAsset(task.peach_asset!.id)}>
                  {t('manage:xunlei.actions.play')}
                  <RiArrowRightUpLine className="size-3" />
                </Button>
              ) : null}
            </>
          ) : task.peach_status === 'upgrade' ? (
            <>
              <span className="whitespace-nowrap rounded-md border border-accent-500/40 bg-accent-500/15 px-2 py-0.5 text-caption-2-regular font-medium text-accent-400">
                {t('manage:xunlei.peach.upgrade', { reason: task.upgrade_reason || '' })}
              </span>
              {task.peach_asset ? (
                <Button size="xs" variant="ghost"
                  type="button"
                  onClick={() => onOpenAsset(task.peach_asset!.id)}>
                  {t('manage:xunlei.actions.openDetail')}
                  <RiArrowRightUpLine className="size-3" />
                </Button>
              ) : null}
            </>
          ) : task.peach_status === 'duplicate' ? (
            <>
              <span className="whitespace-nowrap rounded-md border border-status-lime-text/30 bg-status-lime-background px-2 py-0.5 text-caption-2-regular font-medium text-status-lime-text">
                {t('manage:xunlei.peach.duplicate')}
              </span>
              {task.peach_asset ? (
                <Button size="xs" variant="ghost"
                  type="button"
                  onClick={() => onOpenAsset(task.peach_asset!.id)}>
                  {t('manage:xunlei.actions.openDetail')}
                  <RiArrowRightUpLine className="size-3" />
                </Button>
              ) : null}
            </>
          ) : task.peach_status === 'ready_to_ingest' || task.peach_status === 'partial' ? (
            <>
              <span className="whitespace-nowrap rounded-md border border-status-yellow-text/30 bg-status-yellow-background px-2 py-0.5 text-caption-2-regular font-medium text-status-yellow-text">
                {task.peach_status === 'partial' ? t('manage:xunlei.peach.partial') : t('manage:xunlei.peach.readyToIngest')}
              </span>
              <Button size="xs" variant="ghost"
                type="button"
                disabled={busy}
                onClick={onIngest}>
                {t('manage:xunlei.actions.ingestNow')}
              </Button>
            </>
          ) : task.peach_status === 'error' ? (
            <span className="whitespace-nowrap rounded-md border border-status-rose-text/30 bg-status-rose-background px-2 py-0.5 text-caption-2-regular font-medium text-status-rose-text">
              {t('manage:xunlei.peach.error')}
            </span>
          ) : (
            <span className="whitespace-nowrap rounded-md border border-separator-border px-2 py-0.5 text-caption-2-regular font-medium text-text-secondary">
              {t('manage:xunlei.peach.untracked')}
            </span>
          )}
        </div>
      </td>

      <td className="px-3 py-3 align-middle max-lg:w-full">
        {task.status === 'error' ? (
          <div className="truncate text-status-rose-text" title={task.message}>
            {task.message || t('manage:xunlei.status.error')}
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-caption-2-regular tabular-nums">
              <span className="font-medium text-text-primary">
                {task.status === 'completed'
                  ? `${t('manage:xunlei.status.completed')} · 100%`
                  : task.status === 'paused'
                    ? `${t('manage:xunlei.status.paused')} · ${task.progress}%`
                    : `${task.progress}%`}
              </span>
              <span className="text-text-secondary">
                {task.status === 'running'
                  ? `${formatSpeed(task.speed)}${eta ? ` · ${eta}` : ''}`
                  : ''}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-background-tertiary-default">
              <div
                className={`h-full w-(--progress) rounded-full transition-all duration-300 ease-out ${barColor}`}
                style={{ '--progress': `${Math.max(0, Math.min(100, task.progress))}%` } as CSSProperties}
              />
            </div>
          </div>
        )}
      </td>

      <td className="px-3 py-3 align-middle tabular-nums">
        <div className="font-medium text-text-primary">{formatBytes(task.file_size)}</div>
        <div
          className="mt-0.5 max-w-40 truncate font-mono text-caption-2-regular text-text-secondary"
          title={task.local_path || task.nas_path}
        >
          {task.local_path || task.nas_path || '--'}
        </div>
      </td>

      <td className="px-3 py-3 text-right align-middle max-lg:ml-auto max-lg:order-first">
        <div className="inline-flex items-center justify-end gap-1">
          {task.status === 'running' || task.status === 'pending' ? (
            <IconButton size="small" icon={RiPauseLine}
              type="button"
              disabled={busy}
              onClick={onPause}
              title={t('manage:xunlei.actions.pause')}
              aria-label={t('manage:xunlei.actions.pause')} />
          ) : task.status === 'paused' || task.status === 'error' ? (
            <IconButton size="small" icon={RiPlayLine}
              type="button"
              disabled={busy}
              onClick={onResume}
              title={t('manage:xunlei.actions.resume')}
              aria-label={t('manage:xunlei.actions.resume')} />
          ) : task.peach_status === 'ready_to_ingest' || task.peach_status === 'partial' ? (
            <IconButton size="small" icon={RiFolderDownloadLine}
              type="button"
              disabled={busy}
              onClick={onIngest}
              title={t('manage:xunlei.actions.ingestNow')}
              aria-label={t('manage:xunlei.actions.ingestNow')} />
          ) : null}

          {task.local_path ? (
            <IconButton size="small" icon={RiFolderOpenLine}
              type="button"
              disabled={busy}
              onClick={onReveal}
              title={t('manage:xunlei.actions.reveal')}
              aria-label={t('manage:xunlei.actions.reveal')} />
          ) : null}

          <IconButton size="small" icon={RiDeleteBinLine}
            type="button"
            disabled={busy}
            onClick={onDelete}
            title={t('manage:xunlei.actions.delete')}
            aria-label={t('manage:xunlei.actions.delete')} />
        </div>
      </td>
    </tr>
  );
}
