"""QNAP NAS 迅雷（xunlei-pan）本地代理客户端、配置存储与 OfflineProvider 适配器。

通过运行在 NAS 局域网上的轻量鉴权代理（转发到 127.0.0.1:21066）与 xunlei-pan 通信：
- 动态解析 `/assets/index.*.js` 中的 `pan-auth` 签名盐并按 `/device/now` 校时，不硬编码版本私有盐。
- 凭据（Proxy Token）只存在本机 `CredentialStore`（键 `xunlei_proxy`），不落普通 JSON 配置、不进日志与响应。
- 彻底屏蔽迅雷原接口里的广告横幅、会员弹窗与限次推广字段，只提取任务状态、设备空间与下载目录。
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any, Mapping, Sequence
from urllib.parse import urlsplit

import httpx

from .downloads import (
    DONE,
    ERROR,
    MISSING,
    RUNNING,
    DownloadError,
    Magnet,
    RemoteStatus,
    normalise_info_hash,
)
from . import interface_text
from .follow_secrets import CredentialError, CredentialStore
from .fsutil import atomic_write_text
from .user_messages import UserValueError

LOGGER = logging.getLogger(__name__)

XUNLEI_CREDENTIAL = "xunlei_proxy"
CONFIG_FILENAME = "xunlei_config.json"

ALL_PHASES = (
    "PHASE_TYPE_RUNNING,"
    "PHASE_TYPE_PENDING,"
    "PHASE_TYPE_PAUSED,"
    "PHASE_TYPE_ERROR,"
    "PHASE_TYPE_COMPLETE"
)

PHASE_TO_STATUS = {
    "PHASE_TYPE_RUNNING": "running",
    "PHASE_TYPE_PENDING": "pending",
    "PHASE_TYPE_PAUSED": "paused",
    "PHASE_TYPE_ERROR": "error",
    "PHASE_TYPE_COMPLETE": "completed",
}

_SALT_CACHE_LOCK = threading.Lock()
_SALT_CACHE: dict[str, tuple[str, float]] = {}
_SALT_TTL_SECONDS = 3600.0


@dataclass(frozen=True)
class PathMapping:
    nas_prefix: str
    local_prefix: str

    def payload(self) -> dict[str, str]:
        return {"nas_prefix": self.nas_prefix, "local_prefix": self.local_prefix}


@dataclass(frozen=True)
class XunleiConfig:
    address: str = ""
    device_space: str = ""
    download_dir: str = ""
    path_mappings: tuple[PathMapping, ...] = ()
    auto_ingest: bool = True
    skip_existing: bool = True
    filter_small_files: bool = True
    min_file_size_mb: int = 500

    def payload(self, *, token_set: bool = False) -> dict[str, Any]:
        return {
            "address": self.address,
            "device_space": self.device_space,
            "download_dir": self.download_dir,
            "path_mappings": [item.payload() for item in self.path_mappings],
            "auto_ingest": self.auto_ingest,
            "skip_existing": self.skip_existing,
            "filter_small_files": self.filter_small_files,
            "min_file_size_mb": self.min_file_size_mb,
            "token_set": token_set,
            "configured": bool(self.address),
        }


def clean_xunlei_address(raw: Any) -> str:
    text = str(raw or "").strip().rstrip("/")
    if not text:
        return ""
    if "://" not in text:
        text = "http://" + text
    parsed = urlsplit(text)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise UserValueError("errors.xunlei.invalidAddress")
    return f"{parsed.scheme}://{parsed.netloc}{parsed.path}".rstrip("/")


def normalise_mappings(raw: Any) -> tuple[PathMapping, ...]:
    if not isinstance(raw, Sequence) or isinstance(raw, (str, bytes)):
        return ()
    result: list[PathMapping] = []
    seen: set[tuple[str, str]] = set()
    for entry in raw:
        if not isinstance(entry, Mapping):
            continue
        nas = str(entry.get("nas_prefix") or "").strip().rstrip("/")
        local = str(entry.get("local_prefix") or "").strip().rstrip("\\/")
        if not nas or not local:
            continue
        key = (nas.casefold(), local.casefold())
        if key in seen:
            continue
        seen.add(key)
        result.append(PathMapping(nas_prefix=nas, local_prefix=local))
    return tuple(result)


def load_xunlei_config(state_root: Path) -> XunleiConfig:
    path = Path(state_root) / CONFIG_FILENAME
    if not path.is_file():
        return XunleiConfig()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return XunleiConfig()
    if not isinstance(data, Mapping):
        return XunleiConfig()
    try:
        address = clean_xunlei_address(data.get("address"))
    except UserValueError:
        address = ""
    return XunleiConfig(
        address=address,
        device_space=str(data.get("device_space") or "").strip(),
        download_dir=str(data.get("download_dir") or "").strip(),
        path_mappings=normalise_mappings(data.get("path_mappings")),
        auto_ingest=bool(data.get("auto_ingest", True)),
        skip_existing=bool(data.get("skip_existing", True)),
        filter_small_files=bool(data.get("filter_small_files", True)),
        min_file_size_mb=max(0, _int_value(data.get("min_file_size_mb"), 500)),
    )


def save_xunlei_config(state_root: Path, config: XunleiConfig) -> XunleiConfig:
    path = Path(state_root) / CONFIG_FILENAME
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "address": config.address,
        "device_space": config.device_space,
        "download_dir": config.download_dir,
        "path_mappings": [item.payload() for item in config.path_mappings],
        "auto_ingest": config.auto_ingest,
        "skip_existing": config.skip_existing,
        "filter_small_files": config.filter_small_files,
        "min_file_size_mb": config.min_file_size_mb,
    }
    atomic_write_text(path, json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    return config


def load_xunlei_token(credentials: CredentialStore) -> str:
    try:
        cred = credentials.load(XUNLEI_CREDENTIAL)
    except CredentialError:
        return ""
    if not cred:
        return ""
    return str(cred.values.get("token") or "").strip()


def has_xunlei_token(credentials: CredentialStore) -> bool:
    try:
        return "token" in credentials.describe(XUNLEI_CREDENTIAL).get("fields", ())
    except CredentialError:
        return False


def save_xunlei_token(credentials: CredentialStore, token: str) -> None:
    cleaned = str(token or "").strip()
    if cleaned:
        credentials.save(XUNLEI_CREDENTIAL, {"token": cleaned})
    else:
        credentials.delete(XUNLEI_CREDENTIAL)


def map_nas_path_to_local(nas_path: str, mappings: Sequence[PathMapping]) -> str:
    """将 NAS POSIX 路径按最长前缀映射为本机 Windows 挂载路径。"""
    raw = str(nas_path or "").strip()
    if not raw:
        return ""
    normalised = raw.replace("\\", "/")
    ordered = sorted(mappings, key=lambda item: len(item.nas_prefix), reverse=True)
    for item in ordered:
        prefix = item.nas_prefix.rstrip("/")
        if normalised == prefix:
            return item.local_prefix
        if normalised.startswith(prefix + "/"):
            tail = normalised[len(prefix) + 1 :]
            if not tail:
                return item.local_prefix
            parts = PurePosixPath(tail).parts
            return str(PureWindowsPath(item.local_prefix, *parts))
    return ""


def extract_pan_auth_salt(js_text: str) -> str:
    """从 xunlei-pan 前端编译产物中动态提取 pan-auth 拼接盐。"""
    fn_name = ""
    match_hdr = re.search(r'(\w+)\s*=\s*(\w+)\(\w+\)[\s\S]{0,300}?"pan-auth"\s*:\s*\1', js_text)
    if match_hdr:
        fn_name = match_hdr.group(2)
    candidates = [fn_name] if fn_name else []
    if "J8e" not in candidates:
        candidates.append("J8e")

    for name in candidates:
        match_fn = re.search(
            rf'function\s+{re.escape(name)}\s*\(\w+\)\s*\{{return\s+\w+\+"\."\+\w+\(\w+\+([^}}]+)\)\}}',
            js_text,
        )
        if not match_fn:
            continue
        calls = re.findall(r"(\w+)\(\)", match_fn.group(1))
        if not calls:
            continue
        chunks: list[str] = []
        for fn in calls:
            mc = re.search(rf'function\s+{re.escape(fn)}\s*\(\)\s*\{{return"([^"]*)"\}}', js_text)
            if not mc:
                chunks = []
                break
            chunks.append(mc.group(1))
        if chunks:
            return "".join(chunks)
    raise DownloadError("config", "errors.xunlei.saltUnavailable")


def compute_pan_auth(now_ts: int, salt: str) -> str:
    digest = hashlib.md5(f"{now_ts}{salt}".encode("utf-8")).hexdigest()
    return f"{now_ts}.{digest}"


def format_sub_file_index(indices: Sequence[int]) -> str:
    """将选中的子文件序号列表压缩为迅雷原生范围写法，如 [0,1,3,4] -> '0-1,3-4'。"""
    ordered = sorted({int(i) for i in indices if int(i) >= 0})
    if not ordered:
        return ""
    ranges: list[str] = []
    start = end = ordered[0]
    for idx in ordered[1:]:
        if idx == end + 1:
            end = idx
        else:
            ranges.append(f"{start}-{end}" if end > start else str(start))
            start = end = idx
    ranges.append(f"{start}-{end}" if end > start else str(start))
    return ",".join(ranges)


def extract_sub_files(resource: Mapping[str, Any]) -> list[dict[str, Any]]:
    """递归展开迅雷 resource/list 返回的种子内子文件列表。"""
    out: list[dict[str, Any]] = []

    def _walk(node: Mapping[str, Any]) -> None:
        directory = node.get("dir")
        children = directory.get("resources") if isinstance(directory, Mapping) else None
        if isinstance(children, list) and children:
            for child in children:
                if isinstance(child, Mapping):
                    _walk(child)
            return
        if node.get("is_dir"):
            return
        idx_raw = str(node.get("file_index") or "").strip()
        idx = _int_value(idx_raw, -1) if idx_raw != "" else -1
        out.append({
            "name": str(node.get("name") or "").strip(),
            "file_size": _int_value(node.get("file_size"), 0),
            "file_index": idx,
        })

    top_dir = resource.get("dir")
    if isinstance(top_dir, Mapping) and isinstance(top_dir.get("resources"), list) and top_dir["resources"]:
        _walk(resource)
    return out


def _int_value(raw: Any, default: int = 0) -> int:
    try:
        return int(float(raw))
    except (TypeError, ValueError):
        return default


def _float_value(raw: Any, default: float = 0.0) -> float:
    try:
        return float(raw)
    except (TypeError, ValueError):
        return default


def normalise_task(raw: Mapping[str, Any], mappings: Sequence[PathMapping] = ()) -> dict[str, Any]:
    params = raw.get("params") if isinstance(raw.get("params"), Mapping) else {}
    phase = str(raw.get("phase") or "")
    status = PHASE_TO_STATUS.get(phase, "pending")
    progress = max(0.0, min(100.0, _float_value(raw.get("progress"), 0.0)))
    if status == "completed" and progress < 100.0:
        progress = 100.0
    file_size = _int_value(raw.get("file_size"), 0)
    checked_size = _int_value(params.get("checked_size"), 0)
    downloaded_size = file_size if status == "completed" else (
        checked_size if checked_size > 0 else int(file_size * progress / 100.0)
    )
    raw_speed = _int_value(params.get("speed"), 0)
    speed = raw_speed if status == "running" else 0
    remaining = max(0, file_size - downloaded_size) if file_size > 0 else 0
    eta_seconds = int(remaining / speed) if (status == "running" and speed > 0 and remaining > 0) else None
    nas_path = str(params.get("real_path") or "").strip()
    local_path = map_nas_path_to_local(nas_path, mappings) if nas_path else ""
    url = str(params.get("url") or "").strip()
    info_hash = str(params.get("info_hash") or params.get("hash") or "").strip().lower()
    name = str(raw.get("name") or raw.get("file_name") or "").strip()
    file_name = str(raw.get("file_name") or name).strip()
    task_type = str(raw.get("type") or "user#download-url")
    return {
        "id": str(raw.get("id") or ""),
        "name": name,
        "file_name": file_name,
        "task_type": task_type,
        "phase": phase,
        "status": status,
        "progress": round(progress, 1),
        "speed": speed,
        "eta_seconds": eta_seconds,
        "file_size": file_size,
        "downloaded_size": downloaded_size,
        "created_time": str(raw.get("created_time") or ""),
        "updated_time": str(raw.get("updated_time") or ""),
        "url": url,
        "info_hash": info_hash,
        "nas_path": nas_path,
        "local_path": local_path,
        "message": str(raw.get("message") or ""),
    }


@dataclass
class XunleiDeviceSummary:
    connected: bool = False
    device_name: str = ""
    device_space: str = ""
    client_version: str = ""
    download_running: bool = False
    download_paths: tuple[str, ...] = ()
    disk_used: int = 0
    disk_total: int = 0
    quota_used: int = 0
    quota_total: int = 0

    def payload(self) -> dict[str, Any]:
        return {
            "connected": self.connected,
            "device_name": self.device_name,
            "device_space": self.device_space,
            "client_version": self.client_version,
            "download_running": self.download_running,
            "download_paths": list(self.download_paths),
            "disk_used": self.disk_used,
            "disk_total": self.disk_total,
            "quota_used": self.quota_used,
            "quota_total": self.quota_total,
        }


class XunleiClient:
    """与 QNAP xunlei-pan（经本地代理）通信的 HTTP 客户端。"""

    def __init__(
        self,
        address: str,
        token: str = "",
        *,
        device_space: str = "",
        transport: httpx.BaseTransport | None = None,
        timeout: float = 15.0,
    ) -> None:
        self.address = clean_xunlei_address(address)
        if not self.address:
            raise DownloadError("config", "errors.xunlei.notConfigured")
        self.token = str(token or "").strip()
        self.device_space = str(device_space or "").strip()
        self.transport = transport
        self.timeout = timeout
        self._time_offset: int | None = None

    def _base_headers(self) -> dict[str, str]:
        headers: dict[str, str] = {}
        if self.token:
            headers["X-Proxy-Token"] = self.token
        return headers

    def _http(self) -> httpx.Client:
        return httpx.Client(transport=self.transport, timeout=self.timeout, trust_env=False)

    def _get_salt(self, http: httpx.Client, *, force_refresh: bool = False) -> str:
        now_mono = time.monotonic()
        if not force_refresh:
            with _SALT_CACHE_LOCK:
                cached = _SALT_CACHE.get(self.address)
                if cached and (now_mono - cached[1]) < _SALT_TTL_SECONDS:
                    return cached[0]
        try:
            index_resp = http.get(f"{self.address}/", headers=self._base_headers())
        except httpx.HTTPError as exc:
            raise DownloadError("network", "errors.xunlei.unreachable", {"error": str(exc)}, channel_down=True) from None
        if index_resp.status_code == 401:
            raise DownloadError("config", "errors.xunlei.unauthorized")
        if index_resp.status_code >= 500:
            raise DownloadError("network", "errors.xunlei.upstreamDown", channel_down=True)
        match = re.search(r'src="([^"]*assets/index\.[^"]+\.js)"', index_resp.text)
        if not match:
            raise DownloadError("config", "errors.xunlei.saltUnavailable")
        js_path = "/" + match.group(1).lstrip("./")
        try:
            js_resp = http.get(f"{self.address}{js_path}", headers=self._base_headers())
        except httpx.HTTPError as exc:
            raise DownloadError("network", "errors.xunlei.unreachable", {"error": str(exc)}, channel_down=True) from None
        if js_resp.status_code != 200:
            raise DownloadError("config", "errors.xunlei.saltUnavailable")
        salt = extract_pan_auth_salt(js_resp.text)
        with _SALT_CACHE_LOCK:
            _SALT_CACHE[self.address] = (salt, now_mono)
        return salt

    def _now_ts(self, http: httpx.Client) -> int:
        local_now = int(time.time())
        if self._time_offset is None:
            try:
                resp = http.get(f"{self.address}/device/now", headers=self._base_headers())
                if resp.status_code == 200:
                    server_now = _int_value(resp.json().get("now"), local_now)
                    self._time_offset = server_now - local_now
            except (httpx.HTTPError, ValueError):
                self._time_offset = 0
        return local_now + (self._time_offset or 0)

    def _request_json(
        self,
        method: str,
        path: str,
        *,
        params: Mapping[str, Any] | Sequence[tuple[str, str]] | None = None,
        json_body: Mapping[str, Any] | None = None,
        space_header: str = "",
        retry_auth: bool = True,
    ) -> dict[str, Any]:
        with self._http() as http:
            salt = self._get_salt(http)
            now_ts = self._now_ts(http)
            headers = {
                **self._base_headers(),
                "pan-auth": compute_pan_auth(now_ts, salt),
                "Device-Space": space_header,
            }
            if json_body is not None:
                headers["Content-Type"] = "application/json"
            try:
                resp = http.request(method, f"{self.address}{path}", params=params, json=json_body, headers=headers)
            except httpx.HTTPError as exc:
                raise DownloadError("network", "errors.xunlei.unreachable", {"error": str(exc)}, channel_down=True) from None

            if resp.status_code == 401:
                raise DownloadError("config", "errors.xunlei.unauthorized")
            if resp.status_code == 403 and retry_auth:
                self._time_offset = None
                salt = self._get_salt(http, force_refresh=True)
                now_ts = self._now_ts(http)
                headers["pan-auth"] = compute_pan_auth(now_ts, salt)
                try:
                    resp = http.request(method, f"{self.address}{path}", params=params, json=json_body, headers=headers)
                except httpx.HTTPError as exc:
                    raise DownloadError("network", "errors.xunlei.unreachable", {"error": str(exc)}, channel_down=True) from None

            if resp.status_code >= 500:
                raise DownloadError("network", "errors.xunlei.upstreamDown", channel_down=True)
            if not resp.is_success:
                raise DownloadError("rejected", "errors.xunlei.http", {"status": resp.status_code})
            try:
                data = resp.json()
            except ValueError:
                raise DownloadError("config", "errors.xunlei.invalidReply") from None
            if not isinstance(data, dict):
                raise DownloadError("config", "errors.xunlei.invalidReply")
            return data

    def _collect_download_paths_and_disk(
        self,
        info: Mapping[str, Any],
    ) -> tuple[list[str], int, int]:
        downloads = info.get("downloads") if isinstance(info.get("downloads"), list) else []
        download_paths: list[str] = []
        disk_used = 0
        disk_total = 0

        try:
            cfg = self._request_json("GET", "/device/config")
            cfg_paths = cfg.get("download_paths") if isinstance(cfg.get("download_paths"), list) else []
            for p in cfg_paths:
                cleaned = str(p or "").strip()
                if cleaned and cleaned not in download_paths:
                    download_paths.append(cleaned)
        except DownloadError:
            pass

        for item in downloads:
            if not isinstance(item, Mapping):
                continue
            path = str(item.get("path") or "").strip()
            if path and not item.get("is_root_path", False):
                if path not in download_paths and (path + "/") not in download_paths:
                    download_paths.append(path + "/")
                if disk_total == 0:
                    disk_used = _int_value(item.get("usage"), 0)
                    disk_total = _int_value(item.get("limit"), 0)

        if disk_total == 0 and downloads and isinstance(downloads[0], Mapping):
            disk_used = _int_value(downloads[0].get("usage"), 0)
            disk_total = _int_value(downloads[0].get("limit"), 0)

        return download_paths, disk_used, disk_total

    def _fetch_quota(self) -> tuple[int, int]:
        try:
            about = self._request_json("GET", "/drive/v1/about")
            quota = about.get("quota") if isinstance(about.get("quota"), Mapping) else {}
            return _int_value(quota.get("usage"), 0), _int_value(quota.get("limit"), 0)
        except DownloadError:
            return 0, 0

    def _fetch_runner_identity(self, default_name: str, default_target: str) -> tuple[str, str]:
        device_name = default_name
        target = default_target
        try:
            runners = self._request_json("GET", "/drive/v1/tasks", params={"type": "user#runner", "space": "", "limit": "10"})
            runner_tasks = runners.get("tasks") if isinstance(runners.get("tasks"), list) else []
            if runner_tasks and isinstance(runner_tasks[0], Mapping):
                rname = str(runner_tasks[0].get("name") or "").strip()
                if rname:
                    device_name = rname
                if not target:
                    rparams = runner_tasks[0].get("params") or {}
                    if isinstance(rparams, Mapping) and rparams.get("target"):
                        target = str(rparams["target"]).strip()
        except DownloadError:
            pass
        return device_name, target

    def device_summary(self) -> XunleiDeviceSummary:
        info = self._request_json("GET", "/device/info")
        download_paths, disk_used, disk_total = self._collect_download_paths_and_disk(info)
        quota_used, quota_total = self._fetch_quota()
        default_name = str(info.get("product_name") or "NAS").strip()
        default_target = self.device_space or str(info.get("target") or "").strip()
        device_name, target = self._fetch_runner_identity(default_name, default_target)
        if target and not self.device_space:
            self.device_space = target

        return XunleiDeviceSummary(
            connected=bool(info.get("is_connected", True)),
            device_name=device_name,
            device_space=target,
            client_version=str(info.get("client_version") or ""),
            download_running=bool(info.get("download_running", True)),
            download_paths=tuple(download_paths),
            disk_used=disk_used,
            disk_total=disk_total,
            quota_used=quota_used,
            quota_total=quota_total,
        )

    def ensure_space(self) -> str:
        if self.device_space:
            return self.device_space
        summary = self.device_summary()
        if not summary.device_space:
            raise DownloadError("config", "errors.xunlei.deviceSpaceMissing")
        return summary.device_space

    def list_tasks(
        self,
        *,
        limit: int = 200,
        mappings: Sequence[PathMapping] = (),
    ) -> list[dict[str, Any]]:
        space = self.ensure_space()
        data = self._request_json(
            "GET",
            "/drive/v1/tasks",
            params={
                "space": space,
                "limit": str(max(1, min(limit, 500))),
                "filters": json.dumps({"phase": {"in": ALL_PHASES}}),
            },
        )
        raw_tasks = data.get("tasks") if isinstance(data.get("tasks"), list) else []
        tasks = [
            normalise_task(item, mappings)
            for item in raw_tasks
            if isinstance(item, Mapping) and str(item.get("type") or "") != "user#runner"
        ]
        return tasks

    def resolve_url(self, url: str) -> dict[str, Any]:
        cleaned = str(url or "").strip()
        if not cleaned:
            return {"url": "", "ok": False, "error": interface_text.text("server:errors.xunlei.emptyLink")}
        try:
            data = self._request_json("POST", "/drive/v1/resource/list", json_body={"urls": cleaned})
        except DownloadError as exc:
            return {"url": cleaned, "ok": False, "error": str(exc.detail or exc)}
        lst = data.get("list") if isinstance(data.get("list"), Mapping) else {}
        resources = lst.get("resources") if isinstance(lst.get("resources"), list) else []
        if not resources or not isinstance(resources[0], Mapping):
            return {"url": cleaned, "ok": False, "error": interface_text.text("server:errors.xunlei.noMetadata")}
        res = resources[0]
        meta = res.get("meta") if isinstance(res.get("meta"), Mapping) else {}
        name = str(res.get("name") or "").strip()
        file_size = _int_value(res.get("file_size"), 0)
        file_count = max(1, _int_value(res.get("file_count"), 1))
        info_hash = str(meta.get("hash") or "").strip().lower()
        sub_files = extract_sub_files(res)
        return {
            "url": cleaned,
            "ok": bool(name),
            "name": name,
            "file_name": name,
            "file_size": file_size,
            "file_count": file_count,
            "info_hash": info_hash,
            "sub_files": sub_files,
            "error": "" if name else interface_text.text("server:errors.xunlei.noFileName"),
        }

    def _folder_id(self, space: str, target_dir: str) -> str:
        """迅雷接收目录 ID；首层的 RealPath 可以是一个完整共享目录。"""
        target = PurePosixPath(target_dir)
        parent_id = ""
        parent = None
        while True:
            page_token = ""
            descendants = {}
            while True:
                result = self._request_json("GET", "/drive/v1/files", params={
                    "space": space, "parent_id": parent_id, "page_token": page_token,
                    "filters": json.dumps({"kind": {"eq": "drive#folder"}}),
                })
                for folder in result.get("files", []):
                    raw = folder.get("params", {}).get("RealPath")
                    if not raw or not folder.get("id"):
                        continue
                    path = PurePosixPath(raw)
                    if path == target and ".." not in target.parts:
                        return folder["id"]
                    if path in target.parents and (parent is None or parent in path.parents):
                        descendants[path] = folder["id"]
                page_token = result.get("next_page_token")
                if not page_token:
                    break
            if not descendants:
                raise DownloadError("config", "errors.xunlei.folderMissing", {"path": target_dir})
            parent = max(descendants, key=lambda path: len(path.parts))
            parent_id = descendants[parent]

    def create_task(
        self,
        *,
        url: str,
        name: str,
        file_name: str = "",
        file_size: int = 0,
        total_file_count: int = 1,
        target_dir: str = "",
        sub_file_index: str = "",
    ) -> dict[str, Any]:
        space = self.ensure_space()
        final_name = str(name or file_name or url).strip()
        final_file_name = str(file_name or final_name).strip()
        params: dict[str, Any] = {
            "target": space,
            "url": str(url).strip(),
            "total_file_count": str(max(1, int(total_file_count or 1))),
            "parent_folder_id": self._folder_id(space, target_dir) if target_dir else "",
        }
        if sub_file_index:
            params["sub_file_index"] = str(sub_file_index).strip()
        payload = {
            "type": "user#download-url",
            "name": final_name,
            "file_name": final_file_name,
            "file_size": str(max(0, int(file_size or 0))),
            "space": space,
            "params": params,
        }
        data = self._request_json("POST", "/drive/v1/task", json_body=payload)
        task = data.get("task") if isinstance(data.get("task"), Mapping) else data
        return normalise_task(task) if isinstance(task, Mapping) else {"id": "", "name": final_name}

    def set_task_phase(self, task_id: str, phase: str, *, task_type: str = "user#download-url") -> dict[str, Any]:
        space = self.ensure_space()
        payload = {
            "space": space,
            "type": task_type or "user#download-url",
            "id": str(task_id),
            "set_params": {"spec": json.dumps({"phase": phase})},
        }
        return self._request_json("PATCH", "/drive/v1/task", json_body=payload)

    def delete_tasks(self, task_ids: Sequence[str], *, delete_files: bool = False) -> dict[str, Any]:
        space = self.ensure_space()
        cleaned = [str(tid).strip() for tid in task_ids if str(tid).strip()]
        if not cleaned:
            return {"ok": True, "deleted": 0}
        params: list[tuple[str, str]] = [("space", space)]
        for tid in cleaned:
            params.append(("task_ids", tid))
        if delete_files:
            params.append(("delete_files", "true"))
        return self._request_json("DELETE", "/drive/v1/tasks", params=params)


class XunleiProvider:
    """Peach `OfflineProvider` 协议适配器，支持与现有 DownloadService 协同。"""

    key = "xunlei"
    label = interface_text.text("server:errors.xunlei.provider")

    def __init__(
        self,
        client: XunleiClient,
        *,
        mappings: Sequence[PathMapping] = (),
        filter_small_files: bool = True,
        min_file_size_mb: int = 500,
    ) -> None:
        self.client = client
        self.mappings = tuple(mappings)
        self.filter_small_files = bool(filter_small_files)
        self.min_file_size_mb = max(0, int(min_file_size_mb))

    def submit(self, magnet: Magnet, target: str) -> RemoteStatus:
        resolved = self.client.resolve_url(magnet.uri)
        if not resolved.get("ok"):
            raise DownloadError("invalid_link", "errors.xunlei.resolveFailed", {"reason": resolved.get("error", "")})
        sub_files = resolved.get("sub_files") if isinstance(resolved.get("sub_files"), list) else []
        min_bytes = self.min_file_size_mb * 1024 * 1024 if self.filter_small_files else 0
        file_size = int(resolved.get("file_size") or 0)
        file_count = int(resolved.get("file_count") or 1)
        sub_file_index = ""
        if min_bytes > 0 and sub_files:
            kept = [sf for sf in sub_files if int(sf.get("file_size") or 0) >= min_bytes]
            if kept and len(kept) < len(sub_files):
                indices = [int(sf["file_index"]) for sf in kept if int(sf.get("file_index", -1)) >= 0]
                if indices:
                    sub_file_index = format_sub_file_index(indices)
                    file_count = len(kept)
                    file_size = sum(int(sf.get("file_size") or 0) for sf in kept)
        created = self.client.create_task(
            url=magnet.uri,
            name=resolved["name"] or magnet.name or magnet.info_hash,
            file_name=resolved["file_name"] or magnet.name or magnet.info_hash,
            file_size=file_size,
            total_file_count=file_count,
            target_dir=target,
            sub_file_index=sub_file_index,
        )
        return RemoteStatus(RUNNING, created.get("id") or magnet.info_hash, created.get("name") or resolved["name"])

    def status(self, task) -> RemoteStatus:
        tasks = self.client.list_tasks(mappings=self.mappings)
        target_id = str(getattr(task, "remote_id", "") or "")
        target_hash = ""
        try:
            target_hash = normalise_info_hash(getattr(task, "info_hash", ""))
        except UserValueError:
            pass
        match = None
        for row in tasks:
            if target_id and row["id"] == target_id:
                match = row
                break
            if target_hash and row.get("info_hash") == target_hash:
                match = row
                break
        if match is None:
            return RemoteStatus(MISSING)
        status = match["status"]
        progress = float(match["progress"]) / 100.0
        if status == "completed":
            return RemoteStatus(DONE, match["id"], match["file_name"] or match["name"], 1.0)
        if status == "error":
            return RemoteStatus(ERROR, match["id"], match["name"], progress, message=match["message"])
        return RemoteStatus(RUNNING, match["id"], match["name"], progress)

    def cancel(self, task) -> None:
        remote_id = str(getattr(task, "remote_id", "") or "")
        if remote_id:
            self.client.delete_tasks([remote_id])

    def landed(self, task) -> bool:
        return self.status(task).state == DONE
