"""关注页的检查预算和断点。所有时间写入本地新作索引，重启后继续使用。"""
from __future__ import annotations

import time
from datetime import datetime, timedelta

from .scraping_access import paused_until
from .sources.dmm import JST
from .user_messages import UserValueError

DAY = 86400
BATCH_PAUSE = 15 * 60
BUDGETS = (48, 96, 144)
BATCHES = (6, 12, 24)
TICK_MINUTES = 5


def prepare(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS pacing(
            id INTEGER PRIMARY KEY, daily_limit INTEGER, batch_limit INTEGER, used INTEGER,
            burst INTEGER, reset_at REAL, resume_at REAL, reason TEXT, last_run REAL);
        INSERT OR IGNORE INTO pacing VALUES(1,96,24,0,0,0,0,'',0);
        CREATE TABLE IF NOT EXISTS performer_checks(
            person INTEGER PRIMARY KEY, recent_at REAL DEFAULT 0, has_recent INTEGER DEFAULT 0,
            ltx_at REAL DEFAULT 0, failed_at REAL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS actor_suggestions(
            person INTEGER PRIMARY KEY, candidates TEXT NOT NULL, fetched_at REAL NOT NULL);
    """)


def gate(db, root, *, now=None):
    now = time.time() if now is None else now
    row = dict(db.execute("SELECT * FROM pacing WHERE id=1").fetchone())
    if now >= row["reset_at"]:
        tomorrow = datetime.fromtimestamp(now, JST).date() + timedelta(days=1)
        row.update(used=0, burst=0, reset_at=datetime.combine(tomorrow, datetime.min.time(), JST).timestamp())
    if row["resume_at"] <= now:
        if row["reason"]:
            row["burst"] = 0
        row.update(resume_at=0, reason="")
    if row["used"] >= row["daily_limit"] and row["reset_at"] > row["resume_at"]:
        row.update(reason="budget", resume_at=row["reset_at"])
    if row["burst"] >= row["batch_limit"] and not row["resume_at"]:
        row.update(reason="batch", resume_at=now + BATCH_PAUSE)
    until = paused_until(root, "javdb")
    if until > now and until >= row["resume_at"]:
        row.update(reason="cooldown", resume_at=until)
    return row


def save(db, row):
    db.execute("""UPDATE pacing SET used=:used,burst=:burst,reset_at=:reset_at,resume_at=:resume_at,
                  reason=:reason WHERE id=1""", row)


def charge(db, root, units=1):
    """只为马上要检查的目录页留额度。需要先搜索艺人时，连同搜索页一起计入。"""
    row = gate(db, root)
    if not row["reason"] and row["used"] + units > row["daily_limit"]:
        row.update(reason="budget", resume_at=row["reset_at"])
    if not row["reason"] and row["burst"] + units > row["batch_limit"]:
        row.update(reason="batch", resume_at=time.time() + BATCH_PAUSE)
    if not row["reason"]:
        row.update(used=row["used"] + units, burst=row["burst"] + units)
        if row["burst"] >= row["batch_limit"]:
            row.update(reason="batch", resume_at=time.time() + BATCH_PAUSE)
        save(db, row)
        return ""
    save(db, row)
    return row["reason"]


def defer(db, root, reason="network", delay=BATCH_PAUSE):
    row = gate(db, root)
    if not row["reason"]:
        row.update(reason=reason, resume_at=time.time() + delay)
    save(db, row)


def configure(db, body):
    daily, batch = body.get("daily"), body.get("batch")
    if type(daily) is not int or type(batch) is not int or daily not in BUDGETS or batch not in BATCHES:
        raise UserValueError("api.follow.invalidReleaseAction")
    db.execute("""UPDATE pacing SET daily_limit=?,batch_limit=? WHERE id=1""", (daily, batch))
    db.execute("""UPDATE pacing SET reason='batch',resume_at=? WHERE reason='' AND burst>=batch_limit""",
               (time.time() + BATCH_PAUSE,))
    db.execute("""UPDATE pacing SET reason='',resume_at=0 WHERE reason='budget' AND used<daily_limit""")


def next_check(row, now, interval):
    if not interval:
        return 0
    return max(row["resume_at"], row["last_run"] + interval * 60, now)


def record(db, person, phase, page, has_items, now):
    if phase == 0:
        db.execute("""INSERT INTO performer_checks(person,recent_at,has_recent) VALUES(?,?,?)
            ON CONFLICT(person) DO UPDATE SET recent_at=excluded.recent_at, failed_at=0,
            has_recent=CASE WHEN ?=1 THEN excluded.has_recent ELSE max(has_recent,excluded.has_recent) END""",
                   (person, now, bool(has_items), page))
    elif phase == 4:
        db.execute("""INSERT INTO performer_checks(person,ltx_at) VALUES(?,?)
            ON CONFLICT(person) DO UPDATE SET ltx_at=excluded.ltx_at""", (person, now))


def enqueue_recent(db, person, automatic, now, retry=False):
    # 间隔由现有调度器控制。最近没有作品的艺人每周复查，手动检查不受此限制。
    db.execute("""INSERT OR IGNORE INTO queue
        SELECT p.id,0,1,0 FROM people p LEFT JOIN performer_checks t ON p.id=t.person
        WHERE p.active AND NOT p.paused AND (? IS NULL OR p.id=?)
        AND (NOT ? OR p.error!='')
        AND (NOT ? OR ((coalesce(t.has_recent,0) OR coalesce(t.recent_at,0) <= ?)
             AND coalesce(t.failed_at,0) <= ?))""",
               (person, person, retry, automatic, now - 7 * DAY, now - DAY))
    db.execute("UPDATE sync SET total=(SELECT count(DISTINCT person) FROM queue),started=?", (now,))
    if person is None and not retry:
        db.execute("UPDATE pacing SET last_run=?", (now,))


def prioritize_recent(db, policy):
    """跨日仍有标签积压时，腾出部分额度给近期活跃的艺人，避免两类工作互相堵塞。"""
    if db.execute("SELECT 1 FROM queue WHERE phase=0 LIMIT 1").fetchone():
        return
    now = time.time()
    db.execute("""INSERT INTO queue(person,phase,page,full)
        SELECT p.id,0,1,0 FROM people p LEFT JOIN performer_checks t ON t.person=p.id
        WHERE p.active AND NOT p.paused AND p.error='' AND p.id NOT IN (SELECT person FROM queue)
        AND (coalesce(t.has_recent,0) OR coalesce(t.recent_at,0)<=?)
        ORDER BY coalesce(t.recent_at,p.checked),p.id LIMIT ?""",
                       (now - 7 * DAY, policy["daily_limit"] // 4))
    db.execute("UPDATE sync SET total=max(total,(SELECT count(DISTINCT person) FROM queue)) WHERE id=1")
    db.execute("UPDATE pacing SET last_run=? WHERE id=1", (now,))


# 新作先行。同一页按上次成功检查的时间轮转，让预算中断时未检查的人排在前面。
NEXT_TASK = """SELECT p.*,q.phase,q.page FROM queue q JOIN people p ON q.person=p.id
    LEFT JOIN performer_checks t ON t.person=p.id
    ORDER BY q.phase,q.page,(p.checked=0),coalesce(t.recent_at,0),p.id LIMIT 1"""
