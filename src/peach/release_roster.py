"""按独立馆藏作品和演员证据确定新作跟踪范围。"""
import json

from .genre_taxonomy import SOLO_CAST_TAGS
from .catalog_rules import release_code_from_filename, release_identity
from .user_messages import UserValueError


def prepare(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS roster_rule(
            id INTEGER PRIMARY KEY, enabled INTEGER, minimum INTEGER, mode TEXT);
        INSERT OR IGNORE INTO roster_rule VALUES(1,1,3,'one');
        CREATE TABLE IF NOT EXISTS roster_choice(person INTEGER PRIMARY KEY, choice TEXT);
        CREATE TABLE IF NOT EXISTS roster_stats(
            person INTEGER PRIMARY KEY, total INTEGER, solo INTEGER, shared INTEGER, latest TEXT, aliases TEXT);
    """)


def policy(db):
    row = db.execute("SELECT * FROM roster_rule WHERE id=1").fetchone()
    return dict(enabled=bool(row["enabled"]), minimum=row["minimum"], mode=row["mode"])


def refresh(contract, db, people, video_work_key):
    """不以近期日历为统计范围。同一作品跨版本合并出演者，共演证据优先。"""
    aliases, works = {}, {}
    with contract.read_connection() as conn:
        for person, name in conn.execute("SELECT entity_id,alias FROM entity_alias"):
            aliases.setdefault(person, []).append(name)
        for old, new in conn.execute("SELECT old_id,target_id FROM entity_redirect"):
            db.execute("""INSERT OR IGNORE INTO roster_choice SELECT ?,choice FROM roster_choice
                          WHERE person=?""", (new, old))
            if old != new:
                db.execute("DELETE FROM roster_choice WHERE person=?", (old,))
        group = video_work_key(contract, conn)
        rows = conn.execute(f"""SELECT a.id,a.code,a.name,a.first_seen,ae.entity_id,ae.source,ae.role,{group},
            EXISTS(SELECT 1 FROM asset_tag t WHERE t.asset_id=a.id
                AND t.tag IN (SELECT value FROM json_each(?))) AS solo
            FROM asset a JOIN asset_entity ae ON ae.asset_id=a.id
            WHERE a.medium='video' AND a.disposal IS NULL AND a.location!='online'
            AND ae.role IN ('performer','creator')""", (json.dumps(SOLO_CAST_TAGS),))
        for _, code, name, date, person, source, role, fallback, marked in rows:
            key = release_identity(code or release_code_from_filename(name or '')) or fallback
            cast, evidence = works.setdefault((key, role), (set(), {}))
            cast.add(person)
            confirmed = marked or source in ('javinizer:dmm:performer', 'javinizer:r18dev:performer',
                                              'javinizer:javdb:performer')
            previous, last = evidence.get(person, (False, ''))
            evidence[person] = (previous or confirmed, max(date or '', last))
    known = {(r[0], r[1]) for r in db.execute("""SELECT person,key FROM credit JOIN works USING(key)
        WHERE remote AND json_extract(payload,'$.solo')=1""")}
    totals = {person: [0, 0, 0, ''] for person in people}
    for (key, _), (cast, evidence) in works.items():
        for person in cast.intersection(people):
            confirmed, last = evidence[person]
            stats = totals[person]
            stats[0] += 1
            stats[1] += int(len(cast) == 1 and (confirmed or (person, key) in known))
            stats[2] += int(len(cast) > 1)
            stats[3] = max(stats[3], last)
    db.execute("DELETE FROM roster_stats")
    db.executemany("INSERT INTO roster_stats VALUES(?,?,?,?,?,?)",
                   ((p, *stats, json.dumps(aliases.get(p, []))) for p, stats in totals.items()))
    apply(db)


def apply(db):
    rule = policy(db)
    db.execute("""UPDATE people SET active=id IN (
        SELECT s.person FROM roster_stats s LEFT JOIN roster_choice c ON c.person=s.person
        WHERE c.choice='always' OR (c.choice IS NULL AND :enabled
        AND CASE WHEN :mode='solo' THEN solo ELSE total END >= :minimum
        AND (:mode!='one' OR solo>0)))""", rule)
    db.execute("DELETE FROM queue WHERE person IN (SELECT id FROM people WHERE NOT active OR paused)")
    db.execute("""UPDATE sync SET state='complete' WHERE state IN ('auth','paused','unavailable','failed','waiting')
                  AND NOT EXISTS(SELECT 1 FROM queue)""")
    db.execute("UPDATE sync SET reset=revision+1,revision=revision+1")


def manage(db, contract, args):
    ids = set()
    if args.get("asset", "").isdecimal():
        with contract.read_connection() as conn:
            ids.update(r[0] for r in conn.execute("""SELECT entity_id FROM asset_entity WHERE asset_id=?
                AND role IN ('performer','creator')""", (args["asset"],)))
    if args.get("code"):
        ids.update(r[0] for r in db.execute("SELECT person FROM credit WHERE key=?",
                                           (release_identity(args["code"]),)))
    if args.get("person", "").isdecimal() and len(args["person"]) <= 19:
        ids.add(int(args["person"]))
    if args.get("names"):
        names = args["names"].split("\n")
        for row in db.execute("""SELECT min(id) FROM (
                SELECT id,name FROM people JOIN roster_stats ON person=id
                UNION SELECT person,value FROM roster_stats,json_each(aliases))
                WHERE name IN (SELECT value FROM json_each(?)) GROUP BY name HAVING count(*)=1""",
                              (json.dumps(names),)):
            ids.add(row[0])
    limited = args.get("roster") == "cast"
    people = [dict(row, aliases=json.loads(row["aliases"])) for row in db.execute("""
        SELECT p.id,p.name,p.active,p.paused,p.checked,p.error,s.total,s.solo,s.shared,s.latest,s.aliases,
               coalesce(c.choice,'auto') choice FROM roster_stats s JOIN people p ON p.id=s.person
               LEFT JOIN roster_choice c ON c.person=p.id WHERE NOT ? OR s.person IN (SELECT value FROM json_each(?))
               ORDER BY s.total DESC,p.name""", (limited, json.dumps(list(ids))))]
    return dict(rule=policy(db), people=people)


def change(db, body):
    if body["action"] == "roster_rule":
        enabled, n, mode = (body.get(k) for k in ("enabled", "minimum", "mode"))
        if type(enabled) is not bool or type(n) is not int or not 1 <= n < 2**63 or mode not in ("all", "one", "solo"):
            raise UserValueError("api.follow.invalidReleaseAction")
        db.execute("UPDATE roster_rule SET enabled=?,minimum=?,mode=?", (enabled, n, mode))
    else:
        changes = body.get("changes")
        if not isinstance(changes, list) or not changes:
            raise UserValueError("api.follow.invalidReleaseAction")
        for item in changes:
            if not isinstance(item, dict) or type(item.get("id")) is not int or not 0 < item["id"] < 2**63 \
                    or item.get("choice") not in (
                    "always", "ignore", "auto"):
                raise UserValueError("api.follow.invalidReleaseAction")
            person = item["id"]
            if not db.execute("SELECT 1 FROM roster_stats WHERE person=?", (person,)).fetchone():
                raise UserValueError("api.follow.invalidReleaseAction")
            if item["choice"] == "auto":
                db.execute("DELETE FROM roster_choice WHERE person=?", (person,))
            else:
                db.execute("INSERT OR REPLACE INTO roster_choice VALUES(?,?)", (person, item["choice"]))
    apply(db)
    return {"ok": True}
