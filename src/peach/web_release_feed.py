"""新作动态。索引、阅读位置和逐页同步队列独立于馆藏账本。"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from contextlib import closing, contextmanager
from datetime import datetime
from urllib.parse import urlencode

from . import web_catalog, web_entity, web_jav_catalog, web_xunlei
from .catalog_rules import release_identity
from .follow_scheduler import FollowScheduleConfig, FollowUpdateScheduler
from .jobs import BackgroundJob
from .media import MediaUnavailable
from .repository import MediaAsset
from .scraping_access import SourcePaused
from .source_checks import check_javdb_session
from .sources.base import FailureReason, SourceFailure
from .sources.dmm import JST
from .user_messages import UserFacingError, UserValueError


def _today():
    return datetime.now(JST).date().isoformat()


def _roster(contract):
    people = {}
    offset = 0
    while True:
        result = web_entity.q_index(contract, "performers", category="all", offset=offset)
        for row in result["items"]:
            people[row["entity_id"]] = row["k"]
        if not result["has_more"]:
            return people
        offset += len(result["items"])


def _state(date):
    return "upcoming" if date > _today() else "released" if date else "unknown"


# 先取各艺人的近作，再补历史和只能从专用列表确认的标签。
RECENT, HISTORY, REVISIT, SOLO, LTX = range(5)
FILTERS = {SOLO: "s", LTX: "l"}
LIBRARY_TABLES = ("asset_catalog", "asset_entity", "entity", "entity_classification", "entity_alias", "entity_redirect")
PENDING = ("paused", "auth", "unavailable", "failed")
UNAVAILABLE = {FailureReason.RATE_LIMITED, FailureReason.ACCOUNT_SUSPENDED, FailureReason.CLOUDFLARE_CHALLENGE,
               FailureReason.IP_BANNED, FailureReason.GEO_RESTRICTED, FailureReason.NETWORK, FailureReason.SERVER_ERROR}


def _record(db, person, work, baseline, now):
    key = release_identity(work["code"])
    if not key:
        raise UserValueError("errors.javdbPublic.unrecognizedFormat")
    old = db.execute("SELECT * FROM works WHERE key=?", (key,)).fetchone()
    row = dict(work)
    row.pop("cover_url", None)  # 签名随服务重启失效，展示时重新签发。
    previous = json.loads(old["payload"]) if old else {}
    for field in ("cover_source", "date", "title"):
        if not row.get(field):
            row[field] = previous.get(field, "")
    row["state"] = _state(row["date"][:10])
    events = []
    if not baseline and not old:
        events.append("preview" if row["state"] == "upcoming" else "new")
    if old and previous["state"] == "upcoming" and row["state"] == "released":
        events.append("released")
    # 筛选列表只证明标签存在。普通页或另一种筛选没有显示标签，不代表标签消失。
    for flag in ("has_magnet", "cn", "ltx", "solo"):
        if not baseline and previous.get("javdb_url") and flag != "solo" and row.get(flag) and not previous.get(flag):
            events.append(flag)
        row[flag] = bool(row.get(flag) or previous.get(flag))
    if events and old and old["unread"]:
        events = list(dict.fromkeys(json.loads(old["events"]) + events))
    if previous != row:
        db.execute("""INSERT OR REPLACE INTO works(key,payload,changed,events,unread,version)
            VALUES(?,?,?,?,?,(SELECT revision FROM sync))""",
            (key, json.dumps(row), now if events else old["changed"] if old else 0,
             json.dumps(events) if events or not old else old["events"], bool(events or (old and old["unread"]))))
    linked = db.execute("""INSERT INTO credit VALUES(?,?,1) ON CONFLICT(person,key)
                           DO UPDATE SET remote=1 WHERE NOT remote""", (person, key))
    if linked.rowcount:
        db.execute("UPDATE works SET version=(SELECT revision FROM sync) WHERE key=?", (key,))
    return key


class ReleaseFeed:
    def __init__(self, contract, filesystem, available):
        self.contract = contract
        self.filesystem = filesystem
        self.path = contract.follow_state_root / "release-feed.sqlite3"
        self.available = available
        self.job = BackgroundJob("release-feed")
        self.lock = threading.RLock()
        self.closing = False
        self.library_version = None
        self.schedule = FollowUpdateScheduler(
            contract.follow_state_root, self.automatic, available=available,
            job_id="peach-release-feed", filename="release-schedule.json",
            default=FollowScheduleConfig(True, 24 * 60))

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.row_factory = sqlite3.Row
            yield db

    def prepare(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS people(
                    id INTEGER PRIMARY KEY, name TEXT, actor TEXT DEFAULT '', paused INTEGER DEFAULT 0,
                    history_page INTEGER DEFAULT 2, ltx_page INTEGER DEFAULT 2,
                    checked REAL DEFAULT 0, error TEXT DEFAULT '', active INTEGER DEFAULT 1);
                CREATE TABLE IF NOT EXISTS works(
                    key TEXT PRIMARY KEY, payload TEXT, changed REAL, events TEXT, unread INTEGER, version INTEGER);
                CREATE INDEX IF NOT EXISTS changed_works ON works(version);
                CREATE TABLE IF NOT EXISTS credit(person INTEGER, key TEXT, remote INTEGER, PRIMARY KEY(person,key));
                CREATE TABLE IF NOT EXISTS queue(
                    person INTEGER, phase INTEGER, page INTEGER, full INTEGER, PRIMARY KEY(person,phase));
                CREATE TABLE IF NOT EXISTS sync(
                    id INTEGER PRIMARY KEY, state TEXT, total INTEGER, finished REAL, revision INTEGER,
                    reset INTEGER, started REAL);
                INSERT OR IGNORE INTO sync VALUES(1,'idle',0,0,0,0,0);
            """)
            state = db.execute("SELECT state FROM sync").fetchone()[0]
            self.refresh_library(db)
            return state

    def refresh_library(self, db):
        revision = self.contract.ledger_revision(LIBRARY_TABLES)
        people = _roster(self.contract)
        db.execute("UPDATE sync SET reset=revision+1,revision=revision+1")
        db.execute("UPDATE people SET active=0")
        db.executemany("""INSERT INTO people(id,name) VALUES(?,?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,active=1""", people.items())
        # 登录失效时也能浏览本地馆藏。馆藏记录不能充当「远端这一页已经查过」的依据。
        db.execute("DELETE FROM credit WHERE NOT remote")
        with self.contract.read_connection() as conn:
            assets = conn.execute("""SELECT a.code,a.release_date,ae.entity_id,
                coalesce(nullif(a.catalog_title,''),nullif(a.original_title,''),a.name) AS title
                FROM asset a JOIN asset_entity ae ON ae.asset_id=a.id JOIN entity e ON e.id=ae.entity_id
                WHERE a.medium='video' AND a.disposal IS NULL AND a.location!='online'
                AND a.code!='' AND e.kind IN ('performer','creator') ORDER BY a.first_seen DESC,a.id DESC""")
            for asset in assets:
                person = asset["entity_id"]
                key = release_identity(asset["code"])
                if person not in people or not key:
                    continue
                date = (asset["release_date"] or "")[:10]
                row = dict(code=asset["code"], title=asset["title"], date=date, state=_state(date))
                db.execute("INSERT OR IGNORE INTO works VALUES(?,?,0,'[]',0,0)", (key, json.dumps(row)))
                db.execute("INSERT OR IGNORE INTO credit VALUES(?,?,0)", (person, key))
        db.execute("DELETE FROM works WHERE key NOT IN (SELECT key FROM credit)")
        db.execute("DELETE FROM queue WHERE person IN (SELECT id FROM people WHERE NOT active)")
        self.library_version = revision

    def start(self):
        if self.available:
            if self.prepare() == "running":
                self.launch(resume=True)
            self.schedule.start()

    def stop(self):
        with self.lock:
            self.closing = True
        self.schedule.stop()
        if self.job.thread:
            self.job.thread.join()

    def automatic(self):
        return self.launch(automatic=True)

    def launch(self, *, automatic=False, resume=False, person=None, history=False, initial=False):
        with self.lock, self.connect() as db:
            state = db.execute("SELECT state FROM sync").fetchone()[0]
            if self.closing or (self.job.thread and self.job.thread.is_alive()):
                return {"busy": True}
            if (initial and state != "idle") or (automatic and state in ("paused", "auth")):
                return {"idle": True}
            if person is not None and state in PENDING:
                raise UserValueError("api.follow.invalidReleaseAction")
            if resume and state not in (*PENDING, "running"):
                raise UserValueError("api.follow.invalidReleaseAction")
            db.execute("UPDATE sync SET state='running', revision=revision+1")
            if not resume and state not in PENDING:
                # 没有本地变动时保留增量游标，避免每次网络检查都让所有客户端重新下载整份作品列表。
                if self.library_version != self.contract.ledger_revision(LIBRARY_TABLES):
                    self.refresh_library(db)
                if person is not None and not db.execute(
                        "SELECT 1 FROM people WHERE id=? AND active AND NOT paused", (person,)).fetchone():
                    raise UserValueError("api.follow.invalidReleaseAction")
                db.execute("""INSERT INTO queue SELECT id,?,1,? FROM people
                              WHERE active AND NOT paused AND (? IS NULL OR id=?)""",
                           (RECENT, history, person, person))
                now = time.time()
                db.execute("UPDATE sync SET total=(SELECT count(*) FROM queue),started=?", (now,))
                # 已知预告到发行日即更新，即使它已经离开最新页。
                for saved in db.execute("""SELECT w.*,min(q.person) AS person FROM works w JOIN credit c ON c.key=w.key
                        JOIN queue q ON q.person=c.person WHERE c.remote AND json_extract(payload,'$.state')='upcoming'
                        AND substr(json_extract(payload,'$.date'),1,10)<=? GROUP BY w.key""", (_today(),)).fetchall():
                    _record(db, saved["person"], json.loads(saved["payload"]), False, now)
            db.commit()
            return self.job.start_result(lambda: self.run(state == "auth"))

    def session(self):
        check = check_javdb_session(self.contract.follow_secrets_root)["results"][0]
        if not check["ok"]:
            login = check["kind"] in ("auth", "unchecked") and check.get("reason") != "cloudflare_challenge"
            self.pause("auth" if login else "unavailable")
        return check["ok"]

    def run(self, verify):
        try:
            if not verify or self.session():
                self._drain(verify)
        except Exception:
            self.pause("failed")
            raise
        return {"ok": True}

    def _drain(self, confirmed):
        while not self.closing:
            with self.connect() as db:
                if db.execute("SELECT state FROM sync").fetchone()[0] != "running":
                    return
                task = db.execute("""SELECT p.*,q.phase,q.page,q.full FROM queue q JOIN people p ON q.person=p.id
                    ORDER BY q.phase,q.page,p.id LIMIT 1""").fetchone()
                if task is None:
                    db.execute("""UPDATE sync SET state='complete', finished=?, revision=revision+1
                                  WHERE state='running'""", (time.time(),))
                    return
            try:
                result = web_jav_catalog.javdb_actor_catalog(
                    self.contract, task["name"], task["page"], FILTERS.get(task["phase"], ""),
                    actor_id=task["actor"])
                confirmed = False
            except (SourceFailure, SourcePaused, UserFacingError, OSError) as exc:
                # 请求在途时用户可能已暂停整轮或停掉这位艺人。此时不再为旧任务发起账号检查。
                with self.connect() as db:
                    if not db.execute("SELECT 1 FROM queue,sync WHERE person=? AND state='running'",
                                      (task["id"],)).fetchone():
                        continue
                reason = getattr(exc, "reason", None)
                auth = reason == FailureReason.AUTH_REQUIRED or getattr(exc, "status_code", 0) == 401
                if auth and not confirmed:
                    confirmed = self.session()
                    if not confirmed:
                        return
                if (isinstance(exc, (SourcePaused, OSError)) or getattr(exc, "code", "") == "api.feeds.javdbSearchFailed"
                        or getattr(exc, "status_code", 0) == 429 or reason in UNAVAILABLE):
                    self.pause("unavailable")
                    return
                error = "match" if getattr(exc, "code", "") == "api.feeds.javdbActorMatch" else "access" if auth else "source"
                with self.lock, self.connect() as db:
                    if not db.execute("SELECT 1 FROM sync WHERE state='running'").fetchone():
                        return
                    db.execute("UPDATE people SET error=? WHERE id=? AND NOT paused", (error, task["id"]))
                    db.execute("DELETE FROM queue WHERE person=?", (task["id"],))
                    db.execute("UPDATE sync SET revision=revision+1")
                continue
            with self.lock, self.connect() as db:
                if db.execute("SELECT state FROM sync").fetchone()[0] != "running":
                    return
                if db.execute("SELECT 1 FROM queue WHERE person=? AND phase=?", (task["id"], task["phase"])).fetchone():
                    self.save_page(db, task, result)

    def pause(self, state):
        with self.lock, self.connect() as db:
            db.execute("UPDATE sync SET state=? WHERE state='running'", (state,))

    def save_page(self, db, task, result):
        person, phase, page = task["id"], task["phase"], task["page"]
        now = time.time()
        items = result["items"]
        full = task["full"] or not task["checked"]
        more = result["pages"] is None or page < result["pages"]
        known = {r["key"] for r in db.execute("""SELECT c.key FROM credit c JOIN works w USING(key)
            WHERE person=? AND remote AND (?!=? OR json_extract(payload,'$.solo'))""", (person, phase, SOLO))}
        db.execute("UPDATE sync SET revision=revision+1")
        keys = [_record(db, person, item, not task["checked"], now) for item in items]
        scan = full or not known.issuperset(keys)
        db.execute("UPDATE people SET actor=?,error='' WHERE id=?", (result["actor_id"], person))
        db.execute("DELETE FROM queue WHERE person=? AND phase=?", (person, phase))

        def enqueue(step, number):
            db.execute("INSERT OR IGNORE INTO queue VALUES(?,?,?,?)", (person, step, number, task["full"]))

        if phase == RECENT:
            if page == 1 and items:
                enqueue(LTX, 1)
            if items and scan:
                enqueue(SOLO, 1)
            if more:
                today = _today()
                cutoff = str(int(today[:4]) - 1) + today[4:]
                # 首轮优先近一年；未知日期不证明已经越过边界。增量扫到整页已知即转历史轮查。
                if full and not any(not item.get("date") or item["date"][:10] >= cutoff for item in items):
                    enqueue(HISTORY, page + 1)
                elif scan:
                    enqueue(RECENT, page + 1)
                else:
                    enqueue(REVISIT, max(page + 1, task["history_page"]))
        elif phase == REVISIT:
            # 日常每位艺人轮查一个历史页，进度落盘；完整补查不受这个分批策略限制。
            db.execute("UPDATE people SET history_page=? WHERE id=?", (page + 1 if more else 2, person))
        elif phase == LTX:
            # LTX 在普通列表不一定带标志。最新页之外的旧版本按相同策略轮查。
            if more and full:
                enqueue(LTX, page + 1)
            elif more and page == 1:
                enqueue(LTX, task["ltx_page"])
            else:
                db.execute("UPDATE people SET ltx_page=? WHERE id=?", (page + 1 if more else 2, person))
        elif more and (phase == HISTORY or scan):
            enqueue(phase, page + 1)
        if not db.execute("SELECT 1 FROM queue WHERE person=?", (person,)).fetchone():
            db.execute("UPDATE people SET checked=? WHERE id=?", (now, person))

    def status(self, db):
        sync = dict(db.execute("SELECT * FROM sync").fetchone())
        sync["remaining"] = db.execute("SELECT count(DISTINCT person) FROM queue").fetchone()[0]
        sync["unread"] = db.execute("""SELECT count(*) FROM works WHERE unread AND key IN
            (SELECT key FROM credit JOIN people ON people.id=credit.person WHERE active)""").fetchone()[0]
        sync["errors"] = db.execute("SELECT count(*) FROM people WHERE active AND error!=''").fetchone()[0]
        sync["worker"] = bool(self.job.thread and self.job.thread.is_alive())
        sync["changed"] = db.execute("""SELECT count(*) FROM works WHERE changed>0 AND changed>=?
            AND key IN (SELECT key FROM credit JOIN people ON people.id=credit.person WHERE active)""",
            (sync["started"],)).fetchone()[0]
        sync["interval"] = self.schedule.config.interval_minutes if self.schedule.config.enabled else 0
        current = db.execute("""SELECT name,phase,page FROM queue JOIN people ON people.id=queue.person
                                ORDER BY phase,page,person LIMIT 1""").fetchone()
        sync["current"] = dict(current) if current else None
        return sync

    def local_assets(self):
        # 同步期间每条增量都会投影入库状态；仅在资产变化后重读馆藏。
        ids = {}
        with self.contract.read_connection() as conn:
            for asset in conn.execute("""SELECT id,code,name,path,location,width,height,duration,size,vcodec FROM asset
                    WHERE medium='video' AND disposal IS NULL AND location!='online' AND code!=''
                    ORDER BY first_seen DESC,id DESC"""):
                ids.setdefault(release_identity(asset["code"]), []).append(asset)
        return ids

    def choose_asset(self, copies):
        # 较新的记录可能已失联。只有多版本才需要在生成卡片时按播放端的授权路径检查，
        # 不缓存挂载状态；若全部失联，保留原首选记录，详情仍能显示缺失原因和资源同步入口。
        if len(copies) > 1:
            for asset in copies:
                try:
                    self.filesystem.file_for(MediaAsset(asset["id"], asset["path"], None, asset["location"]))
                except MediaUnavailable:
                    continue
                return asset
        return copies[0]

    def read(self, args):
        if not self.available or not self.path.exists():
            return {"state": "disabled", "unread": 0, "people": [], "items": [], "errors": 0}
        if args.get("media"):
            if not re.fullmatch(r"[0-9]+(?:,[0-9]+)*", args["media"]):
                raise UserValueError("api.follow.invalidReleaseAction")
            ids = [int(value) for value in args["media"].split(",")]
            with self.contract.read_connection() as conn:
                media = [dict(row) for row in conn.execute(web_catalog.CATALOG_LIST_SELECT +
                    "FROM asset a WHERE a.id IN (SELECT value FROM json_each(?)) AND a.disposal IS NULL",
                    (json.dumps(ids),))]
            web_catalog.attach_catalog_list_fields(self.contract, media)
            return {"media": media}
        # 新入库演员即时出现在本地名册，网络请求只由同步队列发起。
        revision = self.contract.ledger_revision(LIBRARY_TABLES)
        if revision != self.library_version:
            with self.lock, self.connect() as db:
                if revision != self.library_version:
                    self.refresh_library(db)
        with self.connect() as db:
            db.execute("BEGIN")
            result = self.status(db)
            if args.get("summary"):
                return result
            if args.get("since") and not args["since"].isdecimal():
                raise UserValueError("api.follow.invalidReleaseAction")
            since = int(args.get("since") or 0)
            # 名册或本地归属变化时完整替换，否则轮询只下发发生变化的作品。
            result["partial"] = result["reset"] <= since <= result["revision"] and since > 0
            result["people"] = [dict(row, has_image=self.contract.has_entity_image("performer", row["id"]))
                for row in db.execute("""SELECT p.*,count(c.key) AS works FROM people p
                    LEFT JOIN credit c ON c.person=p.id WHERE active GROUP BY p.id ORDER BY name""")]
            works = db.execute("""SELECT w.*,json_group_array(c.person) AS people FROM works w
                JOIN credit c ON w.key=c.key JOIN people p ON p.id=c.person WHERE p.active AND w.version>?
                GROUP BY w.key ORDER BY w.key""", (since if result["partial"] else -1,)).fetchall()
        items = []
        ids = self.contract.cached_until_changed("release-assets", self.local_assets,
                                                 tables=("asset_catalog",), allow_stale=False) if works else {}
        for stored in works:
            work = json.loads(stored["payload"])
            if work.get("cover_source"):
                work["cover_url"] = "/cover-image?" + urlencode({"catalog": web_jav_catalog._COVER.dumps(work["cover_source"])})
            merged = {}
            web_xunlei._merge_online_works(merged, [work], {})
            item = merged[stored["key"]]
            item.update(people=sorted(json.loads(stored["people"])), events=json.loads(stored["events"]),
                        changed=stored["changed"], unread=bool(stored["unread"]), solo=bool(work.get("solo")),
                        release_state=work["state"], editions=[tag for tag in ("ltx", "cn") if work.get(tag)])
            if stored["key"] in ids:
                asset = self.choose_asset(ids[stored["key"]])
                editions = web_xunlei.classify_video_editions(
                    asset["name"], asset["path"], asset["width"], asset["height"], asset["code"])
                item.update(asset_id=asset["id"], status="owned", name=asset["name"],
                            size=asset["size"] or 0, duration=asset["duration"] or 0,
                            resolution=web_xunlei._resolution_label(asset["width"], asset["height"], asset["vcodec"]),
                            editions=web_xunlei._merge_edition_tags(editions, item["editions"]))
            items.append(item)
        return dict(result, items=items)

    def control(self, body):
        action = body.get("action")
        if not self.available or not self.path.exists():
            raise UserValueError("errors.followScheduler.feedWriterOnly")
        person = body.get("person")
        if action in ("start", "resume", "initial", "history"):
            if ((person is not None and type(person) is not int) or (action == "history" and person is None)
                    or (action in ("resume", "initial") and person is not None)):
                raise UserValueError("api.follow.invalidReleaseAction")
            return self.launch(resume=action == "resume", initial=action == "initial",
                               person=person, history=action == "history")
        if action == "schedule":
            interval = body.get("interval")
            if type(interval) is not int or interval not in (0, 360, 720, 1440):
                raise UserValueError("api.follow.invalidReleaseAction")
            return self.schedule.update(enabled=bool(interval), interval_minutes=interval or 1440)
        with self.lock, self.connect() as db:
            db.execute("UPDATE sync SET revision=revision+1")
            if action == "read":
                rows = body.get("rows")
                if not isinstance(rows, list) or type(body.get("unread")) is not bool or not all(
                        isinstance(r, dict) and isinstance(r.get("key"), str) and type(r.get("changed")) in (int, float)
                        for r in rows):
                    raise UserValueError("api.follow.invalidReleaseAction")
                # 另一台设备还停留在旧页面时，不能把新到的动态一同标成已读。
                db.executemany("UPDATE works SET unread=?,version=(SELECT revision FROM sync) WHERE key=? AND changed=?",
                               ((body["unread"], r["key"], r["changed"]) for r in rows))
            elif action == "pause":
                db.execute("UPDATE sync SET state='paused' WHERE state='running'")
            elif action == "cancel":
                db.execute("DELETE FROM queue")
                db.execute("UPDATE sync SET state='cancelled'")
            elif action in ("toggle", "bind") and type(person) is int:
                self.update_person(db, action, person, body.get("actor"))
            else:
                raise UserValueError("api.follow.invalidReleaseAction")
        return {"ok": True}

    def update_person(self, db, action, person, actor):
        row = db.execute("SELECT actor FROM people WHERE id=? AND active", (person,)).fetchone()
        if not row:
            raise UserValueError("api.follow.invalidReleaseAction")
        if action == "toggle":
            db.execute("UPDATE people SET paused=NOT paused WHERE id=?", (person,))
            db.execute("DELETE FROM queue WHERE person=?", (person,))
        else:
            if (not isinstance(actor, str) or not re.fullmatch("[A-Za-z0-9]+", actor)
                    or self.job.thread and self.job.thread.is_alive()):
                raise UserValueError("api.follow.invalidReleaseAction")
            if actor != row["actor"]:
                db.execute("DELETE FROM credit WHERE person=?", (person,))
                db.execute("UPDATE people SET actor=?,checked=0,error='',history_page=2,ltx_page=2 WHERE id=?",
                           (actor, person))
                if db.execute("DELETE FROM queue WHERE person=?", (person,)).rowcount:
                    db.execute("INSERT INTO queue VALUES(?,?,1,1)", (person, RECENT))
                self.refresh_library(db)


def q_releases(contract, args):
    return contract.release_feed.read(args)


def w_releases(contract, body):
    return contract.release_feed.control(body)
