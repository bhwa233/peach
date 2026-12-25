import { useMemo, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  RiArrowDownLine,
  RiExternalLinkLine,
  RiLoader4Line,
  RiSearchLine,
  RiSortDesc,
} from '@remixicon/react';
import { cardRatio as layoutRatio } from '@peach/appearance';
import { fmtDur } from '@peach/legacy/core';
import { t } from '../../i18n';
import type { MediaCardLayout } from '../catalog-grid/types';
import { CloudDownloadDialog, type DownloadPrefill } from '../activity/cloud-download-dialog';
import { fetchActressCatalog, type ActressCatalogItem } from '../xunlei/xunlei-api';

export type CatalogScope = 'owned' | 'unowned' | 'all';
export type EditionFilter = 'all' | 'ltx' | '4k' | 'uc_cracked' | 'ordinary';
type SortMode = 'ingested' | 'release';

const EDITION_STYLES: Record<string, { labelKey: string; cls: string }> = {
  ltx: {
    labelKey: 'catalog:actressCatalog.tagLtx',
    cls: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  },
  '4k': {
    labelKey: 'catalog:actressCatalog.tag4k',
    cls: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  uc: {
    labelKey: 'catalog:actressCatalog.tagUc',
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  cracked: {
    labelKey: 'catalog:actressCatalog.tagCracked',
    cls: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  cn: {
    labelKey: 'catalog:actressCatalog.tagCn',
    cls: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
  ordinary: {
    labelKey: 'catalog:actressCatalog.tagOrdinary',
    cls: 'border-neutral-700 bg-neutral-800/90 text-neutral-400',
  },
};

export interface ActressCatalogToolbarProps {
  performer: string;
  ownedCount: number;
  scope: CatalogScope;
  edition: EditionFilter;
  query: string;
  sort: SortMode;
  onlineLoaded: boolean;
  counts?: {
    owned: number;
    unowned: number;
    downloading: number;
    all: number;
    ltx: number;
    k4: number;
    uc_cracked: number;
    ordinary: number;
  };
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
    counts,
    isFetchingOnline,
    onScopeChange,
    onEditionChange,
    onQueryChange,
    onSortChange,
  } = props;
  const showGridControls = scope !== 'owned' || edition !== 'all';
  const ownedTotal = counts?.owned ?? ownedCount;
  const unownedTotal = (counts?.unowned ?? 0) + (counts?.downloading ?? 0);
  const allTotal = counts?.all ?? ownedTotal;

  const scopes: { id: CatalogScope; label: string }[] = [
    { id: 'owned', label: t('catalog:actressCatalog.scopeOwned', { count: ownedTotal }) },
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-900/95 px-3 py-2">
        <div className="flex flex-wrap items-center gap-3">
          {/* 3-way scope segmented control */}
          <div
            role="tablist"
            className="inline-flex items-center rounded-md border border-neutral-800 bg-neutral-950 p-0.5"
          >
            {scopes.map((item) => {
              const active = scope === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onScopeChange(item.id)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                    active
                      ? 'bg-neutral-800 text-text-primary'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <span>{item.label}</span>
                  {isFetchingOnline && active && item.id !== 'owned' ? (
                    <RiLoader4Line className="size-3.5 animate-spin text-accent-400" />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Edition quick filter chips (for owned / all views) */}
          {scope !== 'unowned' ? (
            <div className="flex flex-wrap items-center gap-1">
              {editions.map((ed) => {
                const active = edition === ed.id;
                return (
                  <button
                    key={ed.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onEditionChange(ed.id)}
                    className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                      active
                        ? 'border-accent-500/60 bg-accent-500/15 text-text-primary'
                        : 'border-neutral-800 bg-neutral-950 text-text-secondary hover:border-neutral-700 hover:text-text-primary'
                    }`}
                  >
                    {ed.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Right search & sort controls when custom full-catalog grid is active */}
        {showGridControls ? (
          <div className="flex items-center gap-2">
            <div className="relative">
              <RiSearchLine className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-secondary" />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder={t('catalog:actressCatalog.searchPlaceholder')}
                className="h-7 w-44 rounded-md border border-neutral-800 bg-neutral-950 pl-7 pr-2.5 text-xs text-text-primary outline-none transition-colors duration-150 focus:border-accent-500"
              />
            </div>
            <button
              type="button"
              onClick={() => onSortChange(sort === 'ingested' ? 'release' : 'ingested')}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-neutral-800 bg-neutral-950 px-2.5 text-xs text-text-secondary transition-colors duration-150 hover:border-neutral-700 hover:text-text-primary"
            >
              <RiSortDesc className="size-3.5" />
              <span>
                {sort === 'ingested'
                  ? t('catalog:actressCatalog.sortIngested')
                  : t('catalog:actressCatalog.sortRelease')}
              </span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface ActressCatalogGridProps {
  performer: string;
  layout: MediaCardLayout;
  scope: CatalogScope;
  edition: EditionFilter;
  query: string;
  sort: SortMode;
  onOpenAsset(assetId: number, code: string, title: string, anchor: HTMLElement): void;
  receipt(message: string): void;
}

export function useActressCatalogQuery(performer: string, enabled: boolean, includeOnline: boolean) {
  return useQuery({
    queryKey: ['xunlei-actress-catalog', performer, includeOnline ? 'full' : 'local'],
    queryFn: ({ signal }) => fetchActressCatalog(performer, includeOnline, signal),
    enabled: Boolean(performer) && enabled,
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
  });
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
  const { performer, layout, scope, edition, query, sort, onOpenAsset, receipt } = props;
  const includeOnline = scope !== 'owned';
  const catalogQuery = useActressCatalogQuery(performer, true, includeOnline);
  const [downloadPrefill, setDownloadPrefill] = useState<DownloadPrefill | null>(null);
  const ratio = layoutRatio(layout);

  const visible = useMemo(() => {
    const items = catalogQuery.data?.items ?? [];
    const needle = query.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (scope === 'owned' && item.status !== 'owned') return false;
      if (scope === 'unowned' && item.status === 'owned') return false;
      if (!matchesEdition(item, edition)) return false;
      if (needle) {
        const hay = `${item.code} ${item.title} ${item.name}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sort === 'ingested') {
        const fa = a.first_seen_raw || a.first_seen || '';
        const fb = b.first_seen_raw || b.first_seen || '';
        if (fa !== fb) return fb.localeCompare(fa);
      }
      return (b.release_date || '').localeCompare(a.release_date || '');
    });
  }, [catalogQuery.data, scope, edition, query, sort]);

  return (
    <div className="peach-react flex flex-col gap-3">
      {catalogQuery.isPending ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-neutral-800 bg-neutral-900/60 py-14 text-sm text-text-secondary">
          <RiLoader4Line className="size-4 animate-spin text-accent-400" />
          <span>{t('catalog:actressCatalog.loadingOnline')}</span>
        </div>
      ) : catalogQuery.data?.online_error && scope !== 'owned' && visible.length === 0 ? (
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-6 text-center text-sm text-text-secondary">
          {catalogQuery.data.online_error}
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 py-12 text-center text-sm text-text-secondary">
          {t('catalog:actressCatalog.empty')}
        </div>
      ) : (
        <div data-media-grid="" data-catalog-view-mode="cards">
          {visible.map((item) => {
            const isOwned = item.status === 'owned' && item.asset_id != null;
            const isDownloading = item.status === 'downloading';
            const isOrdinary = isOwned && item.editions.includes('ordinary');
            const showSearchAction = !isOwned || isOrdinary;
            return (
              <article
                key={item.key}
                className="group flex flex-col overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 transition-colors duration-150 hover:border-neutral-700"
              >
                {/* Cover image preserving original Peach cardRatio */}
                <div
                  role={isOwned ? 'button' : undefined}
                  tabIndex={isOwned ? 0 : undefined}
                  onClick={(e) => {
                    if (isOwned && item.asset_id != null) {
                      onOpenAsset(item.asset_id, item.code, item.title, e.currentTarget);
                    }
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && isOwned && item.asset_id != null) {
                      e.preventDefault();
                      onOpenAsset(item.asset_id, item.code, item.title, e.currentTarget);
                    }
                  }}
                  style={{ aspectRatio: String(ratio) } as CSSProperties}
                  className={`relative w-full overflow-hidden bg-neutral-950 ${isOwned ? 'cursor-pointer' : ''}`}
                >
                  {item.cover_url ? (
                    <img
                      src={item.cover_url}
                      alt={item.title || item.code}
                      loading="lazy"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        const natRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
                        img.style.objectPosition = natRatio > 1.2 && natRatio < 1.65 ? '100% 22%' : '50% 20%';
                      }}
                      className={`h-full w-full object-cover object-right-top transition-opacity duration-150 ${
                        item.status === 'unowned' ? 'opacity-75 group-hover:opacity-95' : ''
                      }`}
                    />
                  ) : null}

                  {/* Top-left download status pill */}
                  <div className="absolute left-2 top-2">
                    {isOwned ? (
                      <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-neutral-950/85 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                        <span className="size-1.5 rounded-full bg-emerald-400" />
                        {t('catalog:actressCatalog.statusOwned')}
                      </span>
                    ) : isDownloading ? (
                      <span className="inline-flex items-center gap-1 rounded border border-accent-500/45 bg-accent-600/90 px-2 py-0.5 text-[11px] font-medium text-white tabular-nums">
                        <RiArrowDownLine className="size-3" />
                        {t('catalog:actressCatalog.statusDownloading', {
                          progress: item.xunlei?.progress ?? 0,
                        })}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded border border-neutral-700 bg-neutral-950/85 px-2 py-0.5 text-[11px] font-medium text-neutral-400">
                        {item.pre_order
                          ? t('catalog:actressCatalog.preOrder')
                          : t('catalog:actressCatalog.statusUnowned')}
                      </span>
                    )}
                  </div>

                  {/* Bottom-right duration / release date pill */}
                  {item.duration > 0 || item.release_date ? (
                    <span className="absolute bottom-2 right-2 rounded bg-neutral-950/85 px-1.5 py-0.5 font-mono text-[11px] text-neutral-200 tabular-nums">
                      {item.duration > 0 ? fmtDur(item.duration) : item.release_date}
                    </span>
                  ) : null}
                </div>

                {/* Card footer */}
                <div className="flex flex-1 flex-col justify-between gap-1.5 p-3">
                  <div className="flex flex-col gap-1">
                    {/* Row 1: Release code + stackable edition badges */}
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate font-mono text-xs font-semibold text-text-primary">
                        {item.code || item.name}
                      </span>
                      {item.editions.length > 0 ? (
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                          {item.editions.map((ed) => {
                            const meta = EDITION_STYLES[ed];
                            if (!meta) return null;
                            return (
                              <span
                                key={ed}
                                className={`inline-flex items-center rounded border px-1.5 py-0 text-[10px] font-semibold leading-4 ${meta.cls}`}
                              >
                                {t(meta.labelKey)}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>

                    {/* Row 2: 1-line truncated title */}
                    <p
                      title={item.title}
                      className="truncate text-xs text-text-secondary"
                    >
                      {item.title}
                    </p>
                  </div>

                  {/* Row 3: Ingested date + Release date + quick actions */}
                  <div className="flex items-center justify-between gap-2 border-t border-neutral-800/80 pt-2 text-[11px] text-text-secondary tabular-nums">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      {isOwned && item.first_seen ? (
                        <span className="text-neutral-300">
                          {t('catalog:actressCatalog.ingestedDate', { date: item.first_seen })}
                        </span>
                      ) : isDownloading ? (
                        <span className="text-accent-400">
                          {t('catalog:actressCatalog.downloadingHint')}
                        </span>
                      ) : null}
                      {item.release_date ? (
                        <span>
                          {t('catalog:actressCatalog.releaseDate', { date: item.release_date })}
                        </span>
                      ) : null}
                    </div>

                    {showSearchAction && item.code ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDownloadPrefill({
                              code: item.code,
                              title: item.title,
                              performers: performer,
                              release_date: item.release_date,
                              origin: `performer:${item.code}`,
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-accent-400 transition-colors hover:text-accent-300"
                        >
                          <RiSearchLine className="size-3" />
                          <span>{t('catalog:actressCatalog.findResources')}</span>
                        </button>
                        {item.javdb_url ? (
                          <a
                            href={item.javdb_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={t('catalog:actressCatalog.openJavdb')}
                            className="inline-flex items-center text-text-secondary transition-colors hover:text-text-primary"
                          >
                            <RiExternalLinkLine className="size-3" />
                          </a>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CloudDownloadDialog
        prefill={downloadPrefill}
        close={() => setDownloadPrefill(null)}
        receipt={receipt}
        provider="xunlei"
      />
    </div>
  );
}
