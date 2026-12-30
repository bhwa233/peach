"""新作动态。索引、阅读位置和逐页同步队列独立于馆藏账本。"""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
from contextlib import closing, contextmanager
from datetime import date, datetime, timedelta
from urllib.parse import urlencode

from . import release_roster, release_alerts, release_matches, release_policy, web_catalog, web_entity, web_jav_catalog, web_xunlei
from .catalog_rules import release_code_from_filename, release_identity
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


def _month_ago(today):
    day = date.fromisoformat(today)
    last = day.replace(day=1) - timedelta(days=1)
    return last.replace(day=min(day.day, last.day)).isoformat()


def _release_day(value):
    stamp = (value or "")[:10]
    try:
        return stamp if date.fromisoformat(stamp).isoformat() == stamp else ""
    except ValueError:
        return ""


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


# 阶段编号写入断点，保留普通列表、单体和 LTX 的既有编号。
RECENT, SOLO, LTX = 0, 3, 4
FILTERS = {SOLO: "s", LTX: "l"}
LIBRARY_TABLES = ("asset_catalog", "asset_tag", "asset_entity", "entity", "entity_classification", "entity_alias", "entity_redirect")
PENDING = ("paused", "auth", "unavailable", "failed", "waiting")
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
        self._availability = {}
        self.closing = False
        self.library_version = None
        self.schedule = FollowUpdateScheduler(
            contract.follow_state_root, self.automatic, available=available,
            job_id="peach-release-feed", filename="release-schedule.json",
            default=FollowScheduleConfig(True, 24 * 60), tick_minutes=release_policy.TICK_MINUTES)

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
                CREATE TABLE IF NOT EXISTS release_window(id INTEGER PRIMARY KEY, today TEXT, cutoff TEXT);
                CREATE VIEW IF NOT EXISTS visible_works AS
                    SELECT * FROM works WHERE substr(json_extract(payload,'$.date'),1,10)>=(SELECT cutoff FROM release_window)
                    AND date(substr(json_extract(payload,'$.date'),1,10),'+0 days')=substr(json_extract(payload,'$.date'),1,10);
            """)
            release_roster.prepare(db)
            release_policy.prepare(db)
            release_alerts.prepare(db)
            legacy = not db.execute("SELECT 1 FROM release_window").fetchone()
            self.refresh_library(db)
            if legacy:
                # 旧版正在补历史时升级，保留未检查的首页及仍有近期作品的筛选任务。
                removed = db.execute("""DELETE FROM queue WHERE phase NOT IN (?,?,?)
                    OR ((phase!=? OR page>1) AND person NOT IN
                        (SELECT person FROM credit JOIN visible_works USING(key) WHERE remote))
                    OR (phase=? AND page>1 AND person IN
                        (SELECT person FROM credit WHERE remote AND key NOT IN (SELECT key FROM visible_works)))
                    RETURNING person""", (RECENT, SOLO, LTX, RECENT, RECENT)).fetchall()
                db.executemany("""UPDATE people SET checked=? WHERE id=? AND NOT checked AND error=''
                                  AND id NOT IN (SELECT person FROM queue)""",
                               ((time.time(), person) for person in {r["person"] for r in removed}))
                db.execute("""UPDATE sync SET state='complete',finished=? WHERE state IN ('running','paused','auth','unavailable')
                              AND NOT EXISTS(SELECT 1 FROM queue)""", (time.time(),))
            db.execute("""UPDATE pacing SET last_run=(SELECT started FROM sync)
                          WHERE NOT last_run AND (SELECT started FROM sync)>0""")
            return db.execute("SELECT state FROM sync").fetchone()[0]

    @staticmethod
    def roll_window(db):
        today = _today()
        previous = db.execute("SELECT today,cutoff FROM release_window").fetchone()
        if previous and previous["today"] == today:
            return previous["cutoff"]
        cutoff = _month_ago(today)
        # 跨日时让已打开的页面移除刚过期的卡片，无需访问远端。
        expired = db.execute("""SELECT 1 FROM visible_works WHERE substr(json_extract(payload,'$.date'),1,10)<? LIMIT 1""",
                             (cutoff,)).fetchone()
        db.execute("INSERT OR REPLACE INTO release_window VALUES(1,?,?)", (today, cutoff))
        db.execute("""UPDATE sync SET revision=revision+1,
                      reset=CASE WHEN ? THEN revision+1 ELSE reset END""", (bool(expired),))
        if previous:
            db.execute("""UPDATE works SET version=(SELECT revision FROM sync) WHERE key IN
                          (SELECT key FROM visible_works WHERE substr(json_extract(payload,'$.date'),1,10)>?
                           AND substr(json_extract(payload,'$.date'),1,10)<=?)""", (previous["today"], today))
        return cutoff

    def refresh_library(self, db):
        revision = self.contract.ledger_revision(LIBRARY_TABLES)
        cutoff = self.roll_window(db)
        people = _roster(self.contract)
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
                date = _release_day(asset["release_date"])
                if date < cutoff:
                    continue
                row = dict(code=asset["code"], title=asset["title"], date=date, state=_state(date))
                db.execute("INSERT OR IGNORE INTO works VALUES(?,?,0,'[]',0,0)", (key, json.dumps(row)))
                db.execute("INSERT OR IGNORE INTO credit VALUES(?,?,0)", (person, key))
        db.execute("DELETE FROM works WHERE key NOT IN (SELECT key FROM credit)")
        release_roster.refresh(self.contract, db, people, web_catalog.video_work_key)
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
        if self.closing or not self.schedule.config.enabled:
            return {"idle": True}
        with self.lock, self.connect() as db:
            state = db.execute("SELECT state FROM sync").fetchone()[0]
            policy = release_policy.gate(db, self.contract.follow_secrets_root)
            if state in ("paused", "auth", "running", "failed") or policy["reason"]:
                return {"idle": True}
            due = policy["last_run"] + self.schedule.config.interval_minutes * 60 <= time.time()
            # 首轮积压的标签不能饿住主动订阅。每批开始时最多补查一项，优先复用已取得的资源。
            target = release_alerts.due_subscription(db, _today())
            pending = state in PENDING
            if pending and due:
                release_policy.prioritize_recent(db, policy)
        if target and (not due or pending):
            response = self.check_subscription(target["code"], automatic=True)
            if not pending:
                return response
        if not pending and not due:
            return {"idle": True}
        return self.launch(automatic=True)

    def launch(self, *, automatic=False, resume=False, person=None, initial=False, retry=False):
        with self.lock, self.connect() as db:
            state = db.execute("SELECT state FROM sync").fetchone()[0]
            if self.closing or (self.job.thread and self.job.thread.is_alive()):
                return {"busy": True}
            if (initial and state != "idle") or (automatic and state in ("paused", "auth")):
                return {"idle": True}
            if (person is not None or retry) and state in PENDING:
                raise UserValueError("api.follow.invalidReleaseAction")
            if resume and state not in (*PENDING, "running"):
                raise UserValueError("api.follow.invalidReleaseAction")
            gate = release_policy.gate(db, self.contract.follow_secrets_root)
            if gate["reason"]:
                if state == "running":
                    db.execute("UPDATE sync SET state='waiting',revision=revision+1")
                return {"deferred": True, "reason": gate["reason"], "resume_at": gate["resume_at"]}
            self.roll_window(db)
            db.execute("UPDATE sync SET state='running', revision=revision+1")
            if self.library_version != self.contract.ledger_revision(LIBRARY_TABLES):
                self.refresh_library(db)
            if not resume and state not in PENDING:
                if person is not None and not db.execute(
                        "SELECT 1 FROM people WHERE id=? AND active AND NOT paused", (person,)).fetchone():
                    raise UserValueError("api.follow.invalidReleaseAction")
                now = time.time()
                release_policy.enqueue_recent(db, person, automatic, now, retry)
                # 已知预告到发行日即更新，即使它已经离开最新页。
                for saved in db.execute("""SELECT w.*,min(q.person) AS person FROM visible_works w JOIN credit c ON c.key=w.key
                        JOIN queue q ON q.person=c.person WHERE c.remote AND json_extract(payload,'$.state')='upcoming'
                        AND substr(json_extract(payload,'$.date'),1,10)<=? GROUP BY w.key""", (_today(),)).fetchall():
                    _record(db, saved["person"], json.loads(saved["payload"]), False, now)
            db.commit()
            return self.job.start_result(lambda: self.run(state == "auth"))

    def session(self):
        with self.lock, self.connect() as db:
            if release_policy.charge(db, self.contract.follow_secrets_root):
                db.execute("UPDATE sync SET state='auth' WHERE state='running'")
                return False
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
            with self.lock, self.connect() as db:
                if db.execute("SELECT state FROM sync").fetchone()[0] != "running":
                    return
                if self.library_version != self.contract.ledger_revision(LIBRARY_TABLES):
                    self.refresh_library(db)
                task = db.execute(release_policy.NEXT_TASK).fetchone()
                if task is None:
                    db.execute("""UPDATE sync SET state='complete', finished=?, revision=revision+1
                                  WHERE state='running'""", (time.time(),))
                    return
                units = 1 if task["actor"] else 2
                blocked = release_policy.charge(db, self.contract.follow_secrets_root, units)
                if blocked:
                    db.execute("UPDATE sync SET state=?,revision=revision+1",
                               ("waiting" if blocked in ("budget", "batch") else "unavailable",))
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
                    db.execute("""INSERT INTO performer_checks(person,failed_at) VALUES(?,?)
                                  ON CONFLICT(person) DO UPDATE SET failed_at=excluded.failed_at""",
                               (task["id"], time.time()))
                    if error == "match" and getattr(exc, "actor_candidates", None):
                        release_matches.store(db, task["id"], exc.actor_candidates)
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
            if state == "unavailable":
                release_policy.defer(db, self.contract.follow_secrets_root)
            db.execute("UPDATE sync SET state=?,revision=revision+1 WHERE state='running'", (state,))

    def save_page(self, db, task, result):
        person, phase, page = task["id"], task["phase"], task["page"]
        now = time.time()
        cutoff = self.roll_window(db)
        dated = [(_release_day(item.get("date")), item) for item in result["items"]]
        items = [item for day, item in dated if day >= cutoff]
        # 各列表都按发行日期倒序。遇到早于边界的作品便停止翻页；全无日期也不向历史探查。
        more = (result["pages"] is None or page < result["pages"]) and not any(
            day and day < cutoff for day, _ in dated)
        known = {r["key"] for r in db.execute("""SELECT c.key FROM credit c JOIN visible_works w USING(key)
            WHERE person=? AND remote AND (?!=? OR json_extract(payload,'$.solo'))""", (person, phase, SOLO))}
        db.execute("UPDATE sync SET revision=revision+1")
        # 来源更正了已展示作品的日期时，旧客户端还可能持有原预告。仅修正既有记录，不导入整页旧作。
        if phase == RECENT:
            corrections = [(day, release_identity(item["code"])) for day, item in dated if day and day < cutoff]
            changed = db.executemany("""UPDATE works SET payload=json_set(payload,'$.date',?,'$.state','released')
                WHERE key=? AND EXISTS(SELECT 1 FROM visible_works v WHERE v.key=works.key)""", corrections)
            if changed.rowcount:
                db.execute("UPDATE sync SET reset=revision")
        keys = [_record(db, person, item, not task["checked"], now) for item in items]
        scan = not task["checked"] or not known.issuperset(keys)
        db.execute("UPDATE people SET actor=?,error='' WHERE id=?", (result["actor_id"], person))
        release_policy.record(db, person, phase, page, items, now)
        db.execute("DELETE FROM queue WHERE person=? AND phase=?", (person, phase))

        def enqueue(step, number):
            db.execute("INSERT OR IGNORE INTO queue VALUES(?,?,?,0)", (person, step, number))

        if phase == RECENT and items:
            last = db.execute("SELECT ltx_at FROM performer_checks WHERE person=?", (person,)).fetchone()
            resource_change = db.execute("""SELECT 1 FROM works WHERE version=(SELECT revision FROM sync)
                AND EXISTS(SELECT 1 FROM json_each(events) WHERE value IN ('has_magnet','cn','released')) LIMIT 1""").fetchone()
            if page == 1 and (scan or resource_change or not last or last[0] <= now - 7 * release_policy.DAY):
                enqueue(LTX, 1)
            if scan:
                enqueue(SOLO, 1)
        if items and more and scan:
            enqueue(phase, page + 1)
        if not db.execute("SELECT 1 FROM queue WHERE person=?", (person,)).fetchone():
            db.execute("UPDATE people SET checked=? WHERE id=?", (now, person))

    def status(self, db):
        sync = dict(db.execute("SELECT sync.*,cutoff FROM sync JOIN release_window USING(id)").fetchone())
        sync["remaining"] = db.execute("SELECT count(DISTINCT person) FROM queue").fetchone()[0]
        sync["unread"] = db.execute("""SELECT count(*) FROM visible_works WHERE unread AND key IN
            (SELECT key FROM credit JOIN people ON people.id=credit.person WHERE active)""").fetchone()[0]
        sync["errors"] = db.execute("SELECT count(*) FROM people WHERE active AND error!=''").fetchone()[0]
        sync["worker"] = bool(self.job.thread and self.job.thread.is_alive())
        sync["changed"] = db.execute("""SELECT count(*) FROM visible_works WHERE changed>0 AND changed>=?
            AND key IN (SELECT key FROM credit JOIN people ON people.id=credit.person WHERE active)""",
            (sync["started"],)).fetchone()[0]
        sync["interval"] = self.schedule.config.interval_minutes if self.schedule.config.enabled else 0
        policy = release_policy.gate(db, self.contract.follow_secrets_root)
        sync.update({k: policy[k] for k in ("daily_limit", "batch_limit", "used", "resume_at", "reason", "reset_at")})
        sync["next_check"] = release_policy.next_check(policy, time.time(), sync["interval"])
        sync["today"] = _today()
        sync["phases"] = {str(r[0]): r[1] for r in db.execute("SELECT phase,count(*) FROM queue GROUP BY phase")}
        current = db.execute(release_policy.NEXT_TASK).fetchone()
        sync["current"] = {k: current[k] for k in ("name", "phase", "page")} if current else None
        return sync

    def local_assets(self):
        # 同步期间每条增量都会投影入库状态；仅在资产变化后重读馆藏。
        ids = {}
        with self.contract.read_connection() as conn:
            for asset in conn.execute("""SELECT id,code,name,path,location,width,height,duration,size,vcodec,fps FROM asset
                    WHERE medium='video' AND disposal IS NULL AND location!='online'
                    ORDER BY first_seen DESC,id DESC"""):
                # 初次登记到元数据采集完成之间，与想要对账一样从文件名读取番号。
                code = asset["code"] or release_code_from_filename(asset["name"])
                if code:
                    ids.setdefault(release_identity(code), []).append(asset if asset["code"] else dict(asset, code=code))
        return ids

    def library_versions(self):
        return self.contract.cached_until_changed("release-assets", self.local_assets,
                                                  tables=("asset_catalog",), allow_stale=False)

    def choose_asset(self, copies, prefs=None):
        # 较新的记录可能已失联。只有多版本才需要在生成卡片时按播放端的授权路径检查，
        # 不缓存挂载状态；若全部失联，保留原首选记录，详情仍能显示缺失原因和资源同步入口。
        if len(copies) > 1:
            from .version_policy import media_rank, preference
            prefs = prefs or preference(self.contract)
            for asset in sorted(copies, key=lambda r: media_rank(dict(r), prefs), reverse=True):
                try:
                    self.filesystem.file_for(MediaAsset(asset["id"], asset["path"], None, asset["location"]))
                except MediaUnavailable:
                    continue
                return asset
        return copies[0]

    def missing_version(self, key, copies):
        # 仅在已有可用资源时检查失联，避免每一轮轮询都访问 NAS。
        now = time.monotonic()
        marker = tuple((a["id"], a["path"]) for a in copies)
        cached = self._availability.get(key)
        if cached and cached[0] == marker and now < cached[1]:
            return cached[2]
        for asset in copies:
            try:
                self.filesystem.file_for(MediaAsset(asset["id"], asset["path"], None, asset["location"]))
            except MediaUnavailable:
                continue
            missing = False
            break
        else:
            missing = True
        self._availability[key] = marker, now + 300, missing
        return missing

    def tracked(self, sub):
        from . import wants
        if sub["want_id"] is None:
            return True
        with self.contract.read_connection() as conn:
            want = wants.get(conn, sub["want_id"])
        return bool(want and want["state"] != wants.ACQUIRED and release_identity(want["code"]) == sub["key"])

    def check_subscription(self, code, *, automatic=False):
        from . import wants, web_wants
        from .wants_magnets import search_for
        key = release_identity(wants.parse_code(code)[0])
        with self.lock, self.connect() as db:
            sub = db.execute("SELECT * FROM subscriptions WHERE key=?", (key,)).fetchone()
            if not sub:
                if automatic:
                    return {"idle": True}
                raise UserValueError("api.follow.invalidReleaseAction")
            if not self.tracked(sub):
                release_alerts.observe(self, db, _today())
                return {"idle": True}
            if sub["day"] and sub["day"] > _today():
                return {"idle": True}
            if automatic and (sub["checked"] > time.time() - 86400 or sub["state"] == "matched"):
                return {"idle": True}
            if sub["checked"] > time.time() - 60:
                return {"busy": True}
            saved, _ = search_for(self.contract.follow_secrets_root).known_resources(sub["code"])
            metadata = not sub["day"] and sub["want_id"] is not None and json.loads(sub["criteria"])["release"]
            if metadata or not automatic or saved <= time.time() - 86400:
                if release_policy.charge(db, self.contract.follow_secrets_root):
                    return {"deferred": True}
                lookup = True
            else:
                lookup = False
            db.execute("UPDATE subscriptions SET checked=? WHERE key=?", (time.time(), key))
        if metadata:
            web_wants._scrape_one(self.contract, web_wants._provider(self.contract), sub["want_id"])
            self.contract.cache_bust()
            result = ("metadata", "", None)
        else:
            result = web_wants._search_one(self.contract, sub["code"], sub["day"] or None) if lookup else None
        with self.lock, self.connect() as db:
            if lookup and result and result[0] == "error" and result[2]:
                release_policy.defer(db, self.contract.follow_secrets_root, delay=result[2])
            self.roll_window(db)
            release_alerts.observe(self, db, _today())
            db.execute("UPDATE sync SET revision=revision+1")
        return {"ok": True, "outcome": result[0] if result else "cached" if not lookup else "busy"}

    def find_actors(self, person, body):
        actor = body.get("actor")
        with self.lock, self.connect() as db:
            current = release_matches.suggestions(self.contract, db, person)
            if release_policy.charge(db, self.contract.follow_secrets_root):
                return dict(current, deferred=True)
        try:
            found = release_matches.search(self.contract, person, body.get("query"), actor)
        except (SourceFailure, SourcePaused, OSError) as exc:
            with self.lock, self.connect() as db:
                release_policy.defer(db, self.contract.follow_secrets_root)
            raise UserValueError("api.feeds.javdbSearchFailed", {"error": type(exc).__name__}) from exc
        with self.lock, self.connect() as db:
            if actor:
                found += [row for row in current["candidates"] if row["id"] != actor]
            release_matches.store(db, person, found)
            return release_matches.suggestions(self.contract, db, person)

    def ingested(self, code, asset_id):
        if not self.available or not self.path.exists() or not code:
            return
        key = release_identity(code)
        with self.lock, self.connect() as db:
            release_alerts.notify(db, key, code, "ingested", {"asset": asset_id})
            db.execute("UPDATE sync SET revision=revision+1")
            self._availability.pop(key, None)

    def media_cards(self, args):
        if not re.fullmatch(r"[0-9]+(?:,[0-9]+)*", args["media"]):
            raise UserValueError("api.follow.invalidReleaseAction")
        ids = [int(value) for value in args["media"].split(",")]
        with self.contract.read_connection() as conn:
            media = [dict(row) for row in conn.execute(web_catalog.CATALOG_LIST_SELECT +
                "FROM asset a WHERE a.id IN (SELECT value FROM json_each(?)) AND a.disposal IS NULL",
                (json.dumps(ids),))]
        web_catalog.attach_catalog_list_fields(self.contract, media)
        return {"media": media}

    @staticmethod
    def mark_read(db, body):
        rows = body.get("rows")
        if not isinstance(rows, list) or type(body.get("unread")) is not bool or not all(
                isinstance(r, dict) and isinstance(r.get("key"), str) and type(r.get("changed")) in (int, float)
                for r in rows):
            raise UserValueError("api.follow.invalidReleaseAction")
        # 另一台设备还停留在旧页面时，不能把新到的动态一同标成已读。
        db.executemany("""UPDATE works SET unread=?,version=(SELECT revision FROM sync)
                          WHERE key=? AND changed=? AND EXISTS(SELECT 1 FROM visible_works v WHERE v.key=works.key)""",
                       ((body["unread"], r["key"], r["changed"]) for r in rows))

    def read(self, args):
        if not self.available or not self.path.exists():
            return {"state": "disabled", "unread": 0, "people": [], "items": [], "errors": 0}
        if args.get("media"):
            return self.media_cards(args)
        # 新入库演员即时出现在本地名册，网络请求只由同步队列发起。
        revision = self.contract.ledger_revision(LIBRARY_TABLES)
        if revision != self.library_version:
            with self.lock, self.connect() as db:
                if revision != self.library_version:
                    self.refresh_library(db)
        with self.lock, self.connect() as db:
            db.execute("BEGIN")
            self.roll_window(db)
            if args.get("roster"):
                return release_roster.manage(db, self.contract, args)
            result = self.status(db)
            if args.get("center"):
                return release_alerts.center(self, db, _today(), result)
            if args.get("matches"):
                if not args["matches"].isdecimal() or len(args["matches"]) > 18:
                    raise UserValueError("api.follow.invalidReleaseAction")
                return release_matches.suggestions(self.contract, db, int(args["matches"]))
            if args.get("summary"):
                return result
            if args.get("since") and not args["since"].isdecimal():
                raise UserValueError("api.follow.invalidReleaseAction")
            since = int(args.get("since") or 0)
            # 名册或本地归属变化时完整替换，否则轮询只下发发生变化的作品。
            result["partial"] = result["reset"] <= since <= result["revision"] and since > 0
            result["people"] = [dict(row, has_image=self.contract.has_entity_image("performer", row["id"]))
                for row in db.execute("""SELECT p.*,count(c.key) AS works FROM people p
                    LEFT JOIN credit c ON c.person=p.id AND c.key IN (SELECT key FROM visible_works)
                    WHERE active GROUP BY p.id ORDER BY name""")]
            works = db.execute("""SELECT w.*,json_group_array(c.person) FILTER (WHERE p.active) AS people,
                json_group_array(json_object('id',p.id,'name',p.name)) AS cast_refs FROM visible_works w
                JOIN credit c ON w.key=c.key JOIN people p ON p.id=c.person JOIN roster_stats s ON s.person=p.id
                WHERE w.version>? GROUP BY w.key HAVING max(p.active) ORDER BY w.key""", (since if result["partial"] else -1,)).fetchall()
        items = []
        ids = self.library_versions() if works else {}
        from .version_policy import preference
        prefs = preference(self.contract) if works else None
        for stored in works:
            work = json.loads(stored["payload"])
            if work.get("cover_source"):
                work["cover_url"] = "/cover-image?" + urlencode({"catalog": web_jav_catalog._COVER.dumps(work["cover_source"])})
            merged = {}
            web_xunlei._merge_online_works(merged, [work], {})
            item = merged[stored["key"]]
            item["cast_refs"] = json.loads(stored["cast_refs"])
            item.update(people=sorted(json.loads(stored["people"])), events=json.loads(stored["events"]),
                        changed=stored["changed"], unread=bool(stored["unread"]), solo=bool(work.get("solo")),
                        release_state=_state(work["date"][:10]), editions=[tag for tag in ("ltx", "cn") if work.get(tag)])
            # Keep source evidence separate from the editions of the local file.
            item["resource_editions"] = item["editions"]
            if not work.get("javdb_url") and not work.get("has_magnet"):
                item["has_magnet"] = None
            if stored["key"] in ids:
                asset = self.choose_asset(ids[stored["key"]], prefs)
                editions = web_xunlei.classify_video_editions(
                    asset["name"], asset["path"], asset["width"], asset["height"], asset["code"])
                item.update(asset_id=asset["id"], status="owned", name=asset["name"],
                            size=asset["size"] or 0, duration=asset["duration"] or 0,
                            resolution=web_xunlei._resolution_label(asset["width"], asset["height"], asset["vcodec"]),
                            editions=web_xunlei._merge_edition_tags(editions, item["editions"]))
            items.append(item)
        return dict(result, items=items)

    def save_preferences(self, action, body):
        with self.lock, self.connect() as db:
            if action == "subscribe":
                release_alerts.subscribe(self, db, body)
            elif action == "unsubscribe":
                release_alerts.unsubscribe(db, body.get("code"))
            elif action == "dismiss":
                release_alerts.dismiss(db, body)
            elif action == "preferences":
                release_alerts.configure(db, body)
            else:
                release_policy.configure(db, body)
            db.execute("UPDATE sync SET revision=revision+1")
        return {"ok": True}

    def control(self, body):
        action = body.get("action")
        if not self.available or not self.path.exists():
            raise UserValueError("errors.followScheduler.feedWriterOnly")
        if action in ("roster_rule", "roster_choice"):
            with self.lock, self.connect() as db:
                if self.library_version != self.contract.ledger_revision(LIBRARY_TABLES):
                    self.refresh_library(db)
                return release_roster.change(db, body)
        person = body.get("person")
        if isinstance(action, str) and action.startswith("version_"):
            from .replacement_jobs import command
            return command(self, body, _today())
        if action == "check_rule":
            return self.check_subscription(body.get("code"))
        if action == "suggest" and type(person) is int:
            return self.find_actors(person, body)
        if action in ("subscribe", "unsubscribe", "dismiss", "preferences", "limits"):
            return self.save_preferences(action, body)
        if action == "retry_errors":
            return self.launch(retry=True)
        if action in ("start", "resume", "initial"):
            if ((person is not None and type(person) is not int)
                    or (action in ("resume", "initial") and person is not None)):
                raise UserValueError("api.follow.invalidReleaseAction")
            return self.launch(resume=action == "resume", initial=action == "initial", person=person)
        if action == "schedule":
            interval = body.get("interval")
            if type(interval) is not int or interval not in (0, 360, 720, 1440):
                raise UserValueError("api.follow.invalidReleaseAction")
            return self.schedule.update(enabled=bool(interval), interval_minutes=interval or 1440)
        with self.lock, self.connect() as db:
            db.execute("UPDATE sync SET revision=revision+1")
            if action == "read":
                self.mark_read(db, body)
            elif action == "pause":
                db.execute("UPDATE sync SET state='paused' WHERE state IN ('running','waiting','unavailable')")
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
            if (not isinstance(actor, str) or not re.fullmatch("[A-Za-z0-9]{1,64}", actor)
                    or self.job.thread and self.job.thread.is_alive()):
                raise UserValueError("api.follow.invalidReleaseAction")
            if actor != row["actor"]:
                db.execute("DELETE FROM actor_suggestions WHERE person=?", (person,))
                db.execute("DELETE FROM performer_checks WHERE person=?", (person,))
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
