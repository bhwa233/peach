"""采集资料与封面的额外磁盘占用预估。"""
from __future__ import annotations

from pathlib import Path
import shutil

from . import interface_text
from .processing_traffic_plan import MIB, typical_size


def volume_space(path):
    """按实际所在文件系统分账；未创建的目录沿父目录取可用空间。"""
    target = Path(path).resolve()
    while not target.exists() and target != target.parent:
        target = target.parent
    try:
        usage = shutil.disk_usage(target)
        return target.stat().st_dev, usage.free, str(target.anchor), usage.total
    except OSError:
        return str(target), None, str(target.anchor or target), None


class ProcessingStorage:
    def __init__(self, config):
        self.config = config
        self.generated = config.directory('generated')
        self.sources = config.directory('sources') / 'library-metadata'
        self.cover = typical_size(self.generated / 'covers', '*.jpg', MIB // 2)
        self.document = typical_size(self.sources, '*.json', 32 * 1024)
        self.nfo = typical_size(self.sources, '*.nfo', 32 * 1024)

    def _pending_outputs(self, plan):
        """按待执行的资料与画面任务估算各类新增文件。"""
        covers, documents = set(), 0
        for token, profile in plan.profiles.items():
            if token not in plan.units:
                continue
            sources, _, cover = profile.removeprefix('jav:').partition(':cover=')
            documents += len([name for name in sources.split(',') if name])
            if cover == 'True':
                covers.add(token.removeprefix('metadata:'))
        local_documents = set()
        for row in plan.assets:
            path = str(row['path'])
            if 'local:' + path in plan.units:
                local_documents.add(path)
        generated = len(covers) * (self.cover + 64 * 1024)
        source_bytes = documents * self.document + len(local_documents) * self.nfo
        return generated, source_bytes

    def snapshot(self, plan, rows, *, finished=False):
        """只按待执行工作计新增产物，已完成和命中缓存的部分不重复累加。"""
        generated, source_bytes = self._pending_outputs(plan)
        if finished:
            generated = source_bytes = 0
        volumes = {}
        from .storage_budget import load_policy, reserve_bytes
        policy = load_policy(self.config)
        # 显示名是 code（ADR-0159）：`labels` 放 zh-CN 原文，`label_codes` 同序。
        for path, label, retained in (
                (self.generated, 'labels.processingTraffic.covers', generated),
                (self.sources, 'labels.processingTraffic.metadata', source_bytes)):
            key, free, mount, total = volume_space(path)
            volume = volumes.setdefault(key, dict(path=mount, labels=[], label_codes=[], free_bytes=free,
                estimated_bytes=0, temporary_bytes=0,
                reserve_bytes=reserve_bytes(policy, total) if total is not None else None))
            volume['labels'].append(interface_text.text(f'server:{label}'))
            volume['label_codes'].append(label)
            volume['estimated_bytes'] += retained
        for volume in volumes.values():
            reserve = volume['reserve_bytes']
            volume['required_bytes'] = volume['estimated_bytes'] + volume['temporary_bytes'] + reserve if reserve is not None else None
            free = volume['free_bytes']
            volume['shortfall_bytes'] = max(0, volume['required_bytes'] - free) if free is not None and reserve is not None else None
            volume['can_fit'] = volume['shortfall_bytes'] == 0 if volume['shortfall_bytes'] is not None else None
        cache_unknown = not finished and any(amount and rows[key]['root'] and rows[key]['network']
            for unit in plan.units.values() for key, amount in unit.items())
        return dict(estimated_bytes=generated + source_bytes, temporary_bytes=0,
                    cache_unknown=cache_unknown, volumes=list(volumes.values()),
                    can_fit=False if any(v['can_fit'] is False for v in volumes.values()) else
                            True if all(v['can_fit'] is True for v in volumes.values()) else None)
