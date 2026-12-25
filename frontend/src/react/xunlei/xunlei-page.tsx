import { useMemo, useState } from 'react';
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
  fetchXunleiTasks,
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

type FilterTab = 'all' | 'running' | 'completed' | 'paused' | 'error';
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

export function XunleiPage({ openItem, receipt, failure }: XunleiPageProps) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [onlyUntracked, setOnlyUntracked] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busyAction, setBusyAction] = useState('');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const query = useQuery({
    queryKey: XUNLEI_TASKS_KEY,
    queryFn: ({ signal }) => fetchXunleiTasks(signal),
    refetchInterval: (q) => {
      const data = q.state.data;
      if (!data?.configured || !data?.connected) return false;
      return data.summary.running > 0 ? 4_000 : 15_000;
    },
    refetchIntervalInBackground: false,
  });

  const data = query.data;
  const config = data?.config ?? EMPTY_CONFIG;
  const summary = data?.summary ?? EMPTY_SUMMARY;
  const allTasks = data?.tasks ?? [];

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allTasks.filter((task) => {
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
      if (res.errors.length > 0 && res.affected === 0) {
        failure(t(`manage:xunlei.batch.${action}`), new Error(res.errors[0].error));
      } else {
        receipt(t(`manage:xunlei.receipts.${action}`, { count: res.affected }));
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
    () => allTasks.filter((item) => item.peach_status === 'ready_to_ingest').map((item) => item.id),
    [allTasks],
  );

  const diskFree = Math.max(0, summary.disk_total - summary.disk_used);
  const diskRatio = summary.disk_total > 0 ? Math.min(100, (summary.disk_used / summary.disk_total) * 100) : 0;

  return (
    <div className="peach-react mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 py-6 sm:px-6">
      {/* Header + 3 compact shadcn KPI cards */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
              {t('manage:xunlei.title')}
            </h1>
            {data?.configured ? (
              <span
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${
                  data.connected
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                    : 'border-red-500/30 bg-red-500/10 text-red-400'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    data.connected ? 'bg-emerald-400' : 'bg-red-400'
                  }`}
                />
                {data.connected
                  ? `${summary.device_name || 'NAS'} · ${t('manage:xunlei.status.online')}`
                  : t('manage:xunlei.status.offline')}
              </span>
            ) : null}
            {summary.mount_label ? (
              <span className="whitespace-nowrap rounded-md border border-neutral-800 bg-neutral-900 px-2 py-0.5 font-mono text-xs text-text-secondary">
                {summary.mount_label}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-text-secondary">{t('manage:xunlei.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-stretch gap-2.5">
          <div className="min-w-[132px] rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2.5">
            <div className="text-[11px] text-text-secondary">{t('manage:xunlei.kpi.speed')}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-text-primary">
              {formatSpeed(summary.total_speed)}
            </div>
          </div>
          <div className="min-w-[164px] rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2.5">
            <div className="text-[11px] text-text-secondary">{t('manage:xunlei.kpi.diskFree')}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-text-primary">
              {summary.disk_total > 0
                ? `${formatBytes(diskFree)} / ${formatBytes(summary.disk_total)}`
                : '--'}
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-neutral-800">
              <div
                className="h-full rounded-full bg-accent-500 transition-[width] duration-300 ease-out"
                style={{ width: `${diskRatio}%` }}
              />
            </div>
          </div>
          <div className="min-w-[164px] rounded-lg border border-neutral-800 bg-neutral-900 px-3.5 py-2.5">
            <div className="text-[11px] text-text-secondary">{t('manage:xunlei.kpi.overview')}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-text-primary">
              {t('manage:xunlei.kpi.overviewValue', {
                running: summary.running,
                ready: summary.ready_to_ingest,
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Top action toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <RiSearchLine className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-secondary" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t('manage:xunlei.searchPlaceholder')}
            className="h-9 w-full rounded-md border border-neutral-800 bg-neutral-900 pr-3 pl-9 text-xs text-text-primary outline-none transition-colors duration-150 focus:border-accent-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary.ingested > 0 ? (
            <Button
              type="button"
              variant="secondary"
              size="small"
              leadingIcon={RiBrushLine}
              disabled={busyAction !== ''}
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
            disabled={!readyToIngestIds.length || busyAction !== ''}
            onClick={() => void runBatch('ingest', readyToIngestIds)}
          >
            {t('manage:xunlei.actions.ingestAllReady', { count: readyToIngestIds.length })}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="small"
            leadingIcon={RiAddLine}
            disabled={!data?.configured}
            onClick={() => setBatchModalOpen(true)}
          >
            {t('manage:xunlei.actions.batchAdd')}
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

      {/* Unconfigured or error banner */}
      {!query.isLoading && !data?.configured ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-neutral-800 bg-neutral-900 px-6 py-14 text-center">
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
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              <span>{data.error}</span>
              <Button type="button" variant="secondary" size="xs" onClick={() => setSettingsOpen(true)}>
                {t('manage:xunlei.actions.settings')}
              </Button>
            </div>
          ) : null}

          {/* Tabs + Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              className="inline-flex items-center rounded-md border border-neutral-800 bg-neutral-900 p-1"
            >
              {(
                [
                  ['all', summary.total],
                  ['running', summary.running],
                  ['completed', summary.completed],
                  ['paused', summary.paused],
                  ['error', summary.error],
                ] as const
              ).map(([key, count]) => {
                const active = tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setTab(key);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-neutral-800 text-text-primary'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <span>{t(`manage:xunlei.tabs.${key}`)}</span>
                    <span className="tabular-nums text-[11px] opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={onlyUntracked}
                onClick={() => {
                  setOnlyUntracked((prev) => !prev);
                  setPage(1);
                }}
                className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors duration-150 ${
                  onlyUntracked
                    ? 'border-accent-500 bg-accent-500/15 text-accent-400'
                    : 'border-neutral-800 bg-neutral-900 text-text-secondary hover:text-text-primary'
                }`}
              >
                {t('manage:xunlei.filters.onlyUntracked')}
              </button>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label={t('manage:xunlei.filters.sortLabel')}
                className="h-8 rounded-md border border-neutral-800 bg-neutral-900 px-2.5 text-xs text-text-primary outline-none focus:border-accent-500"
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent-500/40 bg-neutral-900 px-3.5 py-2 animate-[shadcn-slide-down_150ms_cubic-bezier(0.16,1,0.3,1)]">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-medium text-text-primary tabular-nums">
                  {t('manage:xunlei.bulk.selected', { count: selectedIds.size })}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-text-secondary hover:text-text-primary"
                >
                  {t('manage:xunlei.bulk.clearSelection')}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiPauseLine}
                  disabled={busyAction !== ''}
                  onClick={() => void runBatch('pause', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.pause')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiPlayLine}
                  disabled={busyAction !== ''}
                  onClick={() => void runBatch('resume', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.resume')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  leadingIcon={RiFolderDownloadLine}
                  disabled={busyAction !== ''}
                  onClick={() => void runBatch('ingest', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.ingest')}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="xs"
                  leadingIcon={RiDeleteBinLine}
                  disabled={busyAction !== ''}
                  onClick={() => void runBatch('delete', Array.from(selectedIds))}
                >
                  {t('manage:xunlei.batch.delete')}
                </Button>
              </div>
            </div>
          ) : null}

          {/* shadcn DataTable */}
          <div className="overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900/70">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-800 text-[11px] font-medium text-text-secondary">
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={t('manage:xunlei.table.selectAll')}
                        checked={allOnPageSelected}
                        onChange={toggleSelectAllOnPage}
                        className="size-4 accent-[var(--color-accent-500)]"
                      />
                    </th>
                    <th className="px-3 py-2.5">{t('manage:xunlei.table.task')}</th>
                    <th className="w-48 px-3 py-2.5">{t('manage:xunlei.table.peachStatus')}</th>
                    <th className="w-56 px-3 py-2.5">{t('manage:xunlei.table.progress')}</th>
                    <th className="w-40 px-3 py-2.5">{t('manage:xunlei.table.sizePath')}</th>
                    <th className="w-28 px-3 py-2.5 text-right">{t('manage:xunlei.table.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800">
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
                        busy={busyAction !== ''}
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
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-800 px-4 py-2.5 text-xs text-text-secondary tabular-nums">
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
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label={t('manage:xunlei.table.prevPage')}
                  className="flex size-7 items-center justify-center rounded-md border border-neutral-800 hover:bg-neutral-800 disabled:opacity-40"
                >
                  <RiArrowLeftSLine className="size-4" />
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label={t('manage:xunlei.table.nextPage')}
                  className="flex size-7 items-center justify-center rounded-md border border-neutral-800 hover:bg-neutral-800 disabled:opacity-40"
                >
                  <RiArrowRightSLine className="size-4" />
                </button>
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
      ? 'bg-emerald-500'
      : task.status === 'running'
        ? 'bg-accent-500'
        : task.status === 'error'
          ? 'bg-red-500'
          : 'bg-neutral-500';

  return (
    <tr className="transition-colors duration-150 hover:bg-background-tertiary-default/50">
      <td className="px-3 py-3 align-middle">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          aria-label={task.name}
          className="size-4 accent-[var(--color-accent-500)]"
        />
      </td>
      <td className="max-w-[340px] px-3 py-3 align-middle">
        <div className="truncate font-medium text-text-primary" title={task.name}>
          {task.name || task.file_name || task.id}
        </div>
        <div className="mt-0.5 flex items-center gap-2 truncate text-[11px] text-text-secondary">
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

      <td className="px-3 py-3 align-middle">
        <div className="flex flex-wrap items-center gap-1.5">
          {task.peach_status === 'ingested' ? (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                <span className="size-1.5 rounded-full bg-emerald-400" />
                {t('manage:xunlei.peach.ingested')}
              </span>
              {task.peach_asset ? (
                <button
                  type="button"
                  onClick={() => onOpenAsset(task.peach_asset!.id)}
                  className="inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] text-accent-400 hover:underline"
                >
                  {t('manage:xunlei.actions.play')}
                  <RiArrowRightUpLine className="size-3" />
                </button>
              ) : null}
            </>
          ) : task.peach_status === 'upgrade' ? (
            <>
              <span className="whitespace-nowrap rounded-md border border-accent-500/40 bg-accent-500/15 px-2 py-0.5 text-[11px] font-medium text-accent-400">
                {t('manage:xunlei.peach.upgrade', { reason: task.upgrade_reason || '' })}
              </span>
              {task.peach_asset ? (
                <button
                  type="button"
                  onClick={() => onOpenAsset(task.peach_asset!.id)}
                  className="inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] text-text-secondary hover:text-text-primary"
                >
                  {t('manage:xunlei.actions.openDetail')}
                  <RiArrowRightUpLine className="size-3" />
                </button>
              ) : null}
            </>
          ) : task.peach_status === 'duplicate' ? (
            <>
              <span className="whitespace-nowrap rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                {t('manage:xunlei.peach.duplicate')}
              </span>
              {task.peach_asset ? (
                <button
                  type="button"
                  onClick={() => onOpenAsset(task.peach_asset!.id)}
                  className="inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] text-text-secondary hover:text-text-primary"
                >
                  {t('manage:xunlei.actions.openDetail')}
                  <RiArrowRightUpLine className="size-3" />
                </button>
              ) : null}
            </>
          ) : task.peach_status === 'ready_to_ingest' ? (
            <>
              <span className="whitespace-nowrap rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                {t('manage:xunlei.peach.readyToIngest')}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={onIngest}
                className="whitespace-nowrap rounded-md border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[11px] text-text-primary hover:bg-neutral-800 disabled:opacity-40"
              >
                {t('manage:xunlei.actions.ingestNow')}
              </button>
            </>
          ) : task.peach_status === 'error' ? (
            <span className="whitespace-nowrap rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-400">
              {t('manage:xunlei.peach.error')}
            </span>
          ) : (
            <span className="whitespace-nowrap rounded-md border border-neutral-800 px-2 py-0.5 text-[11px] font-medium text-text-secondary">
              {t('manage:xunlei.peach.untracked')}
            </span>
          )}
        </div>
      </td>

      <td className="px-3 py-3 align-middle">
        {task.status === 'error' ? (
          <div className="truncate text-red-400" title={task.message}>
            {task.message || t('manage:xunlei.status.error')}
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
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
                className={`h-full rounded-full transition-[width] duration-300 ease-out ${barColor}`}
                style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }}
              />
            </div>
          </div>
        )}
      </td>

      <td className="px-3 py-3 align-middle tabular-nums">
        <div className="font-medium text-text-primary">{formatBytes(task.file_size)}</div>
        <div
          className="mt-0.5 max-w-[160px] truncate font-mono text-[11px] text-text-secondary"
          title={task.local_path || task.nas_path}
        >
          {task.local_path || task.nas_path || '--'}
        </div>
      </td>

      <td className="px-3 py-3 text-right align-middle">
        <div className="inline-flex items-center justify-end gap-1">
          {task.status === 'running' || task.status === 'pending' ? (
            <button
              type="button"
              disabled={busy}
              onClick={onPause}
              title={t('manage:xunlei.actions.pause')}
              aria-label={t('manage:xunlei.actions.pause')}
              className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-text-primary disabled:opacity-40"
            >
              <RiPauseLine className="size-4" />
            </button>
          ) : task.status === 'paused' || task.status === 'error' ? (
            <button
              type="button"
              disabled={busy}
              onClick={onResume}
              title={t('manage:xunlei.actions.resume')}
              aria-label={t('manage:xunlei.actions.resume')}
              className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-text-primary disabled:opacity-40"
            >
              <RiPlayLine className="size-4" />
            </button>
          ) : task.peach_status === 'ready_to_ingest' ? (
            <button
              type="button"
              disabled={busy}
              onClick={onIngest}
              title={t('manage:xunlei.actions.ingestNow')}
              aria-label={t('manage:xunlei.actions.ingestNow')}
              className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-text-primary disabled:opacity-40"
            >
              <RiFolderDownloadLine className="size-4" />
            </button>
          ) : null}

          {task.local_path ? (
            <button
              type="button"
              disabled={busy}
              onClick={onReveal}
              title={t('manage:xunlei.actions.reveal')}
              aria-label={t('manage:xunlei.actions.reveal')}
              className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-text-primary disabled:opacity-40"
            >
              <RiFolderOpenLine className="size-4" />
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            title={t('manage:xunlei.actions.delete')}
            aria-label={t('manage:xunlei.actions.delete')}
            className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-red-400 disabled:opacity-40"
          >
            <RiDeleteBinLine className="size-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}
