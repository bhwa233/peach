"""迅雷完成事件的本机检查点。只跟进启用自动入库后见过的任务，不回扫 NAS 的旧任务。"""
from __future__ import annotations

import hashlib
import json
import os
import time
from datetime import datetime
from pathlib import Path, PureWindowsPath

from .catalog_rules import release_identity
from .fsutil import atomic_write_text


class CompletionLog:
    def __init__(self, directory, config):
        self.path = Path(directory) / "xunlei-ingest-state.json"
        self.instance = hashlib.sha256(json.dumps([config.address, config.device_space,
            [mapping.payload() for mapping in config.path_mappings]]).encode()).hexdigest()
        self.rows = {}
        self.since = time.time()
        self.previous = ""
        try:
            self.previous = self.path.read_text(encoding="utf-8").strip()
            profile = json.loads(self.previous)
            if profile.get("instance") == self.instance and isinstance(profile.get("tasks"), dict):
                self.rows = {k: v for k, v in profile["tasks"].items() if isinstance(v, dict)}
                self.since = float(profile.get("since", self.since))
        except (OSError, ValueError, TypeError, AttributeError):
            pass

    @staticmethod
    def key(task):
        return str(task["id"]) + ":" + str(task.get("created_time") or "")

    def pending(self, tasks):
        active = {}
        for task in tasks:
            if not task.get("id"):
                continue
            token = self.key(task)
            old = self.rows.get(token)
            if task.get("status") in {"running", "pending", "paused"}:
                active[token] = {"state": "watch"}
            else:
                # 前 200 项会随删除、翻页改变，首次出现的旧任务不能当作刚下载完成。
                try:
                    created = datetime.fromisoformat(str(task.get("created_time", "")).replace("Z", "+00:00"))
                    recent = created.tzinfo is not None and self.since <= created.timestamp() <= time.time()
                except (ValueError, OSError, OverflowError):
                    recent = False
                active[token] = old or {"state": "watch" if recent else "existing"}
        # 短暂掉线、空列表或翻页不应丢失尚在下载的记录。
        for token, previous in self.rows.items():
            if len(active) >= 600 and not previous.get("collect"):
                continue
            active.setdefault(token, previous)
        self.rows = active
        return [t for t in tasks if t.get("id") and t.get("status") == "completed" and
                active[self.key(t)].get("state") not in ("existing", "done")]

    def save(self):
        text = json.dumps({"instance": self.instance, "since": self.since, "tasks": self.rows}, sort_keys=True)
        if text != self.previous:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_text(self.path, text + "\n")

    def status(self, task):
        return self.rows.get(self.key(task), {}).get("state", "")

    def mark(self, task, state):
        self.rows[self.key(task)] = {"state": state}

    def ready(self, task, path, cfg, files, extract_code):
        """任务和文件都核对成功，且相邻两轮文件大小与修改时间一致，才交给已有入库流程。"""
        if not files:
            self.mark(task, "missing")
            return None
        if len(files) != 1:
            self.mark(task, "multiple")
            return None
        raw = files[0]
        if not task.get("code") or release_identity(extract_code(PureWindowsPath(raw).name)) != release_identity(task["code"]):
            self.mark(task, "identity")
            return None
        try:
            # 解析挂载目录内的链接，禁止从映射外接入文件。
            source = Path(raw if os.name == "nt" else raw.replace("\\", "/"))
            resolved = source.resolve(strict=True)
            if not any(resolved.is_relative_to(Path(m.local_prefix).resolve()) for m in cfg.path_mappings):
                self.mark(task, "outside")
                return None
            stat = resolved.stat()
            if not resolved.is_file() or not stat.st_size:
                self.mark(task, "missing")
                return None
            expected = int(task.get("file_size") or 0)
            if expected and Path(path).is_file() and stat.st_size != expected:
                self.mark(task, "size")
                return None
        except (OSError, RuntimeError, ValueError):
            self.mark(task, "missing")
            return None
        signature = [hashlib.sha256(raw.encode()).hexdigest(), stat.st_size, stat.st_mtime_ns]
        last = self.rows.get(self.key(task), {})
        self.rows[self.key(task)] = {"state": "stable", "signature": signature}
        return raw if last.get("signature") == signature else None
