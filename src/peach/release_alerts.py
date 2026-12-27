"""关注和想要共用的资源提醒。索引只记录匹配条件与规格，不保存下载地址。"""
from __future__ import annotations

import json
import time
from datetime import date, timedelta

from . import wants
from .catalog_rules import classify_video_editions, release_identity
from .magnet_chain import size_bytes
from .resource_search import qualities
from .user_messages import UserValueError
from .wants_magnets import search_for

KINDS = ("release", "subscription", "upgrade", "ingested", "attention")
FLAGS = ("release", "magnet", "cn", "ltx")
MAX_DISMISS = 1000


def prepare(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS subscriptions(
            key TEXT PRIMARY KEY, code TEXT, title TEXT, day TEXT, want_id INTEGER, criteria TEXT,
            created REAL, checked REAL DEFAULT 0, state TEXT DEFAULT 'waiting', evidence TEXT DEFAULT '{}');
        CREATE TABLE IF NOT EXISTS alerts(
            id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT, code TEXT, kind TEXT, value TEXT,
            at REAL, seen INTEGER DEFAULT 0, UNIQUE(key,kind));
        CREATE TABLE IF NOT EXISTS alert_settings(kind TEXT PRIMARY KEY, enabled INTEGER);
    """)


def criteria(raw):
    if not isinstance(raw, dict) or set(raw) - {*FLAGS, "height", "minimum", "maximum"}:
        raise UserValueError("api.follow.invalidReleaseAction")
    out = {k: raw.get(k, False) for k in FLAGS}
    height, lo, hi = (raw.get(k, 0) for k in ("height", "minimum", "maximum"))
    if (not all(type(v) is bool for v in out.values()) or any(type(v) is not int for v in (lo, hi, height))
            or height not in (0, 720, 1080, 2160) or not 0 <= lo <= 2**50 or not 0 <= hi <= 2**50
            or (hi and lo > hi) or not (any(out.values()) or lo or hi or height)):
        raise UserValueError("api.follow.invalidReleaseAction")
    return dict(out, height=height, minimum=lo, maximum=hi)


def resource(row, code):
    name = str(row.get("name") or "")
    tags = [*(row.get("attributes") or ()), *(row.get("edition_badges") or ())]
    quality = qualities(name, tags, code)
    editions = classify_video_editions(name, " ".join(tags), code=code)
    height = row.get("resolution")
    if type(height) is not int:
        height = quality["resolution"]
    return dict(name=name[:160], height=height or (2160 if "4k" in editions else 0),
                size=size_bytes(row.get("size") or row.get("size_text")),
                cn=bool(quality["chinese"] or row.get("chinese") or {"cn", "uc"}.intersection(editions)),
                ltx="ltx" in editions, magnet=True)


def meets(row, spec):
    return (all(not spec[key] or row.get(key) for key in ("magnet", "cn", "ltx"))
            and row.get("height", 0) >= spec["height"] and row.get("size", 0) >= spec["minimum"]
            and (not spec["maximum"] or 0 < row.get("size", 0) <= spec["maximum"]))


def evidence(spec, work, day, today, resources):
    if spec["release"] and (not day or day > today):
        return None
    if not (spec["magnet"] or spec["height"] or spec["minimum"] or spec["maximum"] or spec["cn"] or spec["ltx"]):
        return {"release": True, "day": day}
    # 每个候选独立判定。列表上的字幕和 LTX 标识可能来自不同版本，不能合并成一个资源。
    for row in resources:
        if meets(row, spec):
            return row
    if work and not (spec["height"] or spec["minimum"] or spec["maximum"] or (spec["cn"] and spec["ltx"])):
        hint = dict(magnet=bool(work.get("has_magnet")), cn=bool(spec["cn"] and work.get("cn")),
                    ltx=bool(spec["ltx"] and work.get("ltx")), catalog=True)
        if meets(hint, spec):
            return hint
    return None


def local_version(asset):
    tags = classify_video_editions(asset["name"], asset["path"], asset["width"],
                                                asset["height"], asset["code"])
    return dict(id=asset["id"], height=2160 if "4k" in tags else int(asset["height"] or 0),
                size=asset["size"] or 0, cn=bool({"cn", "uc"}.intersection(tags)), ltx="ltx" in tags)


def improvement(copies, resources, work, missing=False):
    """只列出本地所有版本都欠缺的属性，不把未知分辨率当成低清。"""
    if not copies:
        return None
    local = max(copies, key=lambda r: (r["height"], r["cn"], r["ltx"], r["size"]))
    height = local["height"]
    best = None
    for candidate in resources:
        reasons = [tag for tag in ("cn", "ltx") if candidate.get(tag) and not any(a[tag] for a in copies)]
        if height and candidate.get("height", 0) > height and candidate["height"] >= 1080:
            reasons.append("quality")
        if missing:
            reasons.append("missing")
        if reasons:
            rank = (len(reasons), candidate.get("height", 0), candidate.get("size", 0))
            if best is None or rank > best[0]:
                best = rank, dict(local=local, candidate=candidate, reasons=reasons)
    if best:
        return best[1]
    if work:
        for tag in ("cn", "ltx"):
            if work.get(tag) and not any(a[tag] for a in copies):
                return dict(local=local, candidate={tag: True, "catalog": True}, reasons=[tag])
    return None


def notify(db, key, code, kind, value):
    data = json.dumps(value, sort_keys=True)
    if db.execute("SELECT 1 FROM alerts WHERE key=? AND kind=? AND value=?", (key, kind, data)).fetchone():
        return
    db.execute("""INSERT INTO alerts(key,code,kind,value,at) VALUES(?,?,?,?,?)
        ON CONFLICT(key,kind) DO UPDATE SET value=excluded.value,at=excluded.at,seen=0,code=excluded.code
        WHERE alerts.value!=excluded.value""", (key, code, kind, data, time.time()))


def preferences(db):
    return {**dict.fromkeys(KINDS, True), **{r["kind"]: bool(r["enabled"]) for r in db.execute("SELECT * FROM alert_settings")}}


def configure(db, body):
    kind, enabled = body.get("kind"), body.get("enabled")
    if kind not in KINDS or type(enabled) is not bool:
        raise UserValueError("api.follow.invalidReleaseAction")
    db.execute("INSERT OR REPLACE INTO alert_settings VALUES(?,?)", (kind, enabled))


def subscribe(feed, db, body):
    spec = criteria(body.get("criteria"))
    code, code_key = wants.parse_code(body.get("code"))
    key = release_identity(code)
    saved = db.execute("SELECT payload FROM works WHERE key=?", (key,)).fetchone()
    info = json.loads(saved[0]) if saved else {}
    day = (info.get("date") or "")[:10]
    want_id = None
    title = info.get("title") or code
    # 只有用户点击保存提醒才登记想要。已入库的作品可单独等待其他版本。
    with feed.contract.read_connection() as conn:
        owned = wants.in_library(conn, code_key)
    if not owned:
        owned = key in feed.library_versions()
    if not owned:
        with feed.contract.write_transaction() as conn:
            row = wants.add_code(conn, code)
            want_id = row["id"]
            if info:
                wants._fill_snapshot(conn, want_id, {"title": title, "release_date": day or None,
                                                       "link": info.get("javdb_url")}, wants.stamp())
            day = (day or row["release_date"] or "")[:10]
            title = row["title"] or title
        feed.contract.cache_bust()
    encoded = json.dumps(spec, sort_keys=True)
    old = db.execute("SELECT criteria,want_id FROM subscriptions WHERE key=?", (key,)).fetchone()
    if not old or old["criteria"] != encoded or old["want_id"] != want_id:
        db.execute("""INSERT OR REPLACE INTO subscriptions(key,code,title,day,want_id,criteria,created)
                      VALUES(?,?,?,?,?,?,?)""", (key, code, title, day, want_id, encoded, time.time()))
        db.execute("DELETE FROM alerts WHERE key=? AND kind='subscription'", (key,))
    return key


def unsubscribe(db, code):
    key = release_identity(wants.parse_code(code)[0])
    db.execute("DELETE FROM subscriptions WHERE key=?", (key,))
    db.execute("DELETE FROM alerts WHERE key=? AND kind='subscription'", (key,))


def dismiss(db, body):
    rows = body.get("alerts")
    restore = body.get("restore") is True
    if not isinstance(rows, list) or len(rows) > MAX_DISMISS:
        raise UserValueError("api.follow.invalidReleaseAction")
    for row in rows:
        if not isinstance(row, dict) or type(row.get("at")) not in (float, int):
            raise UserValueError("api.follow.invalidReleaseAction")
        if row.get("kind") == "release" and isinstance(row.get("key"), str):
            db.execute("UPDATE works SET unread=?, version=(SELECT revision FROM sync) WHERE key=? AND changed=?",
                       (int(restore), row["key"], row["at"]))
        elif type(row.get("id")) is int:
            db.execute("UPDATE alerts SET seen=? WHERE id=? AND at=?", (int(not restore), row["id"], row["at"]))
        else:
            raise UserValueError("api.follow.invalidReleaseAction")

def catalog(db):
    return {r["key"]: json.loads(r["payload"]) for r in db.execute("""SELECT key,payload FROM visible_works
        WHERE key IN (SELECT key FROM credit JOIN people ON person=id WHERE active)""")}


def watch_state(db, sub, want, versions, work, day, today, saved, resources):
    key, code = sub["key"], sub["code"]
    spec = json.loads(sub["criteria"])
    hit = evidence(spec, work, day, today, resources)
    if want and (versions or want["state"] == wants.ACQUIRED):
        state = "acquired"
        if sub["state"] != state:
            asset = want["acquired_asset_id"] or (versions[0]["id"] if versions else None)
            if asset:
                notify(db, key, code, "ingested", {"asset": asset})
        hit = None
    elif hit is not None:
        state = "matched"
        if sub["state"] != state:
            notify(db, key, code, "subscription", hit)
    elif sub["state"] == "matched" and not saved and (not spec["release"] or (day and day <= today)):
        state, hit = "matched", json.loads(sub["evidence"])
    else:
        state = "upcoming" if day and day > today else "waiting"
    data = json.dumps(hit or {}, sort_keys=True)
    if (state, day, data) != (sub["state"], sub["day"], sub["evidence"]):
        db.execute("UPDATE subscriptions SET state=?,day=?,evidence=? WHERE key=?", (state, day, data, key))
        if state != "matched":
            db.execute("DELETE FROM alerts WHERE key=? AND kind='subscription'", (key,))
    return dict(key=key, code=code, title=work.get("title") or sub["title"] or code, day=day, state=state,
                checked=max(saved, sub["checked"]), criteria=spec, evidence=hit, owned=bool(versions), want_id=sub["want_id"])


def targets(feed):
    from .profiles import DEFAULT_PROFILE_ID
    with feed.contract.read_connection() as conn:
        wanted = {r["id"]: dict(r) for r in conn.execute(
            "SELECT id,code,title,state,release_date,acquired_asset_id FROM want_item WHERE code IS NOT NULL")}
        goals = {release_identity(r[0]) for r in conn.execute("""SELECT a.code FROM asset_quality_goal g
            JOIN asset a ON g.asset_id=a.id WHERE g.profile_id=? AND g.wanted AND a.disposal IS NULL AND a.code!=''""",
                                                             (DEFAULT_PROFILE_ID,))}
    return wanted, goals


def observe(feed, db, today):
    """合并现有的馆藏、订阅和资源缓存。页面轮询不请求资料来源。"""
    local = feed.library_versions()
    works = catalog(db)
    subscriptions = {r["key"]: dict(r) for r in db.execute("SELECT * FROM subscriptions ORDER BY created DESC")}
    wanted, goals = targets(feed)
    searcher = search_for(feed.contract.follow_secrets_root)
    watch, upgrades = [], []
    # 旧作仅检查用户已主动订阅、设定画质目标或已经手动查询过的缓存，不为馆藏逐部联网。
    known = {release_identity(code) for code in searcher.cached_codes()}
    for key in dict.fromkeys([*subscriptions, *sorted(local.keys() & (works.keys() | goals | known))]):
        sub = subscriptions.get(key)
        copies = local.get(key, [])
        work = works.get(key) or {}
        if sub and not work:
            old = db.execute("SELECT payload FROM works WHERE key=?", (key,)).fetchone()
            if old:
                work = json.loads(old[0])
        code = sub["code"] if sub else copies[0]["code"]
        saved, items = searcher.known_resources(code)
        resources = [resource(r, code) for r in items]
        versions = [local_version(row) for row in copies]
        if sub:
            want = wanted.get(sub["want_id"])
            if sub["want_id"] is not None and (not want or release_identity(want["code"]) != key):
                db.execute("UPDATE subscriptions SET state='removed' WHERE key=? AND state!='removed'", (key,))
                db.execute("DELETE FROM alerts WHERE key=? AND kind='subscription'", (key,))
                continue
            day = (work.get("date") or (want and want["release_date"]) or sub["day"] or "")[:10]
            watch.append(watch_state(db, sub, want, versions, work, day, today, saved, resources))
        if copies:
            missing = bool(resources and feed.missing_version(key, copies))
            better = improvement(versions, resources, work, missing=missing)
            if better:
                upgrades.append(dict(key=key, code=code, title=work.get("title") or code, **better))
                notify(db, key, code, "upgrade", better)
    db.execute("""DELETE FROM alerts WHERE kind='upgrade' AND key NOT IN (SELECT value FROM json_each(?))""",
               (json.dumps([u["key"] for u in upgrades]),))
    return watch, upgrades


def overview(db, today):
    end = (date.fromisoformat(today) + timedelta(days=7)).isoformat()
    summary = dict(db.execute("""SELECT count(*) AS total,
        count(*) FILTER (WHERE unread) AS unread,
        count(*) FILTER (WHERE unread AND EXISTS(SELECT 1 FROM json_each(events) WHERE value='has_magnet')) AS magnets,
        count(*) FILTER (WHERE unread AND EXISTS(SELECT 1 FROM json_each(events) WHERE value='cn')) AS subtitles,
        count(*) FILTER (WHERE substr(json_extract(payload,'$.date'),1,10)>?
                        AND substr(json_extract(payload,'$.date'),1,10)<=?) AS week
        FROM visible_works WHERE key IN (SELECT key FROM credit JOIN people ON people.id=credit.person WHERE active)""",
                             (today, end)).fetchone())
    return summary


def center(feed, db, today, status):
    watch, upgrades = observe(feed, db, today)
    settings = preferences(db)
    # 每批正常休息不当作异常；实际来源冷却、登录失效和待核对艺人各保留一份最新提示。
    reason = status["reason"] if status["reason"] in ("network", "cooldown") else ""
    if not reason and status["state"] in ("auth", "failed", "unavailable"):
        reason = status["state"]
    if status["errors"] or reason:
        notify(db, "@sync", "", "attention", dict(errors=status["errors"], reason=reason,
                                                  until=status.get("resume_at") if reason else 0))
    else:
        db.execute("DELETE FROM alerts WHERE key='@sync'")
    pending = []
    for row in db.execute("SELECT * FROM alerts WHERE NOT seen ORDER BY at DESC"):
        if settings[row["kind"]]:
            pending.append(dict(id=row["id"], key=row["key"], kind=row["kind"], code=row["code"], at=row["at"],
                                value=json.loads(row["value"])))
    if settings["release"]:
        for row in db.execute("""SELECT key,payload,events,changed FROM visible_works WHERE unread AND key IN
                (SELECT key FROM credit JOIN people ON person=id WHERE active) ORDER BY changed DESC"""):
            pending.append(dict(key=row["key"], kind="release", code=json.loads(row["payload"])["code"],
                                at=row["changed"], value={"events": json.loads(row["events"])}))
    grouped = {}
    for item in sorted(pending, key=lambda r: -r["at"]):
        grouped.setdefault(item["key"], []).append(item)
    ingested = [r[0] for r in db.execute("""SELECT json_extract(value,'$.asset') FROM alerts
                                           WHERE kind='ingested' ORDER BY at DESC LIMIT 120""") if r[0]]
    return dict(today=today, subscriptions=watch, upgrades=upgrades, preferences=settings, ingested=ingested,
                notices=list(grouped.values()), overview=overview(db, today))


def due_subscription(db, today):
    # 仅为主动设置的规格订阅补查资源。普通想要已有独立队列，先复用它取到的结果。
    return db.execute("""SELECT * FROM subscriptions WHERE state IN ('waiting','upcoming')
        AND day<=? AND checked<? AND ((day='' AND want_id IS NOT NULL AND json_extract(criteria,'$.release'))
        OR json_extract(criteria,'$.magnet') OR json_extract(criteria,'$.cn')
        OR json_extract(criteria,'$.ltx') OR json_extract(criteria,'$.height')
        OR json_extract(criteria,'$.minimum') OR json_extract(criteria,'$.maximum'))
        ORDER BY checked,created LIMIT 1""", (today, time.time() - 86400)).fetchone()
