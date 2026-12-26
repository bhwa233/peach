import { useEffect, useState } from 'react';
import { RiAddLine, RiCheckLine, RiClipboardLine, RiCloseLine, RiDeleteBinLine, RiPlugLine } from '@remixicon/react';
import { Button as AriaButton, Input as AriaInput } from 'react-aria-components';
import { Button } from '@/components/base/buttons/button';
import { errorMessage } from '../../api';
import { t } from '../../i18n';
import {
  checkXunleiConnection,
  formatBytes,
  saveXunleiConfig,
  type XunleiCheckResponse,
  type XunleiConfig,
  type XunleiPathMapping,
} from './xunlei-api';

interface XunleiSettingsModalProps {
  open: boolean;
  config: XunleiConfig;
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_MAPPING: XunleiPathMapping = {
  nas_prefix: '/share/CACHEDEV2_DATA/movie/downloads',
  local_prefix: 'V:\\Downloads',
};

export function XunleiSettingsModal({ open, config, onClose, onSaved }: XunleiSettingsModalProps) {
  const [address, setAddress] = useState(config.address);
  const [token, setToken] = useState('');
  const [deviceSpace, setDeviceSpace] = useState(config.device_space);
  const [downloadDir, setDownloadDir] = useState(config.download_dir);
  const [mappings, setMappings] = useState<XunleiPathMapping[]>(
    config.path_mappings.length ? config.path_mappings : [DEFAULT_MAPPING],
  );
  const [autoIngest, setAutoIngest] = useState(config.auto_ingest);
  const [skipExisting, setSkipExisting] = useState(config.skip_existing);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkResult, setCheckResult] = useState<XunleiCheckResponse | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [error, setError] = useState('');
  const mcpUrl = typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp';

  useEffect(() => {
    if (!open) return;
    setAddress(config.address);
    setToken('');
    setDeviceSpace(config.device_space);
    setDownloadDir(config.download_dir);
    setMappings(config.path_mappings.length ? config.path_mappings : [DEFAULT_MAPPING]);
    setAutoIngest(config.auto_ingest);
    setSkipExisting(config.skip_existing);
    setCheckResult(null);
    setError('');
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCheck = async () => {
    setError('');
    setChecking(true);
    try {
      const res = await checkXunleiConnection({
        address: address.trim(),
        token: token.trim() || undefined,
        device_space: deviceSpace.trim() || undefined,
      });
      setCheckResult(res);
      if (res.ok && res.device_space && !deviceSpace.trim()) {
        setDeviceSpace(res.device_space);
      }
      if (res.ok && res.download_paths?.length && !downloadDir.trim()) {
        setDownloadDir(res.download_paths[0]);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      await saveXunleiConfig({
        address: address.trim(),
        token: token.trim() || undefined,
        device_space: deviceSpace.trim(),
        download_dir: downloadDir.trim(),
        path_mappings: mappings.filter((m) => m.nas_prefix.trim() && m.local_prefix.trim()),
        auto_ingest: autoIngest,
        skip_existing: skipExisting,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const updateMapping = (index: number, field: keyof XunleiPathMapping, value: string) => {
    setMappings((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="xunlei-settings-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-lg border border-separator-border bg-background-primary-default text-text-primary">
        <div className="flex items-start justify-between gap-4 border-b border-separator-border px-6 py-5">
          <div className="flex flex-col gap-1">
            <h2 id="xunlei-settings-title" className="text-base font-semibold tracking-tight text-text-primary">
              {t('manage:xunlei.settings.title')}
            </h2>
            <p className="text-xs text-text-secondary">{t('manage:xunlei.settings.subtitle')}</p>
          </div>
          <AriaButton
            type="button"
            onClick={onClose}
            aria-label={t('manage:xunlei.actions.close')}
            className="flex size-8 items-center justify-center rounded-md text-text-secondary hover:bg-background-tertiary-default hover:text-text-primary"
          >
            <RiCloseLine className="size-4" />
          </AriaButton>
        </div>

        <div className="flex flex-col gap-5 overflow-y-auto px-6 py-5" data-xunlei-body="settings">
          <div className="inline-grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="block text-xs font-medium text-text-primary">
                {t('manage:xunlei.settings.address')}
              </span>
              <AriaInput
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="http://192.0.2.32:21067"
                className="h-9 w-full rounded-md border border-separator-border bg-background-secondary-default px-3 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-primary">
                  {t('manage:xunlei.settings.token')}
                </span>
                {config.token_set ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-notification-success-foreground bg-notification-success-background px-1.5 py-0.5 text-xs text-notification-success-foreground">
                    <RiCheckLine className="size-3" />
                    {t('manage:xunlei.settings.tokenSaved')}
                  </span>
                ) : null}
              </div>
              <AriaInput
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={
                  config.token_set
                    ? t('manage:xunlei.settings.tokenKeepPlaceholder')
                    : t('manage:xunlei.settings.tokenPlaceholder')
                }
                className="h-9 w-full rounded-md border border-separator-border bg-background-secondary-default px-3 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
              />
            </label>
          </div>

          <div className="inline-grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="block text-xs font-medium text-text-primary">
                {t('manage:xunlei.settings.downloadDir')}
              </span>
              <AriaInput
                type="text"
                value={downloadDir}
                onChange={(e) => setDownloadDir(e.target.value)}
                placeholder="/share/CACHEDEV2_DATA/movie/downloads/"
                className="h-9 w-full rounded-md border border-separator-border bg-background-secondary-default px-3 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="block text-xs font-medium text-text-primary">
                {t('manage:xunlei.settings.deviceSpace')}
              </span>
              <AriaInput
                type="text"
                value={deviceSpace}
                onChange={(e) => setDeviceSpace(e.target.value)}
                placeholder={t('manage:xunlei.settings.deviceSpacePlaceholder')}
                className="h-9 w-full rounded-md border border-separator-border bg-background-secondary-default px-3 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2.5 border-t border-separator-border pt-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-medium text-text-primary">
                  {t('manage:xunlei.settings.pathMappings')}
                </div>
                <div className="text-xs text-text-secondary">
                  {t('manage:xunlei.settings.pathMappingsHint')}
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                leadingIcon={RiAddLine}
                onClick={() => setMappings((prev) => [...prev, { nas_prefix: '', local_prefix: '' }])}
              >
                {t('manage:xunlei.settings.addMapping')}
              </Button>
            </div>

            <div className="flex flex-col gap-2">
              {mappings.map((row, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <AriaInput
                    type="text"
                    value={row.nas_prefix}
                    onChange={(e) => updateMapping(idx, 'nas_prefix', e.target.value)}
                    placeholder="/share/CACHEDEV2_DATA/movie/downloads"
                    className="h-8 min-w-0 flex-1 rounded-md border border-separator-border bg-background-secondary-default px-2.5 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
                  />
                  <span className="text-xs text-text-secondary">→</span>
                  <AriaInput
                    type="text"
                    value={row.local_prefix}
                    onChange={(e) => updateMapping(idx, 'local_prefix', e.target.value)}
                    placeholder="V:\Downloads"
                    className="h-8 w-44 rounded-md border border-separator-border bg-background-secondary-default px-2.5 font-mono text-xs text-text-primary outline-none focus:border-accent-500"
                  />
                  <AriaButton
                    type="button"
                    onClick={() => setMappings((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={t('manage:xunlei.actions.delete')}
                    className="flex size-8 shrink-0 items-center justify-center rounded-md border border-separator-border text-text-secondary hover:bg-background-tertiary-default hover:text-text-error-primary"
                  >
                    <RiDeleteBinLine className="size-3.5" />
                  </AriaButton>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 border-t border-separator-border pt-4 text-xs text-text-primary">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <AriaInput
                type="checkbox"
                checked={skipExisting}
                onChange={(e) => setSkipExisting(e.target.checked)}
                className="size-4 accent-accent-500"
              />
              <span>{t('manage:xunlei.settings.skipExisting')}</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <AriaInput
                type="checkbox"
                checked={autoIngest}
                onChange={(e) => setAutoIngest(e.target.checked)}
                className="size-4 accent-accent-500"
              />
              <span>{t('manage:xunlei.settings.autoIngest')}</span>
            </label>
          </div>

          <div className="flex flex-col gap-1.5 border-t border-separator-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-primary">
                {t('manage:xunlei.settings.mcpTitle')}
              </span>
              <span className="text-xs text-text-secondary">
                {t('manage:xunlei.settings.mcpHint')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <AriaInput
                type="text"
                readOnly
                value={mcpUrl}
                className="h-8 min-w-0 flex-1 rounded-md border border-separator-border bg-background-secondary-default px-2.5 font-mono text-xs text-text-secondary outline-none"
              />
              <Button
                type="button"
                variant="secondary"
                size="xs"
                leadingIcon={copiedMcp ? RiCheckLine : RiClipboardLine}
                onClick={() => {
                  void navigator.clipboard?.writeText(mcpUrl).then(() => {
                    setCopiedMcp(true);
                    window.setTimeout(() => setCopiedMcp(false), 1800);
                  });
                }}
              >
                {copiedMcp ? t('manage:xunlei.settings.mcpCopied') : t('manage:xunlei.settings.mcpCopy')}
              </Button>
            </div>
          </div>

          {checkResult ? (
            <div
              className={`rounded-md border px-3 py-2.5 text-xs ${
                checkResult.ok
                  ? 'border-notification-success-foreground bg-notification-success-background text-notification-success-foreground'
                  : 'border-border-error-default bg-background-tertiary-error text-text-error-primary'
              }`}
            >
              {checkResult.ok ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {t('manage:xunlei.settings.checkOk', {
                      device: checkResult.device_name || 'NAS',
                      version: checkResult.client_version || '-',
                    })}
                  </span>
                  {checkResult.disk_total ? (
                    <span className="tabular-nums text-notification-success-foreground">
                      {formatBytes(Math.max(0, (checkResult.disk_total || 0) - (checkResult.disk_used || 0)))} /{' '}
                      {formatBytes(checkResult.disk_total || 0)}
                    </span>
                  ) : null}
                </div>
              ) : (
                <span>{checkResult.error || t('manage:xunlei.settings.checkFailed')}</span>
              )}
            </div>
          ) : null}

          {error ? (
            <div className="rounded-md border border-border-error-default bg-background-tertiary-error px-3 py-2 text-xs text-text-error-primary">
              {error}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-separator-border px-6 py-3.5">
          <Button
            type="button"
            variant="secondary"
            size="small"
            leadingIcon={RiPlugLine}
            disabled={checking || !address.trim()}
            onClick={handleCheck}
          >
            {checking ? t('manage:xunlei.settings.checking') : t('manage:xunlei.settings.testConnection')}
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="small" onClick={onClose}>
              {t('manage:xunlei.actions.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="small"
              disabled={saving || !address.trim()}
              onClick={handleSave}
            >
              {saving ? t('manage:xunlei.settings.saving') : t('manage:xunlei.settings.save')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
