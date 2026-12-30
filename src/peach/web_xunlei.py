"""迅雷 NAS 下载管理的 Web 端点：配置读写、连通性检查、任务聚合、智能洗版查重、后台自动入库与本机定位。"""
from __future__ import annotations

from concurrent.futures import Future
import logging
import os
import re
import threading
from datetime import datetime
from pathlib import Path, PureWindowsPath
from typing import Any, Mapping, Sequence
from urllib.parse import quote

from .sources.dmm import JST
from .catalog_rules import (EDITION_RE_4K, EDITION_RE_LTX, EDITION_RE_UC, EDITION_RE_CN, classify_video_editions)
from .catalog_rules import release_code_from_filename, release_code_from_text, release_identity
from .downloads import DownloadError
from .downloads_xunlei import (
    XunleiClient,
    XunleiConfig,
    clean_xunlei_address,
    format_sub_file_index,
    has_xunlei_token,
    load_xunlei_config,
    load_xunlei_token,
    map_nas_path_to_local,
    normalise_mappings,
    save_xunlei_config,
    save_xunlei_token,
)
from . import interface_text, version_policy
from .follow_secrets import CredentialStore
from .ingest_notices import NOTICES
from .interaction import reveal_path
from .xunlei_landing import CompletionLog
from .scan import medium_of
from .user_messages import UserFacingError, UserValueError

LOGGER = logging.getLogger(__name__)

_MAX_BATCH_URLS = 50
_LINK_SPLIT_RE = re.compile(
    r"(?:\r?\n)+|\s+(?=(?:magnet:\?|ed2k://|https?://|thunder://|ftp://))",
    re.IGNORECASE,
)


def extract_download_links(raw: Any) -> list[str]:
    """按换行或协议前空格拆分多条下载链接，保留 ed2k/magnet 文件名内部空格。"""
    chunks: list[str] = []
    if isinstance(raw, str):
        chunks = _LINK_SPLIT_RE.split(raw.strip()) if raw.strip() else []
    elif isinstance(raw, Sequence) and not isinstance(raw, (bytes, bytearray)):
        for item in raw:
            text = str(item or "").strip()
            if text:
                chunks.extend(_LINK_SPLIT_RE.split(text))
    cleaned = [part.strip() for part in chunks if part and part.strip()]
    return list(dict.fromkeys(cleaned))[:_MAX_BATCH_URLS]


def _state_root(contract) -> Path:
    service = getattr(contract, "downloads", None)
    if service is not None and getattr(service, "state_root", None):
        return Path(service.state_root)
    return Path(contract.follow_state_root)


def _credentials(contract) -> CredentialStore:
    service = getattr(contract, "downloads", None)
    if service is not None and getattr(service, "credentials", None):
        return service.credentials
    return CredentialStore(contract.follow_secrets_root)


def _extract_code(name: str, url: str = "") -> str:
    code = release_code_from_filename(name) if name else None
    if not code and name:
        code = release_code_from_text(name)
    if not code and url:
        code = release_code_from_text(url)
    return str(code or "").strip()


def _resolution_label(width: Any, height: Any, codec: Any) -> str:
    h = int(height or 0)
    w = int(width or 0)
    parts: list[str] = []
    if w >= 3800 or h >= 2100:
        parts.append("4K")
    elif h >= 1000:
        parts.append("1080p")
    elif h >= 700:
        parts.append("720p")
    c = str(codec or "").upper()
    if "HEVC" in c or "265" in c:
        parts.append("HEVC")
    elif "AV1" in c:
        parts.append("AV1")
    elif "264" in c or "AVC" in c:
        parts.append("H.264")
    return " ".join(parts)


def _text_quality_flags(text: str) -> dict[str, bool]:
    sample = str(text or "")
    return {
        "is_4k": bool(EDITION_RE_4K.search(sample)),
        "is_ltx": bool(EDITION_RE_LTX.search(sample)),
        "is_uc": bool(EDITION_RE_UC.search(sample)),
        "is_cn": bool(EDITION_RE_CN.search(sample)),
    }


def _format_first_seen_date(value: Any) -> str:
    text = str(value or "").strip()
    if len(text) >= 10 and text[4:5] == "-" and text[7:8] == "-":
        return text[:10]
    return ""


def detect_upgrade_reason(incoming_name: str, existing_asset: Mapping[str, Any] | None) -> str:
    """比较新资源与馆藏已有资产的规格，识别 4K / LTX 修复 / 无码破解洗版升级。"""
    if not existing_asset or not incoming_name:
        return ""
    inc = _text_quality_flags(incoming_name)
    existing_text = f"{existing_asset.get('path', '')} {existing_asset.get('title', '')}"
    ext = _text_quality_flags(existing_text)
    existing_res = str(existing_asset.get("resolution") or "")
    existing_is_4k = ext["is_4k"] or "4K" in existing_res

    gains: list[str] = []
    if inc["is_4k"] and not existing_is_4k:
        gains.append("4K")
    if inc["is_ltx"] and not ext["is_ltx"]:
        gains.append("LTX")
    if inc["is_uc"] and not ext["is_uc"]:
        gains.append("UC")
    if not gains:
        return ""
    prev = existing_res.split()[0] if existing_res else interface_text.text("server:errors.xunlei.previous")
    return f"{prev} → {' '.join(gains)}"


def _load_followed_names(connection) -> set[str]:
    names: set[str] = set()
    try:
        rows = connection.execute(
            "SELECT name FROM follow_author WHERE name IS NOT NULL AND name != ''"
        ).fetchall()
        for row in rows:
            val = str(row[0] or "").strip().casefold()
            if val:
                names.add(val)
    except Exception:
        pass
    return names


def _load_library_index(contract) -> tuple[dict[str, list[dict[str, Any]]], dict[str, dict[str, Any]], set[str]]:
    """一次查询构建 Peach 馆藏索引：按规范番号键、规范化路径索引未删除资产与关注艺人名集合。"""
    by_code = {}
    prefs = version_policy.preference(contract)
    by_path: dict[str, dict[str, Any]] = {}
    with contract.read_connection() as connection:
        followed = _load_followed_names(connection)
        rows = connection.execute(
            "SELECT id, location, code, name, COALESCE(catalog_title, original_title, name, '') AS title, "
            "path, size, width, height, fps, vcodec, creator, medium "
            "FROM asset WHERE disposal IS NULL AND medium='video'"
        ).fetchall()
    for row in rows:
        creator = str(row["creator"] or "").strip()
        code = row["code"] or release_code_from_filename(row["name"])
        asset = {
            "id": int(row["id"]),
            "code": str(code or ""),
            "title": str(row["title"] or ""),
            "path": str(row["path"] or ""),
            "size": int(row["size"] or 0),
            "resolution": _resolution_label(row["width"], row["height"], row["vcodec"]),
            "creator": creator,
            "followed": bool(creator and creator.casefold() in followed),
        }
        path_key = asset["path"].replace("/", "\\").rstrip("\\").casefold()
        if path_key and row["location"] == "local":
            by_path[path_key] = asset
        ident = release_identity(asset["code"]) if asset["code"] else ""
        if ident:
            by_code.setdefault(ident, []).append(asset)
    # 单版本不做规格排序。目录页轮询时只对有多份文件的作品计算偏好。
    indexed = {row["id"]: row for row in rows}
    for copies in by_code.values():
        if len(copies) > 1:
            copies.sort(key=lambda a: (version_policy.media_rank(dict(indexed[a["id"]]), prefs), a["id"]), reverse=True)
    return by_code, by_path, followed


def _local_path_exists(local_path: str) -> bool:
    if not local_path:
        return False
    try:
        return Path(local_path).exists()
    except OSError:
        return False


def _match_path_in_library(local_path, by_path, directories):
    if not local_path:
        return None, False
    norm = str(PureWindowsPath(local_path)).casefold()
    if norm in by_path:
        return by_path[norm], False
    if norm not in directories:
        return None, False
    # 目录前缀只能证明部分文件已登记。读取不完整时禁止整单清理。
    try:
        files = _collect_video_paths(local_path, strict=True)
    except OSError:
        return None, True
    matches = [by_path.get(str(PureWindowsPath(path)).casefold()) for path in files]
    if matches and all(matches):
        return matches[0], False
    return None, any(matches)


def _matching_version(copies, name):
    # 已有任意一版覆盖所需规格就不重复推荐，否则按用户的版本偏好展示首选版本。
    if copies:
        return next((a for a in copies if not detect_upgrade_reason(name, a)), copies[0])
    return None


def annotate_tasks_with_library(
    contract,
    tasks: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    by_code, by_path, _followed = _load_library_index(contract)
    # 只有已完成且未精确命中的目录任务才需要检查子文件。
    candidates = {str(PureWindowsPath(t["local_path"])).casefold() for t in tasks
                  if t.get("status") == "completed" and t.get("local_path")} - by_path.keys()
    directories = set()
    if candidates:
        for path in by_path:
            directories.update(parent for parent in map(str, PureWindowsPath(path).parents) if parent in candidates)
    for task in tasks:
        name = task.get("name", "") or task.get("file_name", "")
        code = _extract_code(name, task.get("url", ""))
        task["code"] = code
        ident = release_identity(code) if code else ""
        local_path = str(task.get("local_path") or "")
        matched_path, partial = None, False
        if task.get("status") == "completed":
            matched_path, partial = _match_path_in_library(local_path, by_path, directories)
        matched_code = _matching_version(by_code.get(ident), name)
        asset = matched_path or matched_code
        status = task.get("status")
        upgrade_reason = "" if matched_path is not None else detect_upgrade_reason(name, matched_code)

        if status == "error":
            peach_status = "error"
        elif partial:
            peach_status = "partial"
        elif matched_path is not None:
            peach_status = "ingested"
        elif status == "completed":
            # 同番号可能是另一个版本。只有路径匹配才允许把任务当作已入库清理。
            if matched_code is not None and not upgrade_reason:
                peach_status = "duplicate"
            elif local_path:
                peach_status = "ready_to_ingest"
            else:
                peach_status = "untracked"
        elif matched_code is not None:
            peach_status = "upgrade" if upgrade_reason else "duplicate"
        else:
            peach_status = "untracked"

        task["peach_status"] = peach_status
        task["peach_asset"] = asset
        task["upgrade_reason"] = upgrade_reason
        task["performer"] = asset.get("creator", "") if asset else ""
        task["followed"] = bool(asset.get("followed")) if asset else False
    return tasks


def _build_client(contract, config: XunleiConfig | None = None, *, token_override: str | None = None) -> tuple[XunleiConfig, XunleiClient]:
    cfg = config or load_xunlei_config(_state_root(contract))
    if not cfg.address:
        raise DownloadError("config", "errors.xunlei.notConfigured")
    token = token_override if token_override is not None else load_xunlei_token(_credentials(contract))
    client = XunleiClient(cfg.address, token, device_space=cfg.device_space)
    return cfg, client


def q_xunlei_config(contract, args) -> dict[str, Any]:
    cfg = load_xunlei_config(_state_root(contract))
    return {
        "ok": True,
        "config": cfg.payload(token_set=has_xunlei_token(_credentials(contract))),
    }


def save_xunlei_settings(contract, body: Mapping[str, Any]) -> dict[str, Any]:
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    current = load_xunlei_config(_state_root(contract))
    address = clean_xunlei_address(body.get("address", current.address))
    device_space = str(body.get("device_space", current.device_space) or "").strip()
    download_dir = str(body.get("download_dir", current.download_dir) or "").strip()
    mappings = (
        normalise_mappings(body["path_mappings"])
        if "path_mappings" in body
        else current.path_mappings
    )
    auto_ingest = bool(body.get("auto_ingest", current.auto_ingest))
    skip_existing = bool(body.get("skip_existing", current.skip_existing))
    filter_small_files = bool(body.get("filter_small_files", current.filter_small_files))
    raw_min_mb = body.get("min_file_size_mb", current.min_file_size_mb)
    try:
        min_file_size_mb = max(0, int(raw_min_mb))
    except (TypeError, ValueError):
        min_file_size_mb = current.min_file_size_mb

    updated = XunleiConfig(
        address=address,
        device_space=device_space,
        download_dir=download_dir,
        path_mappings=mappings,
        auto_ingest=auto_ingest,
        skip_existing=skip_existing,
        filter_small_files=filter_small_files,
        min_file_size_mb=min_file_size_mb,
    )
    save_xunlei_config(_state_root(contract), updated)

    creds = _credentials(contract)
    if body.get("clear_token"):
        save_xunlei_token(creds, "")
    elif isinstance(body.get("token"), str) and body["token"].strip():
        save_xunlei_token(creds, body["token"].strip())

    result: dict[str, Any] = {
        "ok": True,
        "config": updated.payload(token_set=has_xunlei_token(creds)),
    }
    if body.get("check") and updated.address:
        result["check"] = check_xunlei_connection(contract, {})
    return result


def check_xunlei_connection(contract, body: Mapping[str, Any] | None = None) -> dict[str, Any]:
    body = body or {}
    current = load_xunlei_config(_state_root(contract))
    address = clean_xunlei_address(body.get("address")) if body.get("address") else current.address
    device_space = str(body.get("device_space") or current.device_space).strip()
    raw_token = body.get("token")
    token = raw_token.strip() if isinstance(raw_token, str) and raw_token.strip() else load_xunlei_token(_credentials(contract))
    if not address:
        return {"ok": False, "connected": False, "error": interface_text.text("server:errors.xunlei.notConfigured")}
    try:
        client = XunleiClient(address, token, device_space=device_space)
        summary = client.device_summary()
        return {"ok": True, **summary.payload(), "error": ""}
    except (DownloadError, UserFacingError) as exc:
        return {"ok": False, "connected": False, "error": str(getattr(exc, "detail", "") or exc)}


def _empty_summary(cfg: XunleiConfig) -> dict[str, Any]:
    return {
        "total": 0,
        "running": 0,
        "completed": 0,
        "paused": 0,
        "error": 0,
        "ready_to_ingest": 0,
        "ingested": 0,
        "total_speed": 0,
        "disk_used": 0,
        "disk_total": 0,
        "quota_used": 0,
        "quota_total": 0,
        "device_name": "",
        "device_space": cfg.device_space,
        "download_paths": [cfg.download_dir] if cfg.download_dir else [],
        "mount_label": cfg.path_mappings[0].local_prefix if cfg.path_mappings else "",
    }


_task_reads_lock = threading.Lock()
_task_reads: dict[int, Future] = {}


def q_xunlei_tasks(contract, args) -> dict[str, Any]:
    """Share overlapping requests only. Later refreshes always contact the device."""
    key = id(contract)
    with _task_reads_lock:
        pending = _task_reads.get(key)
        if pending is None:
            _task_reads[key] = owner = Future()
    if pending is not None:
        return pending.result()
    try:
        result = _read_xunlei_tasks(contract)
        owner.set_result(result)
        return result
    except BaseException as error:
        owner.set_exception(error)
        raise
    finally:
        with _task_reads_lock:
            _task_reads.pop(key, None)


def _read_xunlei_tasks(contract) -> dict[str, Any]:
    cfg = load_xunlei_config(_state_root(contract))
    creds = _credentials(contract)
    token_set = has_xunlei_token(creds)
    if not cfg.address:
        return {
            "ok": True,
            "configured": False,
            "connected": False,
            "error": "",
            "config": cfg.payload(token_set=token_set),
            "summary": _empty_summary(cfg),
            "tasks": [],
        }

    try:
        _, client = _build_client(contract, cfg)
        device = client.device_summary()
        tasks = client.list_tasks(limit=200, mappings=cfg.path_mappings)
        annotate_tasks_with_library(contract, tasks)
    except (DownloadError, UserFacingError) as exc:
        return {
            "ok": True,
            "configured": True,
            "connected": False,
            "error": str(getattr(exc, "detail", "") or exc),
            "config": cfg.payload(token_set=token_set),
            "summary": _empty_summary(cfg),
            "tasks": [],
        }

    running = sum(1 for t in tasks if t["status"] in ("running", "pending"))
    completed = sum(1 for t in tasks if t["status"] == "completed")
    paused = sum(1 for t in tasks if t["status"] == "paused")
    errored = sum(1 for t in tasks if t["status"] == "error")
    ready_to_ingest = sum(1 for t in tasks if t["peach_status"] in ("ready_to_ingest", "partial"))
    ingested_count = sum(1 for t in tasks if t["peach_status"] == "ingested")
    total_speed = sum(int(t["speed"]) for t in tasks if t["status"] == "running")

    mount_label = cfg.path_mappings[0].local_prefix if cfg.path_mappings else ""
    return {
        "ok": True,
        "configured": True,
        "connected": device.connected,
        "error": "",
        "config": cfg.payload(token_set=token_set),
        "summary": {
            "total": len(tasks),
            "running": running,
            "completed": completed,
            "paused": paused,
            "error": errored,
            "ready_to_ingest": ready_to_ingest,
            "ingested": ingested_count,
            "total_speed": total_speed,
            "disk_used": device.disk_used,
            "disk_total": device.disk_total,
            "quota_used": device.quota_used,
            "quota_total": device.quota_total,
            "device_name": device.device_name,
            "device_space": device.device_space,
            "download_paths": list(device.download_paths),
            "mount_label": mount_label,
        },
        "tasks": tasks,
    }


def _evaluate_size_filter(resolved: Mapping[str, Any], min_bytes: int) -> dict[str, Any]:
    sub_files = resolved.get("sub_files") if isinstance(resolved.get("sub_files"), list) else []
    kept_files = [sf for sf in sub_files if int(sf.get("file_size") or 0) >= min_bytes] if (min_bytes > 0 and sub_files) else list(sub_files)
    filtered_sub_count = max(0, len(sub_files) - len(kept_files))
    kept_indices = [int(sf["file_index"]) for sf in kept_files if int(sf.get("file_index", -1)) >= 0]
    sub_file_index = format_sub_file_index(kept_indices) if (filtered_sub_count > 0 and kept_indices) else ""
    raw_size = int(resolved.get("file_size") or 0)
    effective_size = sum(int(sf.get("file_size") or 0) for sf in kept_files) if (filtered_sub_count > 0 and kept_files) else raw_size
    too_small = False
    if resolved.get("ok") and min_bytes > 0:
        too_small = (len(kept_files) == 0) if sub_files else (0 < raw_size < min_bytes)
    return {
        "too_small": too_small,
        "kept_file_count": len(kept_files) if sub_files else int(resolved.get("file_count") or 1),
        "filtered_file_count": filtered_sub_count,
        "effective_size": effective_size,
        "sub_file_index": sub_file_index,
    }


def _classify_resolve_item(
    resolved: Mapping[str, Any],
    sf_eval: Mapping[str, Any],
    matched_asset: Mapping[str, Any] | None,
    in_xunlei: bool,
) -> tuple[str, bool, str]:
    if not resolved.get("ok"):
        return "error", False, ""
    if sf_eval["too_small"]:
        return "too_small", False, ""
    if matched_asset is not None:
        reason = detect_upgrade_reason(str(resolved.get("name") or ""), matched_asset)
        if reason:
            return "upgrade", True, reason
        return "in_peach", False, ""
    if in_xunlei:
        return "in_xunlei", False, ""
    return "ready", True, ""


def w_xunlei_resolve(contract, body) -> dict[str, Any]:
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    urls = extract_download_links(body.get("urls"))
    if not urls:
        raise UserValueError("api.xunlei.emptyUrls")

    cfg, client = _build_client(contract)
    filter_small = bool(body.get("filter_small_files", cfg.filter_small_files))
    try:
        min_size_mb = max(0, int(body.get("min_file_size_mb", cfg.min_file_size_mb)))
    except (TypeError, ValueError):
        min_size_mb = cfg.min_file_size_mb
    min_bytes = min_size_mb * 1024 * 1024 if filter_small else 0

    by_code, _, _followed = _load_library_index(contract)
    existing_tasks = client.list_tasks(limit=200, mappings=cfg.path_mappings)
    existing_hashes = {t["info_hash"] for t in existing_tasks if t.get("info_hash")}
    existing_urls = {t["url"] for t in existing_tasks if t.get("url")}

    items: list[dict[str, Any]] = []
    counts = {"ready": 0, "upgrade": 0, "filtered": 0, "duplicate": 0, "failed": 0}
    status_bucket = {"ready": "ready", "upgrade": "upgrade", "too_small": "filtered", "in_peach": "duplicate", "in_xunlei": "duplicate", "error": "failed"}

    for url in urls:
        resolved = client.resolve_url(url)
        name = resolved.get("name") or ""
        code = _extract_code(name, url)
        ident = release_identity(code) if code else ""
        matched_asset = _matching_version(by_code.get(ident), name)
        in_xunlei = (resolved.get("info_hash") and resolved["info_hash"] in existing_hashes) or (url in existing_urls)
        sf_eval = _evaluate_size_filter(resolved, min_bytes)
        dedup_status, selected, upgrade_reason = _classify_resolve_item(resolved, sf_eval, matched_asset, in_xunlei)
        counts[status_bucket[dedup_status]] += 1

        items.append({
            **resolved,
            "code": code,
            "dedup_status": dedup_status,
            "selected": selected,
            "peach_asset": matched_asset,
            "upgrade_reason": upgrade_reason,
            "performer": matched_asset.get("creator", "") if matched_asset else "",
            "followed": bool(matched_asset.get("followed")) if matched_asset else False,
            "kept_file_count": sf_eval["kept_file_count"],
            "filtered_file_count": sf_eval["filtered_file_count"],
            "effective_size": sf_eval["effective_size"],
            "sub_file_index": sf_eval["sub_file_index"],
        })

    return {"ok": True, "items": items, "summary": {"total": len(items), **counts}}


def w_xunlei_create(contract, body) -> dict[str, Any]:
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    items = body.get("items")
    if not isinstance(items, Sequence) or isinstance(items, (str, bytes)) or not items:
        raise UserValueError("api.xunlei.emptyItems")
    cfg, client = _build_client(contract)
    target_dir = str(body.get("target_dir") or cfg.download_dir or "").strip()

    submitted: list[dict[str, Any]] = []
    failed: list[dict[str, Any]] = []
    for item in items[:_MAX_BATCH_URLS]:
        if not isinstance(item, Mapping):
            continue
        url = str(item.get("url") or "").strip()
        if not url:
            continue
        try:
            name = str(item.get("name") or "").strip()
            file_name = str(item.get("file_name") or name).strip()
            file_size = int(item.get("file_size") or 0)
            file_count = int(item.get("file_count") or 1)
            sub_file_index = str(item.get("sub_file_index") or "").strip()
            if not name:
                resolved = client.resolve_url(url)
                if not resolved.get("ok"):
                    failed.append({"url": url, "error": resolved.get("error") or interface_text.text("server:errors.xunlei.parse")})
                    continue
                name = resolved["name"]
                file_name = resolved["file_name"]
                file_size = int(resolved.get("file_size") or 0)
                file_count = int(resolved.get("file_count") or 1)
            created = client.create_task(
                url=url,
                name=name,
                file_name=file_name,
                file_size=file_size,
                total_file_count=file_count,
                target_dir=target_dir,
                sub_file_index=sub_file_index,
            )
            submitted.append(created)
        except (DownloadError, UserFacingError, ValueError) as exc:
            failed.append({"url": url, "error": str(getattr(exc, "detail", "") or exc)})

    return {
        "ok": True,
        "submitted": len(submitted),
        "failed": len(failed),
        "tasks": submitted,
        "errors": failed,
    }


def _collect_video_paths(local_target: str, *, strict=False) -> list[str]:
    path = Path(local_target)
    if not path.exists():
        return []
    if path.is_file():
        return [str(PureWindowsPath(str(path)))] if medium_of(path.name) == "video" else []
    found: list[str] = []
    def failed(error):
        raise error

    for root, _dirs, files in os.walk(path, onerror=failed if strict else None):
        for fname in files:
            if medium_of(fname) == "video":
                found.append(str(PureWindowsPath(str(Path(root) / fname))))
    return found


def _lookup_ingested_asset(contract, video_paths: Sequence[str]) -> tuple[int, str]:
    if not video_paths:
        return 0, ""
    placeholders = ",".join("?" for _ in video_paths)
    with contract.read_connection() as connection:
        row = connection.execute(
            f"SELECT id, COALESCE(code, catalog_title, name, '') AS label "
            f"FROM asset WHERE path IN ({placeholders}) AND disposal IS NULL ORDER BY id DESC LIMIT 1",
            list(video_paths),
        ).fetchone()
    if row is None:
        return 0, ""
    return int(row["id"]), str(row["label"] or "")


def _ingest_local_target(contract, local_target: str, *, notify: bool = False) -> dict[str, Any]:
    if not local_target:
        return {"ok": False, "ingested": 0, "error": interface_text.text("server:errors.xunlei.missingMapping")}
    files = _collect_video_paths(local_target)
    if len(files) > 1:
        with contract.read_connection() as connection:
            known = {str(PureWindowsPath(row[0])).casefold() for row in connection.execute(
                "SELECT path FROM asset WHERE disposal IS NULL AND medium='video' AND location='local'")}
        files = [name for name in files if str(PureWindowsPath(name)).casefold() not in known]
        if not files:
            return {"ok": True, "ingested": 0, "checked": 0, "error": ""}
    if not files:
        return {"ok": False, "ingested": 0, "error": interface_text.text("server:errors.xunlei.noVideos", {"path": local_target})}
    ingested = 0
    errors: list[str] = []
    for fpath in files:
        try:
            # 与云下载共用来源目录校验、文件登记、媒体探测与缓存失效。
            if contract.downloads.landing.push_discovery.ingest_now("local", fpath):
                ingested += 1
        except Exception as exc:
            errors.append(str(exc))
    asset_id = 0
    if ingested > 0:
        if hasattr(contract, "bump_foreground"):
            contract.bump_foreground()
        if notify:
            asset_id, label = _lookup_ingested_asset(contract, files)
            if asset_id > 0:
                NOTICES.add("download", asset_id, label or Path(local_target).name)
                feed = getattr(contract, "release_feed", None)
                if feed and len(files) == 1:
                    feed.ingested(_extract_code(PureWindowsPath(files[0]).name), asset_id)
    return {
        "ok": ingested > 0 or not errors,
        "ingested": ingested,
        "asset_id": asset_id,
        "checked": len(files),
        "error": errors[0] if errors else "",
    }


def _clear_ingested(contract, cfg, client):
    tasks = client.list_tasks(limit=300, mappings=cfg.path_mappings)
    annotate_tasks_with_library(contract, tasks)
    ingested_ids = [t["id"] for t in tasks if t["status"] == "completed" and t["peach_status"] == "ingested" and t.get("id")]
    if ingested_ids:
        client.delete_tasks(ingested_ids, delete_files=False)
    return {"ok": True, "action": "clear_ingested", "affected": len(ingested_ids), "errors": []}


def w_xunlei_batch(contract, body) -> dict[str, Any]:
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    action = str(body.get("action") or "").strip().lower()
    if action not in {"pause", "resume", "delete", "ingest", "clear_ingested"}:
        raise UserValueError("api.xunlei.invalidAction")

    cfg, client = _build_client(contract)

    if action == "clear_ingested":
        return _clear_ingested(contract, cfg, client)

    raw_ids = body.get("task_ids")
    task_ids = [
        str(x).strip()
        for x in (raw_ids if isinstance(raw_ids, Sequence) and not isinstance(raw_ids, (str, bytes)) else [])
        if str(x).strip()
    ]
    if not task_ids:
        raise UserValueError("api.xunlei.emptyTaskIds")

    if action == "delete":
        delete_files = bool(body.get("delete_files", False))
        client.delete_tasks(task_ids, delete_files=delete_files)
        return {"ok": True, "action": action, "affected": len(task_ids), "errors": []}

    tasks_by_id = {t["id"]: t for t in client.list_tasks(limit=300, mappings=cfg.path_mappings)}

    if action in {"pause", "resume"}:
        phase = "PHASE_TYPE_PAUSED" if action == "pause" else "PHASE_TYPE_RUNNING"
        affected = 0
        errors: list[dict[str, str]] = []
        for tid in task_ids:
            task = tasks_by_id.get(tid) or {}
            try:
                client.set_task_phase(tid, phase, task_type=str(task.get("task_type") or "user#download-url"))
                affected += 1
            except (DownloadError, UserFacingError) as exc:
                errors.append({"id": tid, "error": str(getattr(exc, "detail", "") or exc)})
        return {"ok": True, "action": action, "affected": affected, "errors": errors}

    total_ingested = 0
    errors = []
    for tid in task_ids:
        task = tasks_by_id.get(tid)
        if not task:
            errors.append({"id": tid, "error": interface_text.text("server:errors.xunlei.taskMissing")})
            continue
        if task.get("status") != "completed":
            errors.append({"id": tid, "error": interface_text.text("server:errors.xunlei.incomplete")})
            continue
        local_path = task.get("local_path") or map_nas_path_to_local(task.get("nas_path", ""), cfg.path_mappings)
        res = _ingest_local_target(contract, local_path, notify=True)
        total_ingested += int(res.get("ingested") or 0)
        if res.get("error"):
            errors.append({"id": tid, "error": str(res["error"])})
    return {"ok": True, "action": "ingest", "affected": total_ingested, "errors": errors}


def _within_mapped_prefixes(local_path: str, cfg: XunleiConfig) -> bool:
    raw = str(local_path or "").strip()
    if not raw or ".." in PureWindowsPath(raw).parts:
        return False
    norm = str(PureWindowsPath(raw)).rstrip("\\").casefold()
    for item in cfg.path_mappings:
        prefix = str(PureWindowsPath(item.local_prefix)).rstrip("\\").casefold()
        if prefix and (norm == prefix or norm.startswith(prefix + "\\")):
            return True
    return False


def reveal_xunlei_local_path(contract, body: Mapping[str, Any]) -> dict[str, Any]:
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    cfg = load_xunlei_config(_state_root(contract))
    local_path = str(body.get("local_path") or "").strip()
    if not local_path and body.get("nas_path"):
        local_path = map_nas_path_to_local(str(body.get("nas_path") or ""), cfg.path_mappings)
    if not local_path or not _within_mapped_prefixes(local_path, cfg):
        raise UserValueError("errors.xunlei.revealOutsideMapping")
    target = Path(local_path)
    if not target.exists():
        raise UserValueError("errors.xunlei.revealMissing")
    if not reveal_path(target):
        raise UserValueError("errors.xunlei.revealFailed")
    return {"ok": True, "path": str(target)}


def search_peach_library(contract, query: str, *, limit: int = 20) -> list[dict[str, Any]]:
    """供 MCP 工具检索 Peach 本地馆藏（按番号、标题、艺人、厂牌或路径模糊匹配）。"""
    q = str(query or "").strip()
    cap = max(1, min(int(limit or 20), 100))
    like = f"%{q}%"
    with contract.read_connection() as connection:
        if q:
            rows = connection.execute(
                "SELECT id, code, COALESCE(catalog_title, original_title, name, '') AS title, "
                "creator, studio, path, width, height, vcodec, play_count, rating, mtime "
                "FROM asset WHERE disposal IS NULL AND ("
                "code LIKE ? OR catalog_title LIKE ? OR original_title LIKE ? OR "
                "name LIKE ? OR creator LIKE ? OR studio LIKE ? OR path LIKE ?"
                ") ORDER BY id DESC LIMIT ?",
                (like, like, like, like, like, like, like, cap),
            ).fetchall()
        else:
            rows = connection.execute(
                "SELECT id, code, COALESCE(catalog_title, original_title, name, '') AS title, "
                "creator, studio, path, width, height, vcodec, play_count, rating, mtime "
                "FROM asset WHERE disposal IS NULL ORDER BY id DESC LIMIT ?",
                (cap,),
            ).fetchall()
    return [
        {
            "id": int(r["id"]),
            "code": str(r["code"] or ""),
            "title": str(r["title"] or ""),
            "creator": str(r["creator"] or ""),
            "studio": str(r["studio"] or ""),
            "resolution": _resolution_label(r["width"], r["height"], r["vcodec"]),
            "path": str(r["path"] or ""),
            "play_count": int(r["play_count"] or 0),
            "rating": r["rating"],
            "mtime": str(r["mtime"] or ""),
        }
        for r in rows
    ]


class XunleiAutoIngestWatcher:
    """后台轻量轮询 NAS 迅雷，感知新完成任务后自动登记入库并发送站内通知。"""

    def __init__(self, contract, *, available: bool = True, interval: float = 30.0) -> None:
        self.contract = contract
        self.available = available
        self.interval = max(5.0, float(interval))
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if not self.available or self._thread is not None:
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="peach-xunlei-ingest", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        thread = self._thread
        self._thread = None
        if thread is not None and thread.is_alive():
            thread.join(timeout=3.0)

    def poll_once(self) -> int:
        if not self.available:
            return 0
        cfg = load_xunlei_config(_state_root(self.contract))
        feed = getattr(self.contract, "release_feed", None)
        if not cfg.address or not cfg.path_mappings:
            return 0
        if not cfg.auto_ingest:
            if not feed or not isinstance(getattr(feed, "path", None), Path) or not feed.path.is_file():
                return 0
            with feed.connect() as db:
                if not db.execute("""SELECT 1 FROM replacements WHERE state IN
                        ('submitting','downloading','checking','paused','uncertain','importing') LIMIT 1""").fetchone():
                    return 0
        try:
            _, client = _build_client(self.contract, cfg)
            tasks = client.list_tasks(limit=200, mappings=cfg.path_mappings)
        except Exception:
            return 0
        log = CompletionLog(_state_root(self.contract), cfg)
        from .replacement_landing import poll
        excluded = poll(feed, cfg, log, tasks)
        pending = log.pending([t for t in tasks if t["id"] not in excluded]) if cfg.auto_ingest else []
        total = self._register_completed(log, pending, cfg)
        log.save()
        if cfg.auto_ingest:
            self._collect_pending(log)
        return total

    def _register_completed(self, log, pending, cfg):
        if not pending:
            return 0
        annotate_tasks_with_library(self.contract, pending)
        total, imported = 0, set()
        for task in pending:
            if self._stop.is_set():
                break
            if task.get("peach_status") == "ingested":
                log.mark(task, "done")
                continue
            path = task.get("local_path") or ""
            key = release_identity(task.get("code") or "")
            if task.get("peach_asset") or key in imported:
                log.mark(task, "duplicate")
            elif not path or not _within_mapped_prefixes(path, cfg) or any(
                    PureWindowsPath(path) == PureWindowsPath(m.local_prefix) for m in cfg.path_mappings):
                log.mark(task, "outside")
            elif not _local_path_exists(path):
                log.mark(task, "missing")
            else:
                target = log.ready(task, path, cfg, _collect_video_paths(path), _extract_code)
                if not target:
                    continue
                result = _ingest_local_target(self.contract, target, notify=True)
                if result["ingested"]:
                    total += result["ingested"]
                    imported.add(key)
                    log.mark(task, "done")
                    if result.get("asset_id"):
                        log.rows[log.key(task)]["collect"] = result["asset_id"]
                else:
                    log.mark(task, "failed")
        return total

    def _collect_pending(self, log):
        """只补全本次迅雷登记的视频。手动任务运行或暂停时保留待办，下轮继续。"""
        from . import library_new_assets, web_library_processing as processing

        rows = [row for row in log.rows.values() if row.get("collect")]
        if not rows or self._stop.is_set():
            return
        pending = set(library_new_assets.pending(self.contract.db_path))
        ids = sorted({row["collect"] for row in rows} & pending)
        if ids:
            if processing._current(self.contract).get("status") in processing.ACTIVE:
                return
            started = processing.w_library_processing(self.contract, {"stage": "collect", "asset_ids": ids}, automatic=True)
            if started is None:  # 手动任务抢先启动，不能把它的回执当成本次补全。
                return
        for row in rows:
            del row["collect"]
        log.save()

    def _run(self) -> None:
        while not self._stop.wait(self.interval):
            try:
                self.poll_once()
            except Exception:
                LOGGER.debug("xunlei auto-ingest poll failed", exc_info=True)


def _asset_cover_url(contract, asset_id: int, code: str) -> str:
    from .web_catalog import artwork_key
    key = artwork_key(asset_id, code or None)
    if key and hasattr(contract, "has_cover") and contract.has_cover(key):
        return f"/cover?code={quote(key)}&thumb=2"
    return f"/poster?id={asset_id}"


def _load_actress_owned_assets(contract, performer_name: str) -> list[dict[str, Any]]:
    from . import entities
    norm = entities.normalize_entity_name(performer_name)
    with contract.read_connection() as conn:
        rows = conn.execute(
            "SELECT DISTINCT a.id, a.code, a.name, a.path, "
            "COALESCE(NULLIF(a.catalog_title, ''), NULLIF(a.original_title, ''), a.name) AS title, "
            "a.release_date, a.first_seen, a.duration, a.size, a.width, a.height, a.vcodec, a.play_count "
            "FROM asset a "
            "JOIN asset_entity ae ON ae.asset_id = a.id "
            "JOIN entity e ON e.id = ae.entity_id "
            "WHERE a.disposal IS NULL AND a.medium = 'video' "
            "AND e.kind = 'performer' AND (e.canonical_name = ? OR e.normalized_name = ?) "
            "ORDER BY COALESCE(a.first_seen, '') DESC, a.id DESC",
            (performer_name, norm),
        ).fetchall()
    result: list[dict[str, Any]] = []
    for r in rows:
        code = str(r["code"] or "").strip().upper()
        editions = classify_video_editions(r["name"], r["path"], r["width"], r["height"], code)
        result.append({
            "key": release_identity(code) if code else f"asset:{r['id']}",
            "asset_id": int(r["id"]),
            "code": code,
            "title": str(r["title"] or r["name"] or ""),
            "name": str(r["name"] or ""),
            "release_date": str(r["release_date"] or "")[:10],
            "first_seen": _format_first_seen_date(r["first_seen"]),
            "first_seen_raw": str(r["first_seen"] or ""),
            "duration": int(r["duration"] or 0),
            "size": int(r["size"] or 0),
            "resolution": _resolution_label(r["width"], r["height"], r["vcodec"]),
            "editions": editions,
            "status": "owned",
            "cover_url": _asset_cover_url(contract, int(r["id"]), code),
            "javdb_url": f"https://javdb.com/search?q={quote(code)}&f=all" if code else "",
            "dmm_url": "",
            "pre_order": False,
            "xunlei": None,
        })
    return result


def _load_actress_xunlei_map(contract) -> dict[str, dict[str, Any]]:
    cfg = load_xunlei_config(_state_root(contract))
    if not cfg.address:
        return {}
    try:
        _, client = _build_client(contract, cfg)
        tasks = client.list_tasks(limit=200, mappings=cfg.path_mappings)
    except Exception:
        return {}
    by_ident: dict[str, dict[str, Any]] = {}
    for t in tasks:
        if t.get("status") not in ("running", "pending", "paused"):
            continue
        code = _extract_code(str(t.get("name") or ""), str(t.get("url") or ""))
        ident = release_identity(code) if code else ""
        if ident and ident not in by_ident:
            by_ident[ident] = {
                "task_id": str(t.get("id") or ""),
                "progress": int(t.get("progress") or 0),
                "speed": int(t.get("speed") or 0),
                "status": str(t.get("status") or ""),
                "name": str(t.get("name") or ""),
            }
    return by_ident


def _merge_edition_tags(existing: list[str], extra: list[str]) -> list[str]:
    merged = [tag for tag in dict.fromkeys([*existing, *extra]) if tag != "ordinary"]
    return merged or ["ordinary"]


def _count_actress_catalog(items: Sequence[Mapping[str, Any]]) -> dict[str, int]:
    counts = {
        "owned": 0, "downloading": 0, "unowned": 0, "all": len(items),
        "ltx": 0, "k4": 0, "uc_cracked": 0, "ordinary": 0,
    }
    for it in items:
        st = it["status"]
        if st in counts:
            counts[st] += 1
        if st == "owned":
            eds = set(it.get("editions") or ())
            if "ltx" in eds:
                counts["ltx"] += 1
            if "4k" in eds:
                counts["k4"] += 1
            if "uc" in eds or "cracked" in eds:
                counts["uc_cracked"] += 1
            if "ordinary" in eds:
                counts["ordinary"] += 1
    return counts


def _merge_online_works(merged, online_rows, xunlei_map):
    for work in online_rows:
        code = str(work.get("code") or "").strip().upper()
        ident = release_identity(code) if code else ""
        if not ident:
            continue
        if ident in merged:
            if work.get("javdb_url"):
                merged[ident]["javdb_url"] = work["javdb_url"]
                merged[ident]["has_magnet"] = work["has_magnet"]
            if not merged[ident]["dmm_url"] and work.get("url"):
                merged[ident]["dmm_url"] = str(work["url"])
            if not merged[ident]["release_date"] and work.get("date"):
                merged[ident]["release_date"] = str(work["date"])[:10]
            continue
        xl = xunlei_map.get(ident)
        merged[ident] = {
            "key": ident,
            "asset_id": None,
            "code": code,
            "title": str(work.get("title") or code),
            "name": code,
            "release_date": str(work.get("date") or "")[:10],
            "first_seen": "",
            "first_seen_raw": "",
            "duration": int(work.get("duration") or 0),
            "size": 0,
            "resolution": "",
            "editions": [],
            "status": "downloading" if xl else "unowned",
            "cover_url": str(work.get("cover_url") or ""),
            "has_magnet": work.get("has_magnet"),
            "javdb_url": work.get("javdb_url") or f"https://javdb.com/search?q={quote(code)}&f=all",
            "dmm_url": str(work.get("url") or ""),
            "pre_order": bool(work.get("pre_order")),
            "xunlei": xl,
        }


def q_xunlei_actress_catalog(contract, args: Mapping[str, Any]) -> dict[str, Any]:
    """女优资料页全集视图：融合本地已有（含入库时间与规格标签）、迅雷下载中与在线目录。"""
    name = str(args.get("name") or "").strip()
    if not name:
        raise UserValueError("api.xunlei.invalidBody")
    include_online = str(args.get("include_online") or "").strip().lower() in ("1", "true", "yes")
    owned_rows = _load_actress_owned_assets(contract, name)
    # 分页视图单独订阅迅雷任务，翻页无需重复访问 NAS。
    xunlei_map = {} if "page" in args else _load_actress_xunlei_map(contract)

    merged: dict[str, dict[str, Any]] = {}
    for row in owned_rows:
        key = row["key"]
        if key in merged:
            merged[key]["editions"] = _merge_edition_tags(merged[key]["editions"], row["editions"])
            if row["first_seen"] > merged[key]["first_seen"]:
                merged[key]["first_seen"] = row["first_seen"]
            continue
        if key in xunlei_map:
            row["xunlei"] = xunlei_map[key]
        merged[key] = row

    online_total = 0
    page = pages = 1
    if include_online:
        from .web_jav_catalog import javdb_actor_catalog, q_jav_catalog
        if args.get("source") == "javdb":
            try:
                requested = int(args.get("page", 1))
            except (TypeError, ValueError):
                raise UserValueError("api.xunlei.invalidBody") from None
            if requested < 1:
                raise UserValueError("api.xunlei.invalidBody")
            result = javdb_actor_catalog(contract, name, requested, str(args.get("filters") or ""))
        else:
            result = q_jav_catalog(contract, {"performer": name, "page": args.get("page", "1")})
        page, pages, online_total = result["page"], result["pages"], result["total"]
        online_rows = list(result["items"])
        if "page" not in args and args.get("source") != "javdb":
            for number in range(2, pages + 1):
                online_rows.extend(q_jav_catalog(contract, {"performer": name, "page": str(number)})["items"])
        _merge_online_works(merged, online_rows, xunlei_map)

    items = list(merged.values())
    if include_online and args.get("source") == "javdb" and args.get("filters"):
        # 本地已入库但未命中当前筛选页的作品，不能混进筛选结果。
        items = [item for item in items if item.get("has_magnet") is not None]
    today = datetime.now(JST).date().isoformat()
    for item in items:
        date = item["release_date"]
        item["release_state"] = ("upcoming" if item["pre_order"] or date > today
                                 else "released" if date else "unknown")
    counts = _count_actress_catalog(items)
    return {
        "ok": True,
        "performer": name,
        "online_loaded": include_online,
        "page": page, "pages": pages,
        "online_total": online_total,
        "online_error": "",
        "counts": counts,
        "items": items,
    }


def lookup_code_editions(contract, code: str) -> dict[str, Any]:
    """供油猴脚本查询某番号在 Peach 馆藏里的规格标签与入库日期。"""
    ident = release_identity(str(code or "").strip())
    if not ident:
        return {}
    by_code, _, _ = _load_library_index(contract)
    asset = _matching_version(by_code.get(ident), "")
    if not asset:
        return {}
    with contract.read_connection() as conn:
        row = conn.execute(
            "SELECT first_seen, name, path, width, height FROM asset WHERE id = ? AND disposal IS NULL",
            (asset["id"],),
        ).fetchone()
    if row is None:
        return {}
    editions = classify_video_editions(row["name"], row["path"], row["width"], row["height"], code)
    return {
        "library_editions": editions,
        "first_seen": _format_first_seen_date(row["first_seen"]),
    }


def w_jav_browser_xunlei(contract, body: Mapping[str, Any]) -> dict[str, Any]:
    """油猴脚本一键直发磁力或 JavDB 评论区 ED2K 链接到威联通 NAS 迅雷（自动过滤 <500MB 小文件）。"""
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    url = str(body.get("url") or "").strip()
    if not url:
        raise UserValueError("api.xunlei.emptyUrls")
    resolved = w_xunlei_resolve(contract, {"urls": [url]})
    item = resolved["items"][0] if resolved.get("items") else None
    if not item or not item.get("ok"):
        err = (item or {}).get("error") or interface_text.text("server:errors.xunlei.parseLink")
        return {"ok": False, "submitted": 0, "error": str(err)}
    created = w_xunlei_create(
        contract,
        {
            "items": [{
                "url": item["url"],
                "name": item["name"],
                "file_name": item["file_name"],
                "file_size": item.get("effective_size", item.get("file_size", 0)),
                "file_count": item.get("kept_file_count", item.get("file_count", 1)),
                "sub_file_index": item.get("sub_file_index", ""),
            }],
            "target_dir": str(body.get("target_dir") or "").strip(),
        },
    )
    return {
        "ok": created["submitted"] > 0,
        "submitted": created["submitted"],
        "name": item.get("name", ""),
        "code": item.get("code", ""),
        "filtered_file_count": int(item.get("filtered_file_count") or 0),
        "error": created["errors"][0]["error"] if created.get("errors") else "",
    }
