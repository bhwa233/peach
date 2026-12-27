"""Explicit user-approved NAS tasks. The alert index stores fingerprints, never download URLs."""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
from pathlib import Path

from . import release_alerts as alerts, release_policy, version_policy as vp, web_xunlei as nas
from .catalog_rules import release_identity
from .downloads_xunlei import map_nas_path_to_local
from .content_words import TRAILER_NAME
from .resource_search import matches_resource_code
from .user_messages import UserValueError
from .wants_magnets import search_for
from .xunlei_landing import CompletionLog

_lock = threading.RLock()


def invalid():
    raise UserValueError("api.follow.invalidReleaseAction")


def result(outcome, **extra):
    return dict(ok=outcome in ("updated", "submitted", "done"), outcome=outcome, **extra)


def refresh(feed, code):
    from .javdb_public import public_cache_scope
    root = feed.contract.follow_secrets_root
    with feed.lock, feed.connect() as db:
        if release_policy.charge(db, root):
            return result("deferred")
    with public_cache_scope(feed.contract.cover_root.parent / "jav-public"):
        response = search_for(root).query(code, refresh=True, quick=True)
    if response.get("state") != "ready" or not search_for(root).known_resources(code)[1]:
        return result("unavailable")
    return result("review")


def choice(feed, db, body, today):
    watches, upgrades = alerts.observe(feed, db, today)
    code = body.get("code")
    if not isinstance(code, str):
        invalid()
    if body.get("subscription"):
        item = next((r for r in watches if r["code"] == code and r["state"] == "matched"), None)
        if not item or not item["evidence"]:
            return None
        return dict(candidate=item["evidence"], risks=[], local=None, key=item["key"], code=code)
    item = next((r for r in upgrades if r["code"] == code), None)
    if not item:
        return None
    for opt in [item, *item["alternatives"]]:
        if opt["candidate"].get("token") == body.get("token"):
            return {**item, **opt}
    return None


def ignore(db, body, item):
    rule = body.get("rule")
    if rule not in ("all", "resource", "version", "quality", "ltx"):
        invalid()
    candidate = item["candidate"]
    value = candidate.get("token", "") if rule == "resource" else vp.signature(candidate) if rule == "version" else ""
    db.execute("INSERT OR IGNORE INTO version_ignore VALUES(?,?,?)", (item["key"], rule, value))
    return result("updated")


def command(feed, body, today):
    action = body["action"]
    with _lock:
        if action == "version_job":
            return control_job(feed, body)
        with feed.lock, feed.connect() as db:
            if action == "version_options":
                vp.configure(db, body)
                feed.contract.cache_bust()
                return result("updated")
            if action == "version_reset":
                db.execute("DELETE FROM version_ignore WHERE key=?", (body.get("key"),))
                return result("updated")
            item = choice(feed, db, body, today)
            if not item:
                return result("review")
            if action == "version_ignore":
                return ignore(db, body, item)
            if action not in ("version_start", "version_find"):
                invalid()
            prefs = vp.options(db)
        if action == "version_find":
            return refresh(feed, item["code"])
        data = item["candidate"]
        if not data.get("token") or data.get("token") != body.get("token") or item["local"] != body.get("local"):
            return result("review")
        if body.get("candidate") != data or (item["risks"] and body.get("risks") != item["risks"]):
            return result("review")
        policy = prefs["policy"] if item["local"] else "keep"
        if "keep" in item["risks"] and policy == "trash":
            policy = "keep"
        if body.get("policy") != policy:
            return result("review")
        return submit(feed, item, policy)


def submit(feed, item, policy):
    code, candidate = item["code"], item["candidate"]
    _, rows = search_for(feed.contract.follow_secrets_root).known_resources(code)
    row = next((r for r in rows if vp.fingerprint(r) == candidate["token"]), None)
    if not row or not str(row.get("uri", "")).lower().startswith("magnet:?"):
        return refresh(feed, code)
    cfg, client = nas._build_client(feed.contract)
    dest = map_nas_path_to_local(cfg.download_dir, cfg.path_mappings)
    if (not dest or not Path(dest).is_dir() or not nas._within_mapped_prefixes(dest, cfg)
            or not any(Path(dest).resolve().is_relative_to(Path(m.local_prefix).resolve()) for m in cfg.path_mappings)):
        return result("mapping")
    existing = client.list_tasks(limit=300, mappings=cfg.path_mappings)
    for task in existing:
        if same_resource(task, candidate["token"]) or (task.get("status") in ("pending", "running", "paused")
                and release_identity(nas._extract_code(task.get("name", ""), task.get("url", ""))) == item["key"]):
            return result("duplicate")
    info = client.resolve_url(row["uri"])
    if not info.get("ok"):
        return refresh(feed, code)
    rejected = check_resolution(code, candidate, dest, info)
    if rejected:
        return rejected
    name, size = info["name"], int(info["file_size"])
    receipt = reserve_task(feed, cfg, dest, item, policy, size)
    if isinstance(receipt, dict):
        return receipt
    job, data = receipt
    # 如果提交后连接中断，只按资源指纹认领，绝不重新发起下载。
    try:
        task = client.create_task(url=row["uri"], name=name, file_name=info.get("file_name") or name,
                                  file_size=size, total_file_count=info["file_count"], target_dir=cfg.download_dir)
    except Exception:
        task = {}
    with feed.connect() as db:
        if not task.get("id"):
            vp.update(db, job, "uncertain", data)
            return result("uncertain")
        db.execute("UPDATE replacements SET task=? WHERE id=?", (task["id"], job))
        vp.update(db, job, "downloading", data)
    return result("submitted", job=job)


def check_resolution(code, candidate, dest, info):
    name, size = info["name"], int(info.get("file_size") or 0)
    if (not matches_resource_code(name, code) or re.search(TRAILER_NAME, name)
            or (info.get("info_hash") and vp.fingerprint(info) != candidate["token"])
            or not size or (candidate["size"] and abs(candidate["size"] - size) > size * .05)):
        return result("mismatch")
    actual = alerts.resource(dict(name=name), code)
    if (any(actual[k] != candidate[k] for k in ("ltx", "uc"))
            or (candidate["cn"] and not actual["cn"])
            or (candidate.get("fps") and actual.get("fps") != candidate["fps"])) or (
            candidate["height"] and actual["height"] and candidate["height"] != actual["height"]):
        return result("mismatch")
    if (Path(dest, name).exists() or "/" in name or "\\" in name or ":" in name
            or info.get("file_name") not in (None, "", name)):
        return result("duplicate")
    return None


def reserve_task(feed, cfg, dest, item, policy, size):
    code, candidate = item["code"], item["candidate"]
    with feed.connect() as db:
        active = db.execute("SELECT key,state,data FROM replacements").fetchall()
        pending = [r for r in active if r["state"] in vp.ACTIVE]
        if any(r["key"] == item["key"] for r in pending):
            return result("duplicate")
        reserved = sum(json.loads(r["data"]).get("bytes", 0) for r in pending)
        if shutil.disk_usage(dest).free < size + reserved:
            return result("space")
        data = dict(candidate=candidate, local=item["local"], policy=policy, bytes=size,
                    instance=CompletionLog(nas._state_root(feed.contract), cfg).instance)
        with feed.contract.read_connection() as conn:
            data["asset_limit"] = conn.execute("SELECT COALESCE(MAX(id),0) FROM asset").fetchone()[0]
            if item["local"]:
                old = conn.execute("SELECT * FROM asset WHERE id=? AND disposal IS NULL", (item["local"]["id"],)).fetchone()
                if not old or alerts.local_version(old) != item["local"]:
                    return result("review")
                data["original"] = stamp(old)
        job = db.execute("""INSERT INTO replacements(key,code,state,updated,data)
                         VALUES(?,?,'submitting',?,?)""", (item["key"], code, time.time(), json.dumps(data))).lastrowid
    return job, data


def stamp(asset):
    return vp.fingerprint(dict(name=str([asset[k] for k in ("id", "location", "path", "size", "mtime")])))


def same_resource(task, token):
    match = re.search(r"(?i)btih:([a-z0-9]+)", task.get("url") or "")
    return any(v and vp.fingerprint({"info_hash": v}) == token
               for v in (task.get("info_hash"), match and match[1]))


def control_job(feed, body):
    with feed.connect() as db:
        row = db.execute("SELECT * FROM replacements WHERE id=?", (body.get("id"),)).fetchone()
        if not row:
            invalid()
        data = json.loads(row["data"])
        op = body.get("operation")
        if op == "restore" and row["state"] == "done" and data.get("trashed"):
            from .web_batch import w_batch
            with feed.contract.read_connection() as conn:
                asset = conn.execute("SELECT * FROM asset WHERE id=?", (data["local"]["id"],)).fetchone()
                if not asset or stamp(asset) != data["original"] or asset["disposal"] != "trash":
                    return result("review")
            w_batch(feed.contract, {"ids": [asset["id"]], "operation": "restore"})
            vp.update(db, row["id"], "restored", data)
        elif op == "cancel" and row["state"] in vp.ACTIVE:
            if row["task"] and row["state"] in ("downloading", "paused"):
                cfg, client = nas._build_client(feed.contract)
                if CompletionLog(nas._state_root(feed.contract), cfg).instance != data["instance"]:
                    return result("mapping")
                tasks = client.list_tasks(limit=300, mappings=cfg.path_mappings)
                task = next((t for t in tasks if t["id"] == row["task"]), None)
                if task and task["status"] in ("running", "pending"):
                    client.set_task_phase(row["task"], "PHASE_TYPE_PAUSED")
            vp.update(db, row["id"], "cancelled", data)
        elif op == "retry" and row["state"] in ("failed", "paused", "cancelled"):
            if not row["task"]:
                return result("review")
            cfg, client = nas._build_client(feed.contract)
            if CompletionLog(nas._state_root(feed.contract), cfg).instance != data["instance"]:
                return result("mapping")
            if any(r["state"] in vp.ACTIVE for r in db.execute("SELECT state FROM replacements WHERE key=?", (row["key"],))):
                return result("duplicate")
            task = next((t for t in client.list_tasks(limit=300, mappings=cfg.path_mappings) if t["id"] == row["task"]), None)
            if not task:
                return result("review")
            if task["status"] != "completed":
                client.set_task_phase(row["task"], "PHASE_TYPE_RUNNING")
            data.pop("error", None)
            vp.update(db, row["id"], "downloading", data)
        else:
            invalid()
    return result("updated")
