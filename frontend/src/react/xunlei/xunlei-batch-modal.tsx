import { useEffect, useMemo, useState } from 'react';
import {
  RiArrowRightUpLine,
  RiClipboardLine,
  RiCloseLine,
  RiDeleteBack2Line,
  RiSearchEyeLine,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { errorMessage } from '../../api';
import { t } from '../../i18n';
import {
  createXunleiTasks,
  formatBytes,
  resolveXunleiUrls,
  type XunleiConfig,
  type XunleiResolveItem,
  type XunleiSummary,
} from './xunlei-api';

interface XunleiBatchModalProps {
  open: boolean;
  config: XunleiConfig;
  summary: XunleiSummary;
  onClose: () => void;
  onSubmitted: (count: number) => void;
  onOpenAsset: (assetId: number) => void;
}

export function XunleiBatchModal({
  open,
  config,
  summary,
  onClose,
  onSubmitted,
  onOpenAsset,
}: XunleiBatchModalProps) {
  const [rawText, setRawText] = useState('');
  const [items, setItems] = useState<XunleiResolveItem[]>([]);
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const [skipExisting, setSkipExisting] = useState(config.skip_existing);
  const [autoIngest, setAutoIngest] = useState(config.auto_ingest);
  const [targetDir, setTargetDir] = useState(config.download_dir || summary.download_paths[0] || '');
  const [resolving, setResolving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const parsedLines = useMemo(
    () =>
      Array.from(
        new Set(
          rawText
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        ),
      ),
    [rawText],
  );

  const dirOptions = useMemo(() => {
    const set = new Set<string>();
    if (config.download_dir) set.add(config.download_dir);
    for (const p of summary.download_paths) {
      if (p) set.add(p);
    }
    return Array.from(set);
  }, [config.download_dir, summary.download_paths]);

  useEffect(() => {
    if (!open) return;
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

  const handlePaste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        setRawText((prev) => (prev.trim() ? `${prev.trim()}\n${clip.trim()}` : clip.trim()));
      }
    } catch {
      setError(t('manage:xunlei.modal.clipboardDenied'));
    }
  };

  const handleResolve = async () => {
    if (!parsedLines.length) return;
    setError('');
    setResolving(true);
    try {
      const res = await resolveXunleiUrls(parsedLines);
      setItems(res.items);
      const next: Record<string, boolean> = {};
      for (const item of res.items) {
        if (!item.ok) {
          next[item.url] = false;
        } else if (skipExisting && (item.dedup_status === 'in_peach' || item.dedup_status === 'in_xunlei')) {
          next[item.url] = false;
        } else {
          next[item.url] = true;
        }
      }
      setSelectedMap(next);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setResolving(false);
    }
  };

  const toggleSkipExisting = (checked: boolean) => {
    setSkipExisting(checked);
    setSelectedMap((prev) => {
      const next = { ...prev };
      for (const item of items) {
        if (!item.ok) continue;
        if (item.dedup_status === 'in_peach' || item.dedup_status === 'in_xunlei') {
          next[item.url] = !checked;
        }
      }
      return next;
    });
  };

  const selectedItems = items.filter((item) => item.ok && selectedMap[item.url]);
  const totalBytes = selectedItems.reduce((sum, item) => sum + (item.file_size || 0), 0);
  const readyCount = items.filter((i) => i.dedup_status === 'ready').length;
  const dupCount = items.filter((i) => i.dedup_status === 'in_peach' || i.dedup_status === 'in_xunlei').length;
  const failedCount = items.filter((i) => !i.ok).length;

  const handleSubmit = async () => {
    const toSubmit = selectedItems.length
      ? selectedItems.map((i) => ({
          url: i.url,
          name: i.name,
          file_name: i.file_name,
          file_size: i.file_size,
          file_count: i.file_count,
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

  const submitCount = selectedItems.length || (!items.length ? parsedLines.length : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 animate-[shadcn-fade-in_150ms_ease-out]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="xunlei-batch-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[820px] rounded-lg border border-neutral-800 bg-neutral-950 text-text-primary animate-[shadcn-dialog-in_150ms_cubic-bezier(0.16,1,0.3,1)]">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-800 px-6 py-4">
          <div className="space-y-1">
            <h2 id="xunlei-batch-title" className="text-base font-semibold tracking-tight text-text-primary">
              {t('manage:xunlei.modal.title')}
            </h2>
            <p className="text-xs text-text-secondary">{t('manage:xunlei.modal.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('manage:xunlei.actions.close')}
            className="flex size-8 items-center justify-center rounded-md text-text-secondary hover:bg-background-tertiary-default hover:text-text-primary"
          >
            <RiCloseLine className="size-4" />
          </button>
        </div>

        <div className="max-h-[74vh] space-y-4 overflow-y-auto px-6 py-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-primary">
                {t('manage:xunlei.modal.linksLabel', { count: parsedLines.length })}
              </span>
              <div className="flex items-center gap-1.5">
                <Button type="button" variant="secondary" size="xs" leadingIcon={RiClipboardLine} onClick={handlePaste}>
                  {t('manage:xunlei.modal.paste')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiDeleteBack2Line}
                  disabled={!rawText}
                  onClick={() => {
                    setRawText('');
                    setItems([]);
                    setSelectedMap({});
                    setError('');
                  }}
                >
                  {t('manage:xunlei.modal.clear')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="xs"
                  leadingIcon={RiSearchEyeLine}
                  disabled={!parsedLines.length || resolving}
                  onClick={handleResolve}
                >
                  {resolving ? t('manage:xunlei.modal.resolving') : t('manage:xunlei.modal.resolveBtn')}
                </Button>
              </div>
            </div>
            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={t('manage:xunlei.modal.placeholder')}
              className="w-full resize-y rounded-md border border-neutral-800 bg-neutral-900 p-3 font-mono text-xs leading-relaxed text-text-primary outline-none focus:border-accent-500"
            />
          </div>

          {items.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-text-secondary">
                  <span>
                    {t('manage:xunlei.modal.summaryPrefix', { total: items.length })}
                  </span>
                  <span className="text-emerald-400">
                    {t('manage:xunlei.modal.summaryReady', { count: readyCount })}
                  </span>
                  <span className="text-amber-400">
                    {t('manage:xunlei.modal.summaryDup', { count: dupCount })}
                  </span>
                  {failedCount > 0 ? (
                    <span className="text-red-400">
                      {t('manage:xunlei.modal.summaryFailed', { count: failedCount })}
                    </span>
                  ) : null}
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-text-primary">
                  <input
                    type="checkbox"
                    checked={skipExisting}
                    onChange={(e) => toggleSkipExisting(e.target.checked)}
                    className="size-4 accent-[var(--color-accent-500)]"
                  />
                  <span>{t('manage:xunlei.modal.skipExistingToggle')}</span>
                </label>
              </div>

              <div className="overflow-hidden rounded-md border border-neutral-800 bg-neutral-900">
                <div className="divide-y divide-neutral-800">
                  {items.map((item) => {
                    const checked = Boolean(selectedMap[item.url]);
                    const muted = !item.ok || item.dedup_status === 'in_peach' || item.dedup_status === 'in_xunlei';
                    return (
                      <div
                        key={item.url}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 text-xs ${
                          muted && !checked ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <input
                            type="checkbox"
                            disabled={!item.ok}
                            checked={checked}
                            onChange={(e) =>
                              setSelectedMap((prev) => ({ ...prev, [item.url]: e.target.checked }))
                            }
                            className="size-4 shrink-0 accent-[var(--color-accent-500)]"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-text-primary">
                              {item.name || item.url}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-text-secondary tabular-nums">
                              <span>{item.file_size ? formatBytes(item.file_size) : '--'}</span>
                              {item.file_count > 1 ? (
                                <span>{t('manage:xunlei.modal.fileCount', { count: item.file_count })}</span>
                              ) : null}
                              {item.code ? <span className="font-mono">{item.code}</span> : null}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {item.dedup_status === 'ready' ? (
                            <span className="whitespace-nowrap rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                              {t('manage:xunlei.modal.statusReady')}
                            </span>
                          ) : item.dedup_status === 'in_peach' ? (
                            <>
                              <span className="whitespace-nowrap rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
                                {item.peach_asset?.resolution
                                  ? t('manage:xunlei.modal.statusInPeachRes', {
                                      resolution: item.peach_asset.resolution,
                                    })
                                  : t('manage:xunlei.modal.statusInPeach')}
                              </span>
                              {item.peach_asset ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenAsset(item.peach_asset!.id)}
                                  className="inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] text-text-secondary hover:text-text-primary"
                                >
                                  {t('manage:xunlei.actions.viewExisting')}
                                  <RiArrowRightUpLine className="size-3" />
                                </button>
                              ) : null}
                            </>
                          ) : item.dedup_status === 'in_xunlei' ? (
                            <span className="whitespace-nowrap rounded-md border border-neutral-700 bg-neutral-800 px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                              {t('manage:xunlei.modal.statusInXunlei')}
                            </span>
                          ) : (
                            <span
                              title={item.error}
                              className="whitespace-nowrap rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-400"
                            >
                              {item.error || t('manage:xunlei.modal.statusError')}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-neutral-800 pt-4">
            <label className="flex min-w-0 flex-1 items-center gap-2 text-xs">
              <span className="shrink-0 font-medium text-text-secondary">
                {t('manage:xunlei.modal.targetDir')}
              </span>
              {dirOptions.length > 0 ? (
                <select
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-md border border-neutral-800 bg-neutral-900 px-2.5 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
                >
                  {dirOptions.map((dir) => (
                    <option key={dir} value={dir}>
                      {dir}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  placeholder="/share/CACHEDEV2_DATA/movie/downloads/"
                  className="h-9 min-w-0 flex-1 rounded-md border border-neutral-800 bg-neutral-900 px-2.5 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
                />
              )}
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-text-primary">
              <input
                type="checkbox"
                checked={autoIngest}
                onChange={(e) => setAutoIngest(e.target.checked)}
                className="size-4 accent-[var(--color-accent-500)]"
              />
              <span>{t('manage:xunlei.modal.autoIngest')}</span>
            </label>
          </div>

          {error ? (
            <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-neutral-800 px-6 py-3.5">
          <div className="text-xs text-text-secondary tabular-nums">
            {submitCount > 0
              ? t('manage:xunlei.modal.footerReady', {
                  device: summary.device_name || 'NAS',
                  count: submitCount,
                  size: totalBytes > 0 ? ` (${formatBytes(totalBytes)})` : '',
                })
              : t('manage:xunlei.modal.footerEmpty')}
          </div>
          <div className="flex items-center gap-2">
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
