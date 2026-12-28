"""读取已有时间轴索引与图片，管理本机播放设置。"""
import sqlite3
import threading
import time
from collections import OrderedDict
from pathlib import Path

from . import media_io, timeline_sheets, timeline_sources


def q_media_processing(contract, _args):
    from .media_processing_policy import acceleration, playback_max_height
    return {'playback_acceleration': acceleration(contract.follow_state_root),
            'playback_max_height': playback_max_height(contract.follow_state_root)}


def w_media_processing(contract, body):
    from .media_processing_policy import save_preferences
    save_preferences(contract.follow_state_root, {key: value for key, value in (body or {}).items()
                                                 if key in ('playback_acceleration', 'playback_max_height')})
    return q_media_processing(contract, {})


def q_timeline(contract, args):
    """一部片子的时间轴索引。没铺到就回空对象，页面据此决定要不要画这一层。

    单独一条而不是随列表下发：一页六十张卡里真正被悬停的是个位数，为此每行多读一份
    `meta.json` 是把六十次文件读摊到每一次翻页上。
    """
    asset_id = int((args or {}).get('id') or 0)
    if asset_id <= 0:
        return {}
    cached = timeline_sheets.read_meta(contract.timeline_root, asset_id)
    if cached:
        cached = {**cached, 'source': 'peach'}
    external = external_timeline(contract, asset_id)
    if external is not None:
        return {**external.metadata(), **({'fallback': cached} if cached else {})}
    return cached or {}


class _TimedCache:
    """有界、按时间过期、不随账本提交清掉的缓存；`None` 也记。

    视频旁的预览文件不在账本里，提交与它无关。`WebContract.cached_lru` 每次提交都清空，后台
    任务几秒提交一次时它等于没有缓存，而在网盘上配对一次要列目录、读索引，慢时上分钟。
    """

    def __init__(self, *, maxsize: int, ttl: float):
        self._maxsize, self._ttl = maxsize, ttl
        self._items: OrderedDict = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key, compute):
        now = time.monotonic()
        with self._lock:
            hit = self._items.get(key)
            if hit is not None and now - hit[0] < self._ttl:
                self._items.move_to_end(key)
                return hit[1]
        value = compute()
        with self._lock:
            self._items[key] = (now, value)
            self._items.move_to_end(key)
            while len(self._items) > self._maxsize:
                self._items.popitem(last=False)
        return value

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


#: 视频旁新放进去的预览最多晚这么久出现；键里有账本路径与时长，换了文件当场重配。
SIDECAR_TTL = 600
_SIDECARS = _TimedCache(maxsize=1024, ttl=SIDECAR_TTL)
_FRAMES = _TimedCache(maxsize=256, ttl=SIDECAR_TTL)


def external_timeline(contract, asset_id: int) -> timeline_sources.Timeline | None:
    """已有预览只读配对到具体资产；按资产长缓存索引，不读取视频内容。"""
    try:
        with contract.read_connection() as connection:
            row = connection.execute(
                "SELECT path, duration FROM asset WHERE id=? AND medium='video' AND disposal IS NULL",
                (asset_id,)).fetchone()
    except sqlite3.Error:
        return None
    if row is None or not row[0]:
        return None
    raw, duration = str(row[0]), float(row[1] or 0)

    def pair():
        from .media import normalized_path
        source = normalized_path(raw)
        # SMB 来源没有本机目录可列，旁边的预览文件读不到。
        return timeline_sources.discover(source, duration) if isinstance(source, Path) else None

    def read():
        from .media import absolute_path
        try:
            return media_io.bounded(media_io.mount_key(absolute_path(raw)), pair)
        except TimeoutError:
            # 网盘答不上不记进缓存：记了这段时间里就一直当作没有预览。
            raise
        except (OSError, TypeError, ValueError):
            return None
    try:
        result = _SIDECARS.get((asset_id, raw, duration), read)
    except TimeoutError:
        return None
    return result if isinstance(result, timeline_sources.Timeline) else None


def external_frame(contract, timeline: timeline_sources.Timeline, number: int) -> bytes | None:
    """一帧裁好的图。跟索引同一个寿命，不再每次 stat 预览图（它和视频一样在网盘上）。"""
    if not 0 <= number < len(timeline.frames):
        return None
    frame = timeline.frames[number]
    key = (str(frame.path), frame.start, frame.box, frame.bif_number)
    try:
        return _FRAMES.get(key, lambda: media_io.bounded(
            media_io.mount_key(frame.path), timeline_sources.frame_bytes, timeline, number))
    except TimeoutError:
        return None
