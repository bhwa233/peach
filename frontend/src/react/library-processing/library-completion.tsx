/* 缺图判据：卡面画不画得出来，以及哪些影片补预览、哪些须单独确认。 */
import { cardArtwork, frameArtwork } from '@peach/card-art';
import type { MediaItem } from '../catalog-grid/types';

/** 缺图判据与卡面一致；没开流量保护的影片可抽帧，有番号的影片可补发行封面。 */
type PreviewItem = Pick<MediaItem, 'id' | 'name' | 'medium' | 'disposal' | 'location' | 'cost' | 'code' | 'is_jav'
  | 'has_cover' | 'cover_key' | 'has_thumb' | 'has_local_poster' | 'follow_thumb_url'>;

/** 卡面画不画得出来。`frames` 是竖屏格（竖屏带与筛竖屏的网格）：那里番号作品也只用视频帧，
 *  不借官方封面，判据同 `media-card.tsx` 的 `frameOnly`。 */
const pictured = (item: PreviewItem, javImage: string, frames: boolean) =>
  Boolean((frames && item.is_jav ? frameArtwork(item, false) : cardArtwork(item, 'small', false, javImage)).html);

/** 同步能补上图的缺图影片。番号作品补得到发行封面，所以 STRM 与流量保护目录里的也算；竖屏格
 *  要的是视频帧，封面画不进去，番号就不再替它们开脱。 */
export function missingPreviewIds(items: PreviewItem[], javImage: string, frames = false): number[] {
  const cover = (item: PreviewItem) => !frames && !!item.code;
  return [...new Set(items.filter(item => (!item.medium || item.medium === 'video')
    && (!/\.(strm|iso)$/i.test(item.name || '') || cover(item))
    && !item.disposal && item.location !== 'online' && (item.cost !== 'metered' || cover(item))
    && !pictured(item, javImage, frames)).map(item => item.id))];
}

/** 这一屏里没有图、开了流量保护的影片：同步时不读，单独一批、确认后才补预览。 */
export function meteredPreviewIds(items: PreviewItem[], javImage: string, frames = false): number[] {
  return [...new Set(items.filter(item => (!item.medium || item.medium === 'video')
    && !/\.(strm|iso)$/i.test(item.name || '')
    && !item.disposal && item.location !== 'online' && item.cost === 'metered'
    && !pictured(item, javImage, frames)).map(item => item.id))];
}
