import { cardArtwork } from '@peach/card-art';
import type { MediaItem } from '../catalog-grid/types';

type CoverItem = Pick<MediaItem, 'id' | 'medium' | 'disposal' | 'location' | 'code' | 'is_jav'
  | 'has_cover' | 'cover_key' | 'has_local_poster' | 'follow_thumb_url'>;

/** 有番号的本地作品可按番号补封面，无需读取视频。 */
export function missingCoverIds(items: CoverItem[], javImage: string): number[] {
  return [...new Set(items.filter(item => (!item.medium || item.medium === 'video') && item.code
    && !item.disposal && item.location !== 'online'
    && !cardArtwork(item, 'small', false, javImage).html).map(item => item.id))];
}
