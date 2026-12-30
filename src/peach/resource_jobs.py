"""交互式资源查询。工作线程只返回本来源结果，合并、超时和落盘由每部作品的协调线程负责。"""
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from contextvars import copy_context
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from threading import Event, RLock, Thread
import json
import logging
import time
import uuid

from .catalog_rules import normalise_code_key
from .ingest_notices import NOTICES
from .fsutil import atomic_write_text
from .magnet_chain import CHAIN, edition_rank
from .scraping_access import RESOURCE_LIMIT, paused_until
from .sources.javdb import merge_resources
from .user_messages import UserValueError

SOURCES = tuple(s.key for s in CHAIN[:4])
DEFAULTS = dict(sources=list(SOURCES), parallel=4, works=2, timeout=10, total=15,
                reviews=True, prefer_hd=True, stale=True, progressive=True)
LIMITS = dict(parallel=(1, 4), works=(1, 4), timeout=(2, 30), total=(3, 60))
POOL = ThreadPoolExecutor(max_workers=16, thread_name_prefix="PeachResource")


def settings(data):
    if not isinstance(data, dict) or set(data) - DEFAULTS.keys():
        raise ValueError("settings")
    result = {**DEFAULTS, **data}
    for key, (low, high) in LIMITS.items():
        if type(result[key]) is not int or not low <= result[key] <= high:
            raise ValueError(key)
    for key in ("reviews", "prefer_hd", "stale", "progressive"):
        if type(result[key]) is not bool:
            raise ValueError(key)
    sources = result["sources"]
    if not isinstance(sources, list) or not sources or not all(s in SOURCES for s in sources):
        raise ValueError("sources")
    result["sources"] = [key for key in SOURCES if key in sources]
    return result


def lifetime(released, result):
    if not result.get("complete") or result.get("cache_stale"):
        return 60
    if not result["items"]:
        return 3600
    try:
        age = (date.today() - date.fromisoformat((released or "")[:10])).days
    except ValueError:
        return 86400
    return 3600 * (2 if age < 0 else 4 if age <= 7 else 12 if age <= 30 else 24 if age < 180 else 168)


@dataclass
class Job:
    code: str
    options: dict
    preferences: tuple
    baseline: dict
    retry: str
    token: str = field(default_factory=lambda: uuid.uuid4().hex)
    stop: Event = field(default_factory=Event)
    started: float = field(default_factory=time.monotonic)
    last_seen: float = field(default_factory=time.monotonic)
    snapshot: dict = field(default_factory=dict)
    results: dict = field(default_factory=dict)
    statuses: dict = field(default_factory=dict)


class ResourceJobs:
    def __init__(self, store):
        self.store = store
        self.lock = RLock()
        self.running = {}
        self.recent = {}
        self.waiting = {}
        self.watchers = {}
        self.path = store.root / "resource-search.json"
        try:
            self.options = settings(json.loads(self.path.read_text("utf8")))
        except (OSError, ValueError):
            self.options = settings({})

    def configure(self, data):
        options = settings(data)
        with self.lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_text(self.path, json.dumps(options), mode=0o600)
            self.options = options
        return options

    def _watch(self, token, watcher):
        now = time.monotonic()
        leases = self.watchers.setdefault(token, {})
        if len(leases) < 128 or watcher in leases:
            leases[watcher] = now

    def cancel(self, token, watcher=""):
        with self.lock:
            leases = self.watchers.get(token, {})
            if watcher not in leases:
                return False
            del leases[watcher]
            if any(time.monotonic() - seen < 8 for seen in leases.values()):
                return True
            self.watchers.pop(token, None)
            for code, (queued_token, _, _) in list(self.waiting.items()):
                if queued_token == token:
                    del self.waiting[code]
                    return True
            for job in self.running.values():
                if job.token == token:
                    job.stop.set()
                    return True
        return False

    def query(self, code, args, released=None, preferences=()):
        code = normalise_code_key(code)
        token = str(args.get("job") or "")
        watcher = str(args.get("watcher") or "")[:80]
        retry = str(args.get("retry_source") or "")
        with self.lock:
            opts = self.options
            if retry and retry not in opts["sources"]:
                raise UserValueError("errors.resourceSearch.invalidRetrySource")
            if token in self.recent and self.recent[token].code == code and self.recent[token].options == opts:
                return self.recent[token].snapshot
            if code in self.running:
                current = self.running[code]
                self._watch(current.token, watcher)
                current.last_seen = time.monotonic()
                if current.stop.is_set() and not token:
                    return {"state": "busy", "queued": True, "items": [], "error": ""}
                return current.snapshot
            now = time.monotonic()
            # 排队由可见卡片的轮询续租，用户离开后不再启动后台查询。
            for key, (waiting_token, _, seen) in list(self.waiting.items()):
                if now - seen >= 8:
                    self.waiting.pop(key)
                    self.watchers.pop(waiting_token, None)
            if not retry and args.get("refresh") != "1":
                last = next((j for j in reversed(self.recent.values()) if j.code == code), None)
                if last and not last.snapshot["complete"] and not last.stop.is_set() and last.options == opts and now - last.started < 60:
                    return {**last.snapshot, "cached": True}
            with self.store.cache_lock:
                hit = self.store.cache.get(code)
                saved = self.store.saved_wall.get(code, 0)
            cached = hit[1] if hit else {}
            if cached.get("resource_options", DEFAULTS) != opts:
                cached = {}
            if cached and not retry and args.get("refresh") != "1" and 0 <= time.time()-saved < lifetime(released, cached):
                return {**cached, "cached": True}
            baseline = cached if opts["stale"] or retry else {}
            queued_token, start, _ = self.waiting.get(code, (uuid.uuid4().hex, now, now))
            if now - start >= opts["total"]:
                self.waiting.pop(code, None)
                self.watchers.pop(queued_token, None)
                return {**baseline, "state": "error", "error": "", "items": baseline.get("items", []),
                        "sources": {key: {"state": "timeout"} for key in opts["sources"]}}
            if len(self.running) >= opts["works"]:
                # 快速切换作品时，让已无人轮询的查询让出位置，仍在查看的其他卡片不受影响。
                oldest = min(self.running.values(), key=lambda item: item.last_seen)
                if now - oldest.last_seen > (8 if any(self.watchers.get(oldest.token, {})) else 3):
                    oldest.stop.set()
                if len(self.waiting) < 128 or code in self.waiting:
                    self._watch(queued_token, watcher)
                    self.waiting[code] = (queued_token, start, now)
                return {**baseline, "state": "busy", "queued": True, "job": queued_token,
                        "items": baseline.get("items", []), "error": "", "cache_stale": bool(baseline)}
            self.waiting.pop(code, None)
            job = Job(code, opts, preferences, baseline, retry, token=queued_token, started=start)
            job.statuses = {key: {"state": "pending"} for key in ([retry] if retry else opts["sources"])}
            job.snapshot = self._snapshot(job)
            self._watch(job.token, watcher)
            self.running[code] = job
            Thread(target=copy_context().run, args=(self._run, job), daemon=True, name="PeachResourceJob").start()
            return job.snapshot

    def _snapshot(self, job, done=False):
        base = job.baseline
        statuses = {**(base.get("sources", {}) if job.retry else {}), **job.statuses}
        parts = [job.results[k] for k in SOURCES if k in job.results]
        incomplete = any(s["state"] != "ready" for s in statuses.values())
        stale = bool(base.get("items")) and (not done or incomplete)
        if not done and not job.options["progressive"]:
            parts = []
        if stale or job.retry:
            parts.append(base)
        items = merge_resources([row for part in parts for row in part.get("items", [])])
        if job.options["prefer_hd"]:
            def rank(row):
                preference = edition_rank(row, job.code, job.preferences) if job.preferences and row["protocol"] == "magnet" else 0
                return (preference, -int(row.get("resolution") or 0), -int(row.get("seeders") or 0))
            items.sort(key=rank)
        pages = {p["url"]: p for part in parts for p in part.get("source_pages", [])}
        result = dict(ok=True, state="busy" if not done else "ready" if items or not incomplete else "error",
                      items=items[:128], error="", complete=done and not incomplete, sources=statuses,
                      source_pages=list(pages.values()), cache_stale=stale, resource_options=job.options,
                      edition_preferences=list(job.preferences), checked_at=base.get("checked_at") if stale else
                      datetime.now(timezone.utc).isoformat())
        if not done:
            result["job"] = job.token
        for key in ("warnings", "warning_codes", "warning_params", "warning_sources", "connection_checks"):
            result[key] = [v for part in job.results.values() for v in (part.get(key) or [])]
        result["retry_sources"] = [key for key, status in statuses.items() if status["state"] not in ("ready","pending","searching")]
        return result

    def _run(self, job):
        pending = list(job.statuses)
        active = {}
        end = job.started + job.options["total"]
        try:
            while (pending or active) and not job.stop.is_set() and time.monotonic() < end:
                while pending and len(active) < job.options["parallel"] and not job.stop.is_set():
                    key = pending.pop(0)
                    until = paused_until(self.store.root, key)
                    if until and until > time.time():
                        job.statuses[key] = dict(state="cooldown", until=until)
                        continue
                    deadline = min(end, time.monotonic() + job.options["timeout"])
                    job.statuses[key] = dict(state="searching")
                    future = POOL.submit(copy_context().run, self._fetch, job, key, deadline)
                    active[future] = (key, deadline)
                if job.statuses != {k: job.snapshot["sources"].get(k) for k in job.statuses}:
                    job.snapshot = self._snapshot(job)
                    NOTICES.resource_changed(job.token)
                if not active:
                    break
                delay = max(0, min(deadline for _, deadline in active.values()) - time.monotonic())
                wait(active, timeout=min(delay, .2), return_when=FIRST_COMPLETED)
                if job.stop.is_set():
                    break
                for future, (key, deadline) in list(active.items()):
                    if not future.done():
                        if time.monotonic() < deadline:
                            continue
                        future.cancel()
                        job.statuses[key] = dict(state="timeout")
                    else:
                        try:
                            part = future.result()
                            job.results[key] = part
                            status = "ready" if part["state"] == "ready" and not part.get("unfetched_sources") else "error"
                            if status == "error" and time.monotonic() >= deadline:
                                status = "timeout"
                            job.statuses[key] = dict(state=status, count=len(part["items"]))
                            if status == "error" and (until := paused_until(self.store.root, key)):
                                job.statuses[key].update(state="cooldown", until=until)
                        except TimeoutError:
                            job.statuses[key] = dict(state="cancelled" if job.stop.is_set() else "timeout")
                        except Exception:
                            job.statuses[key] = dict(state="error")
                    del active[future]
        except Exception:
            logging.getLogger(__name__).exception("Resource job failed")
        finally:
            for future in active:
                future.cancel()
            for key, status in job.statuses.items():
                if status["state"] in ("pending", "searching"):
                    job.statuses[key] = dict(state="cancelled" if job.stop.is_set() else "timeout")
            with self.lock:
                self.running.pop(job.code, None)
                self.watchers.pop(job.token, None)
                job.snapshot = self._snapshot(job, done=True)
                save = not job.stop.is_set() and (bool(job.results) or not job.baseline)
                job.results.clear()
                job.baseline = {}
                self.recent[job.token] = job
                NOTICES.resource_changed(job.token)
                if len(self.recent) > 32:
                    del self.recent[next(iter(self.recent))]
                if save:
                    self.store._remember(job.code, dict(job.snapshot))

    def _fetch(self, job, key, deadline):
        if job.stop.is_set() or time.monotonic() >= deadline:
            raise TimeoutError
        RESOURCE_LIMIT.set((job.stop, deadline))
        return self.store.fetcher(self.store.root, job.code, retry_source=key, deadline=deadline,
                                  edition_preferences=job.preferences, reviews=job.options["reviews"])
