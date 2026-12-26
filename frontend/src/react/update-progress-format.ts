import { t } from '../i18n';
import type { UpdateJob } from './bundle';

export function formatTransferSpeed(speedBps: number | null | undefined): string {
  if (typeof speedBps !== 'number' || !Number.isFinite(speedBps) || speedBps <= 0) return '';
  if (speedBps >= 1048576) return `${(speedBps / 1048576).toFixed(1)} MB/s`;
  if (speedBps >= 1024) return `${Math.round(speedBps / 1024)} KB/s`;
  return `${Math.round(speedBps)} B/s`;
}

export function formatTransferEta(etaSeconds: number | null | undefined): string {
  if (typeof etaSeconds !== 'number' || !Number.isFinite(etaSeconds) || etaSeconds <= 0) return '';
  if (etaSeconds < 60) return t('shell:clientUpdate.etaSeconds', { count: Math.max(1, Math.round(etaSeconds)) });
  if (etaSeconds < 3600) return t('shell:clientUpdate.etaMinutes', { count: Math.max(1, Math.round(etaSeconds / 60)) });
  return t('shell:clientUpdate.etaHours', { count: Math.max(1, Math.round(etaSeconds / 3600)) });
}

export function formatDownloadSummary(job: UpdateJob, includeEta: boolean): string {
  const parts: string[] = [];
  if (job.total && job.total > 0) {
    parts.push(`${((job.downloaded || 0) / 1048576).toFixed(1)} / ${(job.total / 1048576).toFixed(1)} MB`);
  }
  const speed = formatTransferSpeed(job.speed_bps);
  if (speed) parts.push(speed);
  if (includeEta) {
    const eta = formatTransferEta(job.eta_seconds);
    if (eta) parts.push(eta);
  }
  return parts.join(' · ');
}
