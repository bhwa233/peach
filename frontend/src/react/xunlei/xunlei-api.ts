import { useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isOverlayPath, peachHistory } from '@peach/history';
import { apiGet, apiSend } from '../../api';
import { queryClient } from '../query';

export interface XunleiPathMapping {
  nas_prefix: string;
  local_prefix: string;
}

export interface XunleiConfig {
  address: string;
  device_space: string;
  download_dir: string;
  path_mappings: XunleiPathMapping[];
  auto_ingest: boolean;
  skip_existing: boolean;
  filter_small_files: boolean;
  min_file_size_mb: number;
  token_set: boolean;
  configured: boolean;
}

export interface XunleiPeachAsset {
  id: number;
  code: string;
  title: string;
  path: string;
  size: number;
  resolution: string;
  creator?: string;
  followed?: boolean;
}

export type XunleiTaskStatus = 'running' | 'pending' | 'paused' | 'completed' | 'error';
export type XunleiPeachStatus = 'ingested' | 'partial' | 'upgrade' | 'duplicate' | 'ready_to_ingest' | 'untracked' | 'error';

export interface XunleiTask {
  id: string;
  name: string;
  file_name: string;
  task_type: string;
  phase: string;
  status: XunleiTaskStatus;
  progress: number;
  speed: number;
  eta_seconds: number | null;
  file_size: number;
  downloaded_size: number;
  created_time: string;
  updated_time: string;
  url: string;
  info_hash: string;
  nas_path: string;
  local_path: string;
  message: string;
  code: string;
  peach_status: XunleiPeachStatus;
  peach_asset: XunleiPeachAsset | null;
  upgrade_reason?: string;
  intake?: 'stable' | 'multiple' | 'identity' | 'outside' | 'size' | 'missing' | 'failed' | 'duplicate';
  performer?: string;
  followed?: boolean;
}

export interface XunleiSummary {
  total: number;
  running: number;
  completed: number;
  paused: number;
  error: number;
  ready_to_ingest: number;
  ingested: number;
  total_speed: number;
  disk_used: number;
  disk_total: number;
  quota_used: number;
  quota_total: number;
  device_name: string;
  device_space: string;
  download_paths: string[];
  mount_label: string;
}

export interface XunleiTasksResponse {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  error: string;
  config: XunleiConfig;
  summary: XunleiSummary;
  tasks: XunleiTask[];
}

export interface XunleiSubFile {
  name: string;
  file_size: number;
  file_index: number;
}

export interface XunleiResolveItem {
  url: string;
  ok: boolean;
  name: string;
  file_name: string;
  file_size: number;
  file_count: number;
  info_hash: string;
  code: string;
  error: string;
  dedup_status: 'ready' | 'upgrade' | 'too_small' | 'in_peach' | 'in_xunlei' | 'error';
  selected: boolean;
  peach_asset: XunleiPeachAsset | null;
  upgrade_reason?: string;
  performer?: string;
  followed?: boolean;
  sub_files: XunleiSubFile[];
  kept_file_count: number;
  filtered_file_count: number;
  effective_size: number;
  sub_file_index: string;
}

export interface XunleiResolveResponse {
  ok: boolean;
  items: XunleiResolveItem[];
  summary: {
    total: number;
    ready: number;
    upgrade: number;
    filtered: number;
    duplicate: number;
    failed: number;
  };
}

export interface XunleiCheckResponse {
  ok: boolean;
  connected: boolean;
  device_name?: string;
  device_space?: string;
  client_version?: string;
  download_paths?: string[];
  disk_used?: number;
  disk_total?: number;
  quota_used?: number;
  quota_total?: number;
  error: string;
}

export interface XunleiBatchResponse {
  ok: boolean;
  action: string;
  affected: number;
  errors: { id: string; error: string }[];
}

export interface XunleiCreateResponse {
  ok: boolean;
  submitted: number;
  failed: number;
  tasks: XunleiTask[];
  errors: { url: string; error: string }[];
}

export const XUNLEI_TASKS_KEY = ['xunlei', 'tasks'] as const;

// 任务页和作品卡片共用刷新节奏，下载进行中及时更新进度，空闲时减少 NAS 请求。
export function xunleiInterval(query: { state: { data?: XunleiTasksResponse } }) {
  const data = query.state.data;
  if (!data?.configured || !data.connected) return false;
  return data.summary.running > 0 ? 4_000 : 60_000;
}

export const fetchXunleiTasks = (signal?: AbortSignal): Promise<XunleiTasksResponse> =>
  apiGet<XunleiTasksResponse>('/api/xunlei/tasks', signal);

const listenCovered = (notify: () => void) => peachHistory.listen(notify);
const readCovered = () => isOverlayPath(peachHistory.navigation.location.pathname);

export function useXunleiTasks(enabled = true) {
  const covered = useSyncExternalStore(listenCovered, readCovered);
  return useQuery({
    queryKey: XUNLEI_TASKS_KEY,
    queryFn: ({ signal }) => fetchXunleiTasks(signal),
    enabled: enabled && !covered,
    staleTime: query => query.state.data?.summary.running ? 3000 : 60_000,
    refetchInterval: xunleiInterval,
    refetchIntervalInBackground: false,
  });
}

export const prefetchXunleiTasks = (signal?: AbortSignal): Promise<void> =>
  queryClient.prefetchQuery({
    queryKey: XUNLEI_TASKS_KEY,
    queryFn: ({ signal: querySignal }) => fetchXunleiTasks(signal ?? querySignal),
    staleTime: 3_000,
  });

export const saveXunleiConfig = (payload: {
  address: string;
  token?: string;
  clear_token?: boolean;
  device_space?: string;
  download_dir?: string;
  path_mappings?: XunleiPathMapping[];
  auto_ingest?: boolean;
  skip_existing?: boolean;
  check?: boolean;
}) => apiSend<{ ok: boolean; config: XunleiConfig; check?: XunleiCheckResponse }>('/api/configuration/xunlei/save', payload);

export const checkXunleiConnection = (payload: {
  address?: string;
  token?: string;
  device_space?: string;
}) => apiSend<XunleiCheckResponse>('/api/configuration/xunlei/check', payload);

export const resolveXunleiUrls = (
  urls: string[],
  options?: { filter_small_files?: boolean; min_file_size_mb?: number },
) =>
  apiSend<XunleiResolveResponse>('/api/xunlei/resolve', {
    urls,
    ...(options ?? {}),
  });

export const createXunleiTasks = (payload: {
  items: {
    url: string;
    name: string;
    file_name: string;
    file_size: number;
    file_count: number;
    sub_file_index?: string;
  }[];
  target_dir?: string;
  auto_ingest?: boolean;
}) => apiSend<XunleiCreateResponse>('/api/xunlei/tasks', payload);

const LINK_SPLIT_RE = /(?:\r?\n)+|\s+(?=(?:magnet:\?|ed2k:\/\/|https?:\/\/|thunder:\/\/|ftp:\/\/))/i;

export function extractDownloadLinks(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  return Array.from(
    new Set(
      trimmed
        .split(LINK_SPLIT_RE)
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  );
}

export function formatSubFileIndex(indices: number[]): string {
  const ordered = Array.from(new Set(indices.filter((i) => Number.isInteger(i) && i >= 0))).sort(
    (a, b) => a - b,
  );
  if (!ordered.length) return '';
  const ranges: string[] = [];
  let start = ordered[0];
  let end = ordered[0];
  for (let k = 1; k < ordered.length; k += 1) {
    const idx = ordered[k];
    if (idx === end + 1) {
      end = idx;
    } else {
      ranges.push(end > start ? `${start}-${end}` : String(start));
      start = end = idx;
    }
  }
  ranges.push(end > start ? `${start}-${end}` : String(start));
  return ranges.join(',');
}

export const batchXunleiTasks = (payload: {
  action: 'pause' | 'resume' | 'delete' | 'ingest' | 'clear_ingested';
  task_ids?: string[];
  delete_files?: boolean;
}) => apiSend<XunleiBatchResponse>('/api/xunlei/tasks/batch', payload);

export interface ActressCatalogItem {
  key: string;
  asset_id: number | null;
  code: string;
  title: string;
  name: string;
  release_date: string;
  first_seen: string;
  first_seen_raw: string;
  duration: number;
  size: number;
  resolution: string;
  editions: string[];
  status: 'owned' | 'downloading' | 'unowned';
  cover_url: string;
  javdb_url: string;
  dmm_url: string;
  has_magnet?: boolean | null;
  pre_order: boolean;
  release_state: 'released' | 'upcoming' | 'unknown';
  xunlei: {
    task_id: string;
    progress: number;
    speed: number;
    status: string;
    name: string;
  } | null;
}

export interface ActressCatalogResponse {
  ok: boolean;
  performer: string;
  page: number;
  pages: number | null;
  online_loaded: boolean;
  online_total: number | null;
  online_error: string;
  counts: {
    owned: number;
    downloading: number;
    unowned: number;
    all: number;
    ltx: number;
    k4: number;
    uc_cracked: number;
    ordinary: number;
  };
  items: ActressCatalogItem[];
}

export const fetchActressCatalog = (
  name: string,
  includeOnline: boolean,
  source: 'javdb' | 'dmm',
  filters: string,
  page: number,
  signal?: AbortSignal,
) =>
  apiGet<ActressCatalogResponse>(
    `/api/xunlei/actress-catalog?name=${encodeURIComponent(name)}&include_online=${includeOnline ? '1' : '0'}&page=${page}${includeOnline ? `&source=${source}` : ''}${filters ? `&filters=${encodeURIComponent(filters)}` : ''}`,
    signal,
  );

export const revealXunleiLocalPath = (payload: { local_path?: string; nas_path?: string }) =>
  apiSend<{ ok: boolean; path: string }>('/api/xunlei/reveal', payload);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}
