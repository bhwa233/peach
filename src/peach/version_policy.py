"""Shared edition ordering and durable replacement receipts in the follow index."""
from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from .catalog_rules import classify_video_editions
from .user_messages import UserValueError

DEFAULT = dict(order=["ltx", "uc", "cn", "original"], height=1080, fps=True, policy="trash")
ACTIVE = ("submitting", "downloading", "checking", "paused", "uncertain", "importing")


def prepare(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS version_options(id INTEGER PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS version_ignore(key TEXT, rule TEXT, value TEXT, PRIMARY KEY(key,rule,value));
        CREATE TABLE IF NOT EXISTS replacements(
            id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, code TEXT, task TEXT DEFAULT '',
            state TEXT, progress REAL DEFAULT 0, updated REAL, data TEXT NOT NULL);
        CREATE UNIQUE INDEX IF NOT EXISTS one_replacement ON replacements(key)
            WHERE state IN ('submitting','downloading','checking','paused','uncertain','importing');
    """)


def options(db):
    row = db.execute("SELECT value FROM version_options WHERE id=1").fetchone()
    return json.loads(row[0]) if row else DEFAULT


def preference(contract):
    feed = getattr(contract, 'release_feed', None)
    if isinstance(getattr(feed, "path", None), Path) and feed.path.is_file():
        try:
            with closing(sqlite3.connect(feed.path.as_uri() + '?mode=ro', uri=True)) as db:
                return options(db)
        except sqlite3.Error:
            pass
    return DEFAULT


def configure(db, body):
    data = body.get("options")
    if (not isinstance(data, dict) or data.keys() != DEFAULT.keys() or not isinstance(data["order"], list)
            or sorted(str(v) for v in data["order"]) != sorted(DEFAULT["order"])
            or data["height"] not in (0, 720, 1080, 2160) or type(data["fps"]) is not bool
            or data["policy"] not in ("trash", "keep", "download")):
        raise UserValueError("api.follow.invalidReleaseAction")
    db.execute("INSERT OR REPLACE INTO version_options VALUES(1,?)", (json.dumps(data),))


def flags(tags, name, fps=0):
    match = re.search(r"(?i)(24|25|30|50|60|120)\s*fps", str(name))
    return dict(uc=bool({"uc", "cracked"}.intersection(tags)), fps=round(fps or (int(match[1]) if match else 0)))


def fingerprint(row):
    match = re.search(r"(?i)btih:([a-z0-9]+)", str(row.get("uri", "")))
    identity = row.get("info_hash") or (match and match[1]) or row.get("uri") or row.get("name")
    return hashlib.sha256(str(identity).lower().encode()).hexdigest()[:24]


def rank(row, prefs):
    values = {k: bool(row.get(k)) for k in ("ltx", "uc", "cn")}
    values["original"] = not any(values.values())
    return (*[int(values[k]) for k in prefs["order"]], row.get("height") or 0,
            (row.get("fps") or 0) if prefs["fps"] else 0)


def sort_resources(contract, result, code):
    if not result.get("items"):
        return result
    from .release_alerts import resource
    prefs = preference(contract)
    return {**result, "items": sorted(result["items"], key=lambda r: rank(resource(r, code), prefs), reverse=True)}


def media_rank(row, prefs):
    name = row.get("name", "")
    tags = classify_video_editions(name, row.get("path", ""), row.get("width"), row.get("height"), row.get("code"))
    return rank(dict(ltx="ltx" in tags, cn=bool({"cn", "uc"}.intersection(tags)),
                     height=2160 if "4k" in tags else row.get("height"), **flags(tags, name, row.get("fps"))), prefs)


def signature(row):
    return json.dumps([row.get(k) or 0 for k in ("ltx", "uc", "cn", "height", "fps")])


def ignored(rules, row, local):
    return any(rule == "all" or (rule == "resource" and value == row.get("token"))
               or (rule == "version" and value == signature(row))
               or (rule == "ltx" and not row.get("ltx"))
               or (rule == "quality" and row.get("height", 0) <= local.get("height", 0)) for rule, value in rules)


def improvements(row, local, prefs, missing):
    gains = [k for k in ("ltx", "uc", "cn") if row.get(k) and not local.get(k)]
    if local["height"] and row.get("height", 0) > local["height"]:
        gains.append("quality")
    if prefs["fps"] and local.get("fps") and row.get("fps", 0) > local["fps"]:
        gains.append("fps")
    if missing:
        gains.append("missing")
    return gains


def compare(copies, resources, work, missing=False, prefs=DEFAULT, rules=()):
    if not copies:
        return None
    local = max(copies, key=lambda r: rank(r, prefs))
    best = rank(local, prefs)
    candidates = []
    for row in sorted(resources, key=lambda r: rank(r, prefs), reverse=True):
        if ignored(rules, row, local):
            continue
        if row.get("height") and row["height"] < prefs["height"]:
            continue
        gains = improvements(row, local, prefs, missing)
        if not gains or (not missing and rank(row, prefs) <= best):
            continue
        risks = [k for k in ("ltx", "uc", "cn") if local.get(k) and not row.get(k)]
        if local["height"] and row.get("height", 0) < local["height"]:
            risks.append("quality")
        if len(copies) > 1 or missing:
            risks.append("keep")
        candidates.append(dict(candidate=row, reasons=gains, risks=risks))
    if candidates:
        return dict(local=local, **candidates[0], alternatives=candidates[1:9])
    if work and not resources:
        hint = {k: True for k in ("ltx", "cn") if work.get(k)}
        if hint and rank(hint, prefs) > best and not ignored(rules, hint, local):
            return dict(local=local, candidate=dict(hint, catalog=True), reasons=list(hint), risks=[], alternatives=[])
    return None


def dashboard(db):
    records = []
    for row in db.execute("""SELECT * FROM replacements ORDER BY state IN
            ('submitting','downloading','checking','paused','uncertain','importing') DESC,id DESC LIMIT 150"""):
        data = json.loads(row["data"])
        records.append(dict(id=row["id"], code=row["code"], state=row["state"], progress=row["progress"],
                            updated=row["updated"], candidate=data["candidate"], local=data.get("local"),
                            policy=data["policy"], error=data.get("error"), asset=data.get("asset"), trashed=bool(data.get("trashed"))))
    return dict(versions=options(db), replacements=records,
                ignored=[dict(r) for r in db.execute("SELECT DISTINCT key,rule FROM version_ignore")])


def update(db, job, state, data, progress=None):
    db.execute("UPDATE replacements SET state=?,data=?,updated=?,progress=COALESCE(?,progress) WHERE id=?",
               (state, json.dumps(data), time.time(), progress, job))
