"""Validate one completed file, then inherit library state and recycle only the confirmed original."""
from __future__ import annotations

import json
import logging
import os
import re
import subprocess
import time
from pathlib import Path, PureWindowsPath

from . import media_probe, release_alerts as alerts, version_policy as vp, web_xunlei as nas
from .catalog_rules import release_identity
from .content_words import TRAILER_NAME
from .replacement_jobs import _lock, same_resource, stamp
from .repository import MediaAsset


def local_path(path):
    return Path(path if os.name == "nt" else path.replace("\\", "/"))


def decodes(ffmpeg, path, duration):
    from .task_control import run
    for offset in (1, duration * .5, duration - 2):
        frame = run([str(ffmpeg), "-nostdin", "-v", "error", "-xerror", "-ss", str(offset),
                     "-i", str(path), "-map", "0:v:0", "-frames:v", "1", "-vf", "scale=16:16",
                     "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"],
                    capture_output=True, timeout=30,
                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        if frame.returncode or len(frame.stdout) != 256:
            return False
    return True


def validate(feed, row, data, raw):
    path = local_path(raw)
    name = path.name
    if (re.search(TRAILER_NAME, name) or re.search(r"(?i)(?:cd|disc|part|dvd)[ ._-]?\d+", name)
            or row["key"] != release_identity(nas._extract_code(name))):
        return "identity"
    tool = feed.contract.header_repairs.resolver.ffprobe()
    duration, width, height, _, fps, _ = media_probe.probe_file(str(tool), str(path))
    if not duration or duration < 60 or not width or not height:
        return "invalid"
    candidate = data["candidate"]
    actual = alerts.resource(dict(name=name), row["code"])
    if (any(candidate[k] and not actual[k] for k in ("ltx", "uc", "cn"))
            or (candidate.get("fps") and (fps or 0) + 2 < candidate["fps"])
            or (candidate["height"] and max(height, width * 9 / 16) < candidate["height"] * .95)):
        return "mismatch"
    with feed.contract.read_connection() as db:
        if data["local"]:
            old = db.execute("SELECT * FROM asset WHERE id=?", (data["local"]["id"],)).fetchone()
            if not old or stamp(old) != data["original"] or old["disposal"]:
                return "changed"
            if old["duration"] and abs(duration - old["duration"]) > old["duration"] * .05:
                return "duration"
            if data["policy"] == "trash":
                original = feed.filesystem.file_for(MediaAsset(old["id"], old["path"], None, old["location"]))
                if (not old["duration"] or original.samefile(path) or original.stat().st_size != old["size"]
                        or re.search(r"(?i)(cd|disc|part|dvd)[ ._-]?\d+", old["name"])):
                    return "changed"
    if not decodes(feed.contract.header_repairs.resolver.ffmpeg(), path, duration):
        return "invalid"
    data["measured"] = [duration, width, height, fps]
    return ""


def inherit(db, old, asset, trash, applied_at):
    source = old["id"]
    fields = ("rating", "feedback", "feedback_at", "last_played", "watch_ratio", "play_count",
              "leave_ratio", "o_count", "play_seconds", "seek_count", "max_reached")
    db.execute("UPDATE asset SET " + ",".join(k + "=?" for k in fields) + " WHERE id=?",
               [*[old[k] for k in fields], asset])
    for table, cols in (("asset_preference", "profile_id,liked,reason,source,updated_at"),
                        ("watch_queue", "profile_id,added_at,source"),
                        ("asset_tag", "tag,confidence,source"),
                        ("asset_tag_preference", "profile_id,normalized_tag,hidden,updated_at")):
        db.execute(f"INSERT OR IGNORE INTO {table}(asset_id,{cols}) SELECT ?,{cols} FROM {table} WHERE asset_id=?",
                   (asset, source))
    if trash:
        db.execute("UPDATE OR IGNORE playlist_item SET asset_id=? WHERE asset_id=?", (asset, source))
        db.execute("UPDATE activity_event SET asset_id=? WHERE asset_id=?", (asset, source))
        from .web_batch import _write_batch_state
        _write_batch_state(db, [old], "dispose", applied_at, "duplicate")
    else:
        db.execute("""INSERT OR IGNORE INTO playlist_item(playlist_id,asset_id,position,added_at)
                    SELECT playlist_id,?,(SELECT MAX(position)+1 FROM playlist_item b WHERE b.playlist_id=a.playlist_id),
                    added_at FROM playlist_item a WHERE asset_id=?""", (asset, source))


def copy_resume(contract, source, target, duration):
    from .subtitle_memory import SubtitleMemory
    root = contract.follow_state_root / "player-subtitles"
    pos = SubtitleMemory(root, f"item:{source}").read().get("position")
    if pos and 0 < pos["seconds"] < duration:
        SubtitleMemory(root, f"item:{target}").patch({"position": pos})


def commit(feed, row, data, raw):
    contract = feed.contract
    new_id, _ = nas._lookup_ingested_asset(contract, [raw])
    if not new_id:
        if not nas._ingest_local_target(contract, raw)["ingested"]:
            return "ingest"
        new_id, _ = nas._lookup_ingested_asset(contract, [raw])
    if not new_id:
        return "ingest"
    if new_id <= data["asset_limit"]:
        return "changed"
    # 在独立任务库中先记下目标及回收时间，重启时可用馆藏事务中的同一时间精确核对。
    applied_at = time.time()
    data.update(asset=new_id, applied_at=applied_at)
    with feed.connect() as jobs:
        vp.update(jobs, row["id"], "importing", data)
    with contract.write_transaction() as db:
        new = db.execute("SELECT * FROM asset WHERE id=? AND disposal IS NULL", (new_id,)).fetchone()
        if (not new or new["medium"] != "video" or new["size"] != local_path(raw).stat().st_size
                or release_identity(new["code"] or nas._extract_code(new["name"])) != row["key"]):
            return "changed"
        if data["local"]:
            old = db.execute("SELECT * FROM asset WHERE id=?", (data["local"]["id"],)).fetchone()
            if (not old or old["id"] == new_id or old["disposal"] or stamp(old) != data["original"]
                    or release_identity(old["code"] or nas._extract_code(old["name"])) != row["key"]):
                return "changed"
            if data["policy"] == "trash":
                for copy in db.execute("SELECT id,code,name FROM asset WHERE medium='video' AND disposal IS NULL"):
                    if (copy["id"] not in (old["id"], new_id)
                            and release_identity(copy["code"] or nas._extract_code(copy["name"])) == row["key"]):
                        return "multiple"
            if new["last_played"] or new["rating"] or new["feedback"]:
                return "changed"
            if old["duration"]:
                copy_resume(contract, old["id"], new_id, data["measured"][0])
                inherit(db, old, new_id, data["policy"] == "trash", applied_at)
                data["trashed"] = data["policy"] == "trash"
    return ""


def _recycled(feed, data):
    if data.get("policy") != "trash" or not data.get("local") or not data.get("applied_at"):
        return False
    with feed.contract.read_connection() as db:
        old = db.execute("SELECT * FROM asset WHERE id=?", (data["local"]["id"],)).fetchone()
        return bool(old and stamp(old) == data["original"] and old["disposal"] == "trash"
                    and old["feedback_at"] == data["applied_at"]
                    and db.execute("SELECT 1 FROM asset WHERE id=? AND disposal IS NULL", (data["asset"],)).fetchone())


def _notify(feed, code, asset):
    try:
        feed.contract.cache_bust()
        feed.ingested(code, asset)
    except Exception:
        logging.getLogger(__name__).exception("Replacement committed but notification failed for asset %s", asset)


def advance(feed, cfg, log, task, row, data):
    if task["status"] == "error":
        return "failed", "download"
    if task["status"] != "completed":
        return ("paused" if task["status"] == "paused" else "downloading"), ""
    if data["policy"] == "download":
        return "done", ""
    path = task.get("local_path") or ""
    if not nas._within_mapped_prefixes(path, cfg) or any(
            PureWindowsPath(path) == PureWindowsPath(m.local_prefix) for m in cfg.path_mappings):
        return "failed", "mapping"
    if not any(local_path(path).resolve().is_relative_to(Path(m.local_prefix).resolve()) for m in cfg.path_mappings):
        return "failed", "mapping"
    files = nas._collect_video_paths(path)
    if not files:
        return "checking", "missing"
    raw = log.ready(dict(task, code=row["code"]), path, cfg, files, nas._extract_code)
    if not raw:
        state = log.status(task)
        return ("checking", "") if state == "stable" else ("failed", state)
    if (task.get("file_size") and data["bytes"] != task["file_size"]) or (
            not task.get("file_size") and local_path(raw).stat().st_size != data["bytes"]):
        return "failed", "size"
    error = validate(feed, row, data, raw)
    if error:
        return "failed", error
    if not log.ready(dict(task, code=row["code"]), path, cfg, files, nas._extract_code):
        return "checking", ""
    error = commit(feed, row, data, raw)
    return ("failed", error) if error else ("done", "")


def poll(feed, cfg, log, tasks):
    excluded = set()
    if not feed or not isinstance(getattr(feed, "path", None), Path) or not feed.path.is_file():
        return excluded
    with _lock, feed.connect() as db:
        rows = db.execute("SELECT * FROM replacements").fetchall()
        for row in rows:
            data = json.loads(row["data"])
            if data["instance"] != log.instance:
                continue
            task = next((t for t in tasks if (t["id"] == row["task"] if row["task"]
                         else same_resource(t, data["candidate"]["token"]))), None)
            if row["state"] == "importing" and _recycled(feed, data):
                data.update(trashed=True, error="")
                vp.update(db, row["id"], "done", data, 100)
                db.commit()
                if task:
                    excluded.add(task["id"])
                _notify(feed, row["code"], data["asset"])
                continue
            if not task:
                if row["state"] in vp.ACTIVE and time.time() - row["updated"] > 600:
                    data["error"] = "missing"
                    vp.update(db, row["id"], "uncertain", data)
                    db.commit()
                continue
            excluded.add(task["id"])
            if row["state"] not in vp.ACTIVE:
                continue
            if not row["task"]:
                db.execute("UPDATE replacements SET task=? WHERE id=?", (task["id"], row["id"]))
                db.commit()
            if (task.get("info_hash") or "btih:" in (task.get("url") or "")) and not same_resource(task, data["candidate"]["token"]):
                state, error = "failed", "identity"
            else:
                try:
                    state, error = advance(feed, cfg, log, task, row, data)
                except Exception:
                    state, error = "failed", "invalid"
            data["error"] = error
            vp.update(db, row["id"], state, data, task.get("progress", 0))
            db.commit()
            if state == "done" and data.get("asset"):
                _notify(feed, row["code"], data["asset"])
    return excluded
