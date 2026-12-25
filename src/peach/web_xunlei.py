"""迅雷 NAS 下载管理的 Web 端点：配置读写、连通性检查、任务聚合、Peach 查重与一键入库。"""
from __future__ import annotations

import logging
import os
import re
from pathlib import Path, PureWindowsPath
from typing import Any, Mapping, Sequence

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
from .follow_secrets import CredentialStore
from .scan import ingest_path, medium_of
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


def _declared_roots(contract) -> dict[str, tuple[str, ...]]:
    db = getattr(contract, "database", None)
    roots = getattr(db, "media_roots", None)
    if isinstance(roots, Mapping):
        return {str(k): tuple(v) for k, v in roots.items()}
    return {}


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


def _load_library_index(contract) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    """一次查询构建 Peach 馆藏索引：按规范番号键与规范化路径索引未删除资产。"""
    by_code: dict[str, dict[str, Any]] = {}
    by_path: dict[str, dict[str, Any]] = {}
    with contract.read_connection() as connection:
        rows = connection.execute(
            "SELECT id, code, COALESCE(catalog_title, original_title, name, '') AS title, "
            "path, width, height, vcodec "
            "FROM asset WHERE disposal IS NULL"
        ).fetchall()
    for row in rows:
        asset = {
            "id": int(row["id"]),
            "code": str(row["code"] or ""),
            "title": str(row["title"] or ""),
            "path": str(row["path"] or ""),
            "resolution": _resolution_label(row["width"], row["height"], row["vcodec"]),
        }
        path_key = asset["path"].replace("/", "\\").rstrip("\\").casefold()
        if path_key:
            by_path[path_key] = asset
        ident = release_identity(asset["code"]) if asset["code"] else ""
        if ident and ident not in by_code:
            by_code[ident] = asset
    return by_code, by_path


def _local_path_exists(local_path: str) -> bool:
    if not local_path:
        return False
    try:
        return Path(local_path).exists()
    except OSError:
        return False


def _match_path_in_library(local_path: str, by_path: Mapping[str, dict[str, Any]]) -> dict[str, Any] | None:
    if not local_path:
        return None
    norm = local_path.replace("/", "\\").rstrip("\\").casefold()
    direct = by_path.get(norm)
    if direct is not None:
        return direct
    prefix = norm + "\\"
    for path_key, asset in by_path.items():
        if path_key.startswith(prefix):
            return asset
    return None


def annotate_tasks_with_library(
    contract,
    tasks: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    by_code, by_path = _load_library_index(contract)
    for task in tasks:
        code = _extract_code(task.get("name", "") or task.get("file_name", ""), task.get("url", ""))
        task["code"] = code
        ident = release_identity(code) if code else ""
        local_path = str(task.get("local_path") or "")
        matched_path = _match_path_in_library(local_path, by_path)
        matched_code = by_code.get(ident) if ident else None
        asset = matched_path or matched_code
        status = task.get("status")

        if status == "error":
            peach_status = "error"
        elif matched_path is not None:
            peach_status = "ingested"
        elif status == "completed":
            if matched_code is not None:
                peach_status = "ingested"
            elif local_path and _local_path_exists(local_path):
                peach_status = "ready_to_ingest"
            else:
                peach_status = "ready_to_ingest" if local_path else "untracked"
        elif matched_code is not None:
            peach_status = "duplicate"
        else:
            peach_status = "untracked"

        task["peach_status"] = peach_status
        task["peach_asset"] = asset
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
        return {"ok": False, "connected": False, "error": "尚未配置迅雷 NAS 代理地址"}
    try:
        client = XunleiClient(address, token, device_space=device_space)
        summary = client.device_summary()
        return {"ok": True, **summary.payload(), "error": ""}
    except (DownloadError, UserFacingError) as exc:
        return {"ok": False, "connected": False, "error": str(getattr(exc, "detail", "") or exc)}


def q_xunlei_tasks(contract, args) -> dict[str, Any]:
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
            "summary": {
                "total": 0,
                "running": 0,
                "completed": 0,
                "paused": 0,
                "error": 0,
                "ready_to_ingest": 0,
                "total_speed": 0,
                "disk_used": 0,
                "disk_total": 0,
                "quota_used": 0,
                "quota_total": 0,
                "device_name": "",
                "device_space": "",
                "download_paths": [],
                "mount_label": cfg.path_mappings[0].local_prefix if cfg.path_mappings else "",
            },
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
            "summary": {
                "total": 0,
                "running": 0,
                "completed": 0,
                "paused": 0,
                "error": 0,
                "ready_to_ingest": 0,
                "total_speed": 0,
                "disk_used": 0,
                "disk_total": 0,
                "quota_used": 0,
                "quota_total": 0,
                "device_name": "",
                "device_space": cfg.device_space,
                "download_paths": [cfg.download_dir] if cfg.download_dir else [],
                "mount_label": cfg.path_mappings[0].local_prefix if cfg.path_mappings else "",
            },
            "tasks": [],
        }

    running = sum(1 for t in tasks if t["status"] in ("running", "pending"))
    completed = sum(1 for t in tasks if t["status"] == "completed")
    paused = sum(1 for t in tasks if t["status"] == "paused")
    errored = sum(1 for t in tasks if t["status"] == "error")
    ready_to_ingest = sum(1 for t in tasks if t["peach_status"] == "ready_to_ingest")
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

    by_code, _ = _load_library_index(contract)
    existing_tasks = client.list_tasks(limit=200, mappings=cfg.path_mappings)
    existing_hashes = {t["info_hash"] for t in existing_tasks if t.get("info_hash")}
    existing_urls = {t["url"] for t in existing_tasks if t.get("url")}

    items: list[dict[str, Any]] = []
    counts = {"ready": 0, "filtered": 0, "duplicate": 0, "failed": 0}

    for url in urls:
        resolved = client.resolve_url(url)
        name = resolved.get("name") or ""
        code = _extract_code(name, url)
        ident = release_identity(code) if code else ""
        matched_asset = by_code.get(ident) if ident else None
        in_xunlei = (resolved.get("info_hash") and resolved["info_hash"] in existing_hashes) or (url in existing_urls)
        sf_eval = _evaluate_size_filter(resolved, min_bytes)

        if not resolved.get("ok"):
            dedup_status, selected = "error", False
            counts["failed"] += 1
        elif sf_eval["too_small"]:
            dedup_status, selected = "too_small", False
            counts["filtered"] += 1
        elif matched_asset is not None:
            dedup_status, selected = "in_peach", False
            counts["duplicate"] += 1
        elif in_xunlei:
            dedup_status, selected = "in_xunlei", False
            counts["duplicate"] += 1
        else:
            dedup_status, selected = "ready", True
            counts["ready"] += 1

        items.append({
            **resolved,
            "code": code,
            "dedup_status": dedup_status,
            "selected": selected,
            "peach_asset": matched_asset,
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
                    failed.append({"url": url, "error": resolved.get("error") or "解析失败"})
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


def _collect_video_paths(local_target: str) -> list[str]:
    path = Path(local_target)
    if not path.exists():
        return []
    if path.is_file():
        return [str(PureWindowsPath(str(path)))]
    found: list[str] = []
    for root, _dirs, files in os.walk(path):
        for fname in files:
            if medium_of(fname) == "video":
                found.append(str(PureWindowsPath(str(Path(root) / fname))))
    return found


def _ingest_local_target(contract, local_target: str) -> dict[str, Any]:
    roots = _declared_roots(contract)
    if not local_target:
        return {"ok": False, "ingested": 0, "error": "未配置对应的本地挂载路径映射"}
    files = _collect_video_paths(local_target)
    if not files:
        return {"ok": False, "ingested": 0, "error": f"本地路径未找到视频文件：{local_target}"}
    ingested = 0
    errors: list[str] = []
    for fpath in files:
        try:
            res = ingest_path(contract.db_path, "local", fpath, declared_roots=roots)
            if res.recorded:
                ingested += 1
        except Exception as exc:
            errors.append(str(exc))
    if ingested > 0 and hasattr(contract, "bump_foreground"):
        contract.bump_foreground()
    return {
        "ok": ingested > 0 or not errors,
        "ingested": ingested,
        "checked": len(files),
        "error": errors[0] if errors else "",
    }


def w_xunlei_batch(contract, body) -> dict[str, Any]:
    if not isinstance(body, Mapping):
        raise UserValueError("api.xunlei.invalidBody")
    action = str(body.get("action") or "").strip().lower()
    raw_ids = body.get("task_ids")
    task_ids = [str(x).strip() for x in (raw_ids if isinstance(raw_ids, Sequence) and not isinstance(raw_ids, (str, bytes)) else []) if str(x).strip()]
    if action not in {"pause", "resume", "delete", "ingest"}:
        raise UserValueError("api.xunlei.invalidAction")
    if not task_ids:
        raise UserValueError("api.xunlei.emptyTaskIds")

    cfg, client = _build_client(contract)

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

    # action == "ingest"
    total_ingested = 0
    errors = []
    for tid in task_ids:
        task = tasks_by_id.get(tid)
        if not task:
            errors.append({"id": tid, "error": "任务不存在"})
            continue
        local_path = task.get("local_path") or map_nas_path_to_local(task.get("nas_path", ""), cfg.path_mappings)
        res = _ingest_local_target(contract, local_path)
        total_ingested += int(res.get("ingested") or 0)
        if res.get("error"):
            errors.append({"id": tid, "error": str(res["error"])})
    return {
        "ok": True,
        "action": "ingest",
        "affected": total_ingested,
        "errors": errors,
    }
