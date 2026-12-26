import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import {
  RiArrowRightUpLine,
  RiClipboardLine,
  RiCloseLine,
  RiDeleteBack2Line,
  RiFlashlightLine,
} from '@remixicon/react';
import { Button as AriaButton, Input as AriaInput, TextArea } from 'react-aria-components';
import { Button } from '@/components/base/buttons/button';
import { errorMessage } from '../../api';
import { t } from '../../i18n';
import {
  createXunleiTasks,
  extractDownloadLinks,
  formatBytes,
  formatSubFileIndex,
  resolveXunleiUrls,
  type XunleiConfig,
  type XunleiResolveItem,
  type XunleiSummary,
} from './xunlei-api';

interface XunleiBatchModalProps {
  open: boolean;
  connected: boolean;
  config: XunleiConfig;
  summary: XunleiSummary;
  onClose: () => void;
  onSubmitted: (count: number) => void;
  onOpenAsset: (assetId: number) => void;
}

const SIZE_THRESHOLD_OPTIONS = [200, 500, 1024, 2048] as const;

interface EvaluatedItem {
  raw: XunleiResolveItem;
  status: 'ready' | 'upgrade' | 'too_small' | 'in_peach' | 'in_xunlei' | 'error';
  effectiveSize: number;
  keptCount: number;
  filteredCount: number;
  subFileIndex: string;
}

function evaluateItem(
  item: XunleiResolveItem,
  filterSmall: boolean,
  minSizeMb: number,
): EvaluatedItem {
  if (!item.ok) {
    return {
      raw: item,
      status: 'error',
      effectiveSize: 0,
      keptCount: 0,
      filteredCount: 0,
      subFileIndex: '',
    };
  }
  const minBytes = filterSmall ? Math.max(0, minSizeMb) * 1024 * 1024 : 0;
  const subFiles = item.sub_files ?? [];
  let tooSmall = false;
  let effectiveSize = item.file_size || 0;
  let keptCount = item.file_count || 1;
  let filteredCount = 0;
  let subFileIndex = '';

  if (minBytes > 0) {
    if (subFiles.length > 0) {
      const kept = subFiles.filter((sf) => sf.file_size >= minBytes);
      filteredCount = Math.max(0, subFiles.length - kept.length);
      keptCount = kept.length;
      if (kept.length === 0) {
        tooSmall = true;
      } else if (filteredCount > 0) {
        effectiveSize = kept.reduce((acc, sf) => acc + sf.file_size, 0);
        const indices = kept.map((sf) => sf.file_index).filter((idx) => idx >= 0);
        subFileIndex = formatSubFileIndex(indices);
      }
    } else if (item.file_size > 0 && item.file_size < minBytes) {
      tooSmall = true;
    }
  }

  let status: EvaluatedItem['status'] = 'ready';
  if (tooSmall) {
    status = 'too_small';
  } else if (item.dedup_status === 'upgrade' && item.upgrade_reason) {
    status = 'upgrade';
  } else if (item.peach_asset) {
    status = 'in_peach';
  } else if (item.dedup_status === 'in_xunlei') {
    status = 'in_xunlei';
  }

  return { raw: item, status, effectiveSize, keptCount, filteredCount, subFileIndex };
}

function defaultSelected(ev: EvaluatedItem, skipExisting: boolean): boolean {
  if (ev.status === 'error' || ev.status === 'too_small') return false;
  if (ev.status === 'upgrade') return true;
  if (skipExisting && (ev.status === 'in_peach' || ev.status === 'in_xunlei')) return false;
  return true;
}

export function XunleiBatchModal({
  open,
  connected,
  config,
  summary,
  onClose,
  onSubmitted,
  onOpenAsset,
}: XunleiBatchModalProps) {
  const [rawText, setRawText] = useState('');
  const [items, setItems] = useState<XunleiResolveItem[]>([]);
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const [filterSmall, setFilterSmall] = useState(config.filter_small_files ?? true);
  const [minSizeMb, setMinSizeMb] = useState(config.min_file_size_mb || 500);
  const [skipExisting, setSkipExisting] = useState(config.skip_existing);
  const [autoIngest, setAutoIngest] = useState(config.auto_ingest);
  const [targetDir, setTargetDir] = useState(config.download_dir || summary.download_paths[0] || '');
  const [resolving, setResolving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const resolveSeqRef = useRef(0);

  const parsedLines = useMemo(() => extractDownloadLinks(rawText), [rawText]);

  const dirOptions = useMemo(() => {
    const set = new Set<string>();
    if (config.download_dir) set.add(config.download_dir);
    for (const p of summary.download_paths) {
      if (p) set.add(p);
    }
    return Array.from(set);
  }, [config.download_dir, summary.download_paths]);

  const evaluated = useMemo(
    () => items.map((item) => evaluateItem(item, filterSmall, minSizeMb)),
    [items, filterSmall, minSizeMb],
  );

  const recomputeSelection = useCallback(
    (
      list: XunleiResolveItem[],
      nextFilterSmall: boolean,
      nextMinSizeMb: number,
      nextSkipExisting: boolean,
    ) => {
      const next: Record<string, boolean> = {};
      for (const item of list) {
        next[item.url] = defaultSelected(evaluateItem(item, nextFilterSmall, nextMinSizeMb), nextSkipExisting);
      }
      setSelectedMap(next);
    },
    [],
  );

  const runResolve = useCallback(
    async (urls: string[]) => {
      if (!urls.length) return;
      const seq = ++resolveSeqRef.current;
      setError('');
      setResolving(true);
      try {
        const res = await resolveXunleiUrls(urls, {
          filter_small_files: filterSmall,
          min_file_size_mb: minSizeMb,
        });
        if (resolveSeqRef.current !== seq) return;

        // Merge newly resolved items into staging queue (deduplicated by url / info_hash)
        const resolvedOkUrls = new Set(res.items.filter((it) => it.ok).map((it) => it.url));
        setItems((prev) => {
          const map = new Map<string, XunleiResolveItem>();
          for (const existing of prev) map.set(existing.url, existing);
          for (const incoming of res.items) map.set(incoming.url, incoming);
          return Array.from(map.values());
        });
        setSelectedMap((prev) => {
          const next = { ...prev };
          for (const incoming of res.items) {
            next[incoming.url] = defaultSelected(evaluateItem(incoming, filterSmall, minSizeMb), skipExisting);
          }
          return next;
        });

        // Remove recognized links from the textarea automatically so it's ready for next paste
        if (resolvedOkUrls.size > 0) {
          setRawText((current) => {
            const remaining = extractDownloadLinks(current).filter((u) => !resolvedOkUrls.has(u));
            return remaining.join('\n');
          });
        }
      } catch (err) {
        if (resolveSeqRef.current !== seq) return;
        setError(errorMessage(err));
      } finally {
        if (resolveSeqRef.current === seq) {
          setResolving(false);
        }
      }
    },
    [filterSmall, minSizeMb, skipExisting],
  );

  useEffect(() => {
    if (!open) return;
    setFilterSmall(config.filter_small_files ?? true);
    setMinSizeMb(config.min_file_size_mb || 500);
    setSkipExisting(config.skip_existing);
    setAutoIngest(config.auto_ingest);
    setTargetDir((prev) => prev || config.download_dir || summary.download_paths[0] || '');
    setError('');
  }, [open, config, summary.download_paths]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handlePasteButton = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) return;
      const nextText = rawText.trim() ? `${rawText.trim()}\n${clip.trim()}` : clip.trim();
      setRawText(nextText);
      const links = extractDownloadLinks(nextText);
      if (links.length) void runResolve(links);
    } catch {
      setError(t('manage:xunlei.modal.clipboardDenied'));
    }
  };

  const handleTextareaPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (!pasted.trim()) return;
    event.preventDefault();
    const el = event.currentTarget;
    const start = el.selectionStart ?? rawText.length;
    const end = el.selectionEnd ?? rawText.length;
    const nextText = `${rawText.slice(0, start)}${pasted}${rawText.slice(end)}`;
    setRawText(nextText);
    const links = extractDownloadLinks(nextText);
    if (links.length) void runResolve(links);
  };

  const removeStagedItem = (url: string) => {
    setItems((prev) => prev.filter((it) => it.url !== url));
    setSelectedMap((prev) => {
      const next = { ...prev };
      delete next[url];
      return next;
    });
  };

  const selectedEvaluated = evaluated.filter((ev) => ev.raw.ok && selectedMap[ev.raw.url]);
  const totalBytes = selectedEvaluated.reduce((sum, ev) => sum + (ev.effectiveSize || 0), 0);
  const readyCount = evaluated.filter((ev) => ev.status === 'ready').length;
  const upgradeCount = evaluated.filter((ev) => ev.status === 'upgrade').length;
  const filteredCount = evaluated.filter((ev) => ev.status === 'too_small').length;
  const dupCount = evaluated.filter((ev) => ev.status === 'in_peach' || ev.status === 'in_xunlei').length;
  const failedCount = evaluated.filter((ev) => ev.status === 'error').length;
  const skippedCount = Math.max(0, evaluated.length - selectedEvaluated.length);

  const handleSubmit = async () => {
    const toSubmit = selectedEvaluated.length
      ? selectedEvaluated.map((ev) => ({
          url: ev.raw.url,
          name: ev.raw.name,
          file_name: ev.raw.file_name,
          file_size: ev.effectiveSize,
          file_count: ev.keptCount,
          sub_file_index: ev.subFileIndex || undefined,
        }))
      : !items.length && parsedLines.length
        ? parsedLines.map((url) => ({ url, name: '', file_name: '', file_size: 0, file_count: 1 }))
        : [];
    if (!toSubmit.length) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await createXunleiTasks({
        items: toSubmit,
        target_dir: targetDir,
        auto_ingest: autoIngest,
      });
      if (res.failed > 0 && res.submitted === 0) {
        setError(res.errors[0]?.error || t('manage:xunlei.modal.submitFailed'));
        return;
      }
      setRawText('');
      setItems([]);
      setSelectedMap({});
      onSubmitted(res.submitted);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const submitCount = selectedEvaluated.length || (!items.length ? parsedLines.length : 0);
  const diskFree = Math.max(0, summary.disk_total - summary.disk_used);
  const thresholdLabel = minSizeMb >= 1024 ? `${minSizeMb / 1024} GB` : `${minSizeMb} MB`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="xunlei-batch-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex w-full max-w-4xl flex-col rounded-xl border border-separator-border bg-background-primary-default text-text-primary">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-separator-border px-6 py-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="xunlei-batch-title" className="text-lg font-semibold tracking-tight text-text-primary">
                {t('manage:xunlei.modal.title')}
              </h2>
              {summary.device_name ? (
                <span
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                    connected
                      ? 'border-notification-success-foreground bg-notification-success-background text-notification-success-foreground'
                      : 'border-border-error-default bg-background-tertiary-error text-text-error-primary'
                  }`}
                >
                  <span className={`size-1.5 rounded-full ${connected ? 'bg-notification-success-foreground' : 'bg-foreground-icon-error'}`} />
                  {summary.device_name} · {connected ? t('manage:xunlei.status.online') : t('manage:xunlei.status.offline')}
                </span>
              ) : null}
            </div>
            <p className="text-xs leading-relaxed text-text-secondary">{t('manage:xunlei.modal.subtitle')}</p>
          </div>
          <AriaButton
            type="button"
            onClick={onClose}
            aria-label={t('manage:xunlei.actions.close')}
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-text-primary"
          >
            <RiCloseLine className="size-4" />
          </AriaButton>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-5 overflow-y-auto px-6 py-5" data-xunlei-body="batch">
          {/* Step 1: Links textarea */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-text-primary">
                  {t('manage:xunlei.modal.linksTitle')}
                </span>
                <span className="rounded-md border border-separator-border bg-background-secondary-default px-2 py-0.5 text-xs text-text-secondary tabular-nums">
                  {t('manage:xunlei.modal.linksCount', { count: parsedLines.length })}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" size="xs" leadingIcon={RiClipboardLine} onClick={handlePasteButton}>
                  {t('manage:xunlei.modal.paste')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiDeleteBack2Line}
                  disabled={!rawText && !items.length}
                  onClick={() => {
                    resolveSeqRef.current += 1;
                    setRawText('');
                    setItems([]);
                    setSelectedMap({});
                    setResolving(false);
                    setError('');
                  }}
                >
                  {t('manage:xunlei.modal.clear')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  leadingIcon={RiFlashlightLine}
                  disabled={!parsedLines.length || resolving}
                  onClick={() => void runResolve(parsedLines)}
                >
                  {resolving ? t('manage:xunlei.modal.resolving') : t('manage:xunlei.modal.resolveBtn')}
                </Button>
              </div>
            </div>
            <TextArea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onPaste={handleTextareaPaste}
              placeholder={t('manage:xunlei.modal.placeholder')}
              className="w-full resize-y rounded-lg border border-separator-border bg-background-secondary-default p-3.5 font-mono text-xs leading-relaxed text-text-primary outline-none transition-colors duration-150 focus:border-accent-500"
            />
          </div>

          {/* Step 2: Smart Filter & Ingest Rules Panel */}
          <div className="flex flex-col gap-3 rounded-lg border border-separator-border bg-background-secondary-default px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-text-primary">
                <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
                  <AriaInput
                    type="checkbox"
                    checked={filterSmall}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setFilterSmall(next);
                      if (items.length) recomputeSelection(items, next, minSizeMb, skipExisting);
                    }}
                    className="size-4 accent-accent-500"
                  />
                  <span>{t('manage:xunlei.modal.filterSmallPrefix')}</span>
                </label>
                <select
                  value={minSizeMb}
                  disabled={!filterSmall}
                  aria-label={t('manage:xunlei.modal.minSizeLabel')}
                  onChange={(e) => {
                    const nextMb = Number(e.target.value) || 500;
                    setMinSizeMb(nextMb);
                    if (items.length) recomputeSelection(items, filterSmall, nextMb, skipExisting);
                  }}
                  className="h-7 rounded-md border border-border-button-default bg-background-primary-default px-2 font-mono text-xs text-text-primary outline-none transition-colors duration-150 focus:border-accent-500 disabled:opacity-50"
                >
                  {SIZE_THRESHOLD_OPTIONS.map((mb) => (
                    <option key={mb} value={mb}>
                      {mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`}
                    </option>
                  ))}
                </select>
                <span className="font-medium">{t('manage:xunlei.modal.filterSmallSuffix')}</span>
              </div>
              <span className="text-xs text-text-secondary">
                {t('manage:xunlei.modal.filterSmallHint')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-separator-border pt-3 text-xs text-text-primary">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <AriaInput
                  type="checkbox"
                  checked={skipExisting}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSkipExisting(next);
                    if (items.length) recomputeSelection(items, filterSmall, minSizeMb, next);
                  }}
                  className="size-4 accent-accent-500"
                />
                <span>{t('manage:xunlei.modal.skipExistingToggle')}</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2">
                <AriaInput
                  type="checkbox"
                  checked={autoIngest}
                  onChange={(e) => setAutoIngest(e.target.checked)}
                  className="size-4 accent-accent-500"
                />
                <span>{t('manage:xunlei.modal.autoIngest')}</span>
              </label>
            </div>
          </div>

          {/* Step 3: Live Parse, Filter & Peach Dedup Staging Queue */}
          {resolving && evaluated.length === 0 ? (
            <div className="rounded-lg border border-separator-border bg-background-secondary-default px-4 py-6 text-center text-xs text-text-secondary">
              {t('manage:xunlei.modal.resolving')}
            </div>
          ) : evaluated.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-text-primary">
                    {t('manage:xunlei.modal.summaryPrefix', { total: evaluated.length })}
                  </span>
                  <span>·</span>
                  <span className="text-notification-success-foreground">
                    {t('manage:xunlei.modal.summaryReady', { count: readyCount })}
                  </span>
                  {upgradeCount > 0 ? (
                    <>
                      <span>·</span>
                      <span className="text-accent-400">
                        {t('manage:xunlei.modal.summaryUpgrade', { count: upgradeCount })}
                      </span>
                    </>
                  ) : null}
                  {filteredCount > 0 ? (
                    <>
                      <span>·</span>
                      <span className="text-text-secondary">
                        {t('manage:xunlei.modal.summaryFiltered', { count: filteredCount })}
                      </span>
                    </>
                  ) : null}
                  {dupCount > 0 ? (
                    <>
                      <span>·</span>
                      <span className="text-status-yellow-text">
                        {t('manage:xunlei.modal.summaryDup', { count: dupCount })}
                      </span>
                    </>
                  ) : null}
                  {failedCount > 0 ? (
                    <>
                      <span>·</span>
                      <span className="text-text-error-primary">
                        {t('manage:xunlei.modal.summaryFailed', { count: failedCount })}
                      </span>
                    </>
                  ) : null}
                </div>
                {resolving ? (
                  <span className="text-xs text-accent-400">{t('manage:xunlei.modal.resolving')}</span>
                ) : null}
              </div>

              <div className="overflow-hidden rounded-lg border border-separator-border bg-background-primary-default">
                <div className="divide-y divide-separator-border">
                  {evaluated.map((ev) => {
                    const item = ev.raw;
                    const checked = Boolean(selectedMap[item.url]);
                    const muted = ev.status !== 'ready' && ev.status !== 'upgrade' && !checked;
                    return (
                      <div
                        key={item.url}
                        className={`flex items-center justify-between gap-3 px-4 py-3 text-xs transition-colors duration-150 hover:bg-background-tertiary-default ${
                          muted ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <AriaInput
                            type="checkbox"
                            disabled={!item.ok}
                            checked={checked}
                            onChange={(e) =>
                              setSelectedMap((prev) => ({ ...prev, [item.url]: e.target.checked }))
                            }
                            className="size-4 shrink-0 accent-accent-500"
                          />
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <div className="truncate font-medium text-text-primary">
                              {item.name || item.url}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
                              {item.code ? <span className="font-mono text-text-primary/80">{item.code}</span> : null}
                              {item.performer ? (
                                <span className="rounded bg-background-secondary-default px-1.5 py-0.5 text-xs text-text-primary/85">
                                  {item.performer}
                                  {item.followed ? ` · ${t('manage:xunlei.peach.followed')}` : ''}
                                </span>
                              ) : null}
                              {ev.status === 'too_small' ? (
                                <span>{t('manage:xunlei.modal.tooSmallSubtext', { threshold: thresholdLabel })}</span>
                              ) : ev.filteredCount > 0 ? (
                                <span>
                                  {t('manage:xunlei.modal.subFilteredSubtext', {
                                    kept: ev.keptCount,
                                    filtered: ev.filteredCount,
                                    threshold: thresholdLabel,
                                  })}
                                </span>
                              ) : (
                                <span>{t('manage:xunlei.modal.fileCount', { count: ev.keptCount })}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="w-20 shrink-0 text-right font-mono text-xs tabular-nums text-text-secondary">
                          {ev.effectiveSize ? formatBytes(ev.effectiveSize) : '--'}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {ev.status === 'ready' ? (
                            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-notification-success-foreground bg-notification-success-background px-2 py-0.5 text-xs font-medium text-notification-success-foreground">
                              <span className="size-1.5 rounded-full bg-notification-success-foreground" />
                              {t('manage:xunlei.modal.statusReady')}
                            </span>
                          ) : ev.status === 'upgrade' ? (
                            <>
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-accent-500/40 bg-accent-500/15 px-2 py-0.5 text-xs font-medium text-accent-400">
                                <span className="size-1.5 rounded-full bg-accent-400" />
                                {t('manage:xunlei.modal.statusUpgrade', { reason: item.upgrade_reason || '' })}
                              </span>
                              {item.peach_asset ? (
                                <AriaButton
                                  type="button"
                                  onClick={() => onOpenAsset(item.peach_asset!.id)}
                                  className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs text-text-secondary transition-colors duration-150 hover:text-text-primary"
                                >
                                  {t('manage:xunlei.actions.viewExisting')}
                                  <RiArrowRightUpLine className="size-3" />
                                </AriaButton>
                              ) : null}
                            </>
                          ) : ev.status === 'too_small' ? (
                            <span className="whitespace-nowrap rounded-md border border-border-button-default bg-background-secondary-default px-2 py-0.5 text-xs font-medium text-text-secondary">
                              {t('manage:xunlei.modal.statusTooSmall', { threshold: thresholdLabel })}
                            </span>
                          ) : ev.status === 'in_peach' ? (
                            <>
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-status-yellow-text bg-status-yellow-background px-2 py-0.5 text-xs font-medium text-status-yellow-text">
                                <span className="size-1.5 rounded-full bg-status-yellow-text" />
                                {item.peach_asset?.resolution
                                  ? t('manage:xunlei.modal.statusInPeachRes', {
                                      resolution: item.peach_asset.resolution,
                                    })
                                  : t('manage:xunlei.modal.statusInPeach')}
                              </span>
                              {item.peach_asset ? (
                                <AriaButton
                                  type="button"
                                  onClick={() => onOpenAsset(item.peach_asset!.id)}
                                  className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs text-text-secondary transition-colors duration-150 hover:text-text-primary"
                                >
                                  {t('manage:xunlei.actions.viewExisting')}
                                  <RiArrowRightUpLine className="size-3" />
                                </AriaButton>
                              ) : null}
                            </>
                          ) : ev.status === 'in_xunlei' ? (
                            <span className="whitespace-nowrap rounded-md border border-border-button-default bg-background-tertiary-default px-2 py-0.5 text-xs font-medium text-text-secondary">
                              {t('manage:xunlei.modal.statusInXunlei')}
                            </span>
                          ) : (
                            <span
                              title={item.error}
                              className="whitespace-nowrap rounded-md border border-border-error-default bg-background-tertiary-error px-2 py-0.5 text-xs font-medium text-text-error-primary"
                            >
                              {item.error || t('manage:xunlei.modal.statusError')}
                            </span>
                          )}
                          <AriaButton
                            type="button"
                            onClick={() => removeStagedItem(item.url)}
                            aria-label={t('manage:xunlei.actions.removeItem')}
                            className="flex size-6 items-center justify-center rounded text-text-secondary transition-colors duration-150 hover:bg-background-tertiary-default hover:text-text-primary"
                          >
                            <RiCloseLine className="size-3.5" />
                          </AriaButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          {/* Step 4: Destination Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex min-w-0 flex-1 items-center gap-3 text-xs">
              <span className="shrink-0 font-medium text-text-secondary">
                {t('manage:xunlei.modal.targetDir')}
              </span>
              {dirOptions.length > 0 ? (
                <select
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-md border border-separator-border bg-background-secondary-default px-3 font-mono text-xs text-text-primary outline-none transition-colors duration-150 focus:border-accent-500"
                >
                  {dirOptions.map((dir) => (
                    <option key={dir} value={dir}>
                      {dir}
                    </option>
                  ))}
                </select>
              ) : (
                <AriaInput
                  type="text"
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  placeholder="/share/CACHEDEV2_DATA/movie/downloads/"
                  className="h-9 min-w-0 flex-1 rounded-md border border-separator-border bg-background-secondary-default px-3 font-mono text-xs text-text-primary outline-none transition-colors duration-150 focus:border-accent-500"
                />
              )}
            </label>

            {summary.mount_label || summary.disk_total > 0 ? (
              <span className="whitespace-nowrap rounded-md border border-separator-border bg-background-secondary-default px-3 py-2 font-mono text-xs text-text-secondary tabular-nums">
                {summary.mount_label ? `${summary.mount_label}` : ''}
                {summary.mount_label && summary.disk_total > 0 ? ' · ' : ''}
                {summary.disk_total > 0
                  ? t('manage:xunlei.modal.diskFreeBadge', { size: formatBytes(diskFree) })
                  : ''}
              </span>
            ) : null}
          </div>

          {error ? (
            <div className="rounded-md border border-border-error-default bg-background-tertiary-error px-3.5 py-2.5 text-xs text-text-error-primary">
              {error}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-separator-border px-6 py-4">
          <div className="text-xs text-text-secondary tabular-nums">
            {submitCount > 0
              ? t('manage:xunlei.modal.footerReady', {
                  device: summary.device_name || 'NAS',
                  count: submitCount,
                  size:
                    totalBytes > 0
                      ? ` (${formatBytes(totalBytes)}${
                          skippedCount > 0
                            ? ` · ${t('manage:xunlei.modal.skippedSuffix', { count: skippedCount })}`
                            : ''
                        })`
                      : '',
                })
              : t('manage:xunlei.modal.footerEmpty')}
          </div>
          <div className="flex items-center gap-2.5">
            <Button type="button" variant="secondary" size="small" onClick={onClose}>
              {t('manage:xunlei.actions.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="small"
              disabled={submitting || submitCount === 0}
              onClick={handleSubmit}
            >
              {submitting
                ? t('manage:xunlei.modal.submitting')
                : t('manage:xunlei.modal.submitBtn', { count: submitCount })}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
