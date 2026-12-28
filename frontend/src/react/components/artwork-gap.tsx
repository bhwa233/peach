/* 缺封面时按番号获取，加载失败的图片允许直接重试。 */
import { useState, type MouseEvent } from 'react';
import { Button } from '@/components/base/buttons/button';

import { apiSend } from '../../api';
import { patchCatalogItems } from '../catalog-grid/catalog-grid';
import type { MediaItem } from '../catalog-grid/types';
import { busyProps, useAction } from '../settings/use-action';
import { t } from '../../i18n';

export type ArtworkFix = 'cover' | 'retry' | '';

export interface ArtworkGap {
  key: string;
  reason: string;
  fix: ArtworkFix;
}

export function missingArtwork(item: Pick<MediaItem, 'is_jav' | 'code' | 'name'>): ArtworkGap {
  if (item.is_jav && item.code) return { key: 'cover-missing', reason: t('shell:artworkGap.coverPending'), fix: 'cover' };
  return { key: 'pending', reason: item.code || item.name || t('shell:artworkGap.coverPending'), fix: '' };
}

/** 有图但取失败了：同源的图再取一次，按状态码和服务端给的原因说话；别人站点上的图读不到原因。 */
export async function failedArtwork(src: string): Promise<ArtworkGap> {
  const gap = (key: string, reason: string, fix: ArtworkFix): ArtworkGap => ({ key, reason, fix });
  const url = new URL(src, location.href);
  if (url.origin !== location.origin) return gap('remote-image', t('shell:artworkGap.siteNoImage'), 'retry');
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (response.ok) return gap('interrupted', t('shell:artworkGap.loadInterrupted'), 'retry');
    if (url.pathname === '/cover') return gap('cover-file', t('shell:artworkGap.coverFileMissing'), 'cover');
    return gap('server', t('shell:artworkGap.serverStatus', { status: response.status }), 'retry');
  } catch {
    return gap('offline', t('shell:artworkGap.serviceUnreachable'), 'retry');
  }
}

/** 灰底上的缺图原因和按钮。按钮点了不打开详情；补图成功后由目录缓存换上新图，
 *  `onRetry` 让失败过的那张图按新地址再取一次。 */
export function ArtworkGapView({ gap, item, onRetry }: { gap: ArtworkGap; item: MediaItem; onRetry(): void }) {
  const action = useAction();
  const [note, setNote] = useState('');
  const fix = gap.fix === 'cover' && !item.code ? 'retry' : gap.fix;
  const stop = (event: MouseEvent) => event.stopPropagation();
  const cover = () => action.run('cover', signal => apiSend<CoverNow>('/api/jav/cover', { code: item.code }, 'POST', signal), result => {
    if (!result.has_cover) { setNote(result.message || t('shell:artworkGap.noOfficialCover')); return }
    const code = item.code;
    patchCatalogItems(row => row.code === code, {
      has_cover: true, cover_version: result.cover_version, cover_frame: result.cover_frame, poster_box: result.poster_box,
    } as Partial<MediaItem>);
    onRetry();
  });
  const why = action.error || note || gap.reason;
  const label = item.code || item.name;
  const spec = item.width && item.height ? `${item.width} × ${item.height}` : item.quality_grade;
  return <div data-artwork-gap={gap.key}
    className="relative z-10 flex min-w-0 max-w-full flex-col items-center gap-1 px-3 text-center">
    {label ? <strong data-artwork-label="" title={label}
      className="line-clamp-2 max-w-full text-[clamp(14px,7cqi,24px)] leading-tight [overflow-wrap:anywhere]">{label}</strong> : null}
    {spec ? <span className="text-caption-1-regular tabular-nums text-text-secondary">{spec}</span> : null}
    {why !== label ? <span data-artwork-gap-reason="" data-copy-key={why === gap.reason ? `media.artwork.${gap.key}.reason` : undefined}
      className="max-w-full truncate text-caption-1-regular text-text-secondary" title={why}>{why}</span> : null}
    {fix === 'cover' ? <Button size="small" variant="secondary" className="mt-1" {...busyProps(action.busy === 'cover')}
      onClick={event => { stop(event); if (!action.busy) void cover() }}>{action.busy === 'cover' ? t('shell:artworkGap.fetching') : t('shell:artworkGap.fetchCover')}</Button> : null}
    {fix === 'retry' ? <Button size="small" variant="secondary" className="mt-1" onClick={event => { stop(event); onRetry() }}>{t('shell:shared.retry')}</Button> : null}
  </div>;
}

interface CoverNow {
  has_cover: boolean; cover_version: string; message: string;
  cover_frame?: MediaItem['cover_frame']; poster_box?: MediaItem['poster_box'];
}
