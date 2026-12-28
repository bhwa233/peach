"""关注页的艺人核对。候选信息和人工确认的关联分开保存。"""
from __future__ import annotations

import json
import re
import time
from urllib.parse import quote

from . import entry_links, feeds, javdb
from .catalog_rules import release_code_from_text, release_identity
from .scraping_access import with_account
from .sources.javdb import page_reader
from .user_messages import UserValueError


def identity(contract, person):
    with contract.read_connection() as conn:
        row = conn.execute("SELECT canonical_name FROM entity WHERE id=?", (person,)).fetchone()
        if not row:
            raise UserValueError("api.follow.invalidReleaseAction")
        aliases = [r[0] for r in conn.execute(
            "SELECT DISTINCT alias FROM entity_alias WHERE entity_id=? ORDER BY alias LIMIT 32", (person,))]
        refs = [dict(r) for r in conn.execute(
            "SELECT provider,external_kind,external_id,metadata_json FROM entity_external_ref WHERE entity_id=?", (person,))]
        codes = {release_identity(r[0]) for r in conn.execute("""SELECT DISTINCT a.code FROM asset a
            JOIN asset_entity ae ON ae.asset_id=a.id WHERE ae.entity_id=? AND a.disposal IS NULL
            AND a.medium='video' AND a.code!=''""", (person,))}
    return list(dict.fromkeys([row[0], *aliases])), entry_links.provider_ids(refs).get("javdb", []), codes


def store(db, person, candidates):
    rows = [dict(id=c["id"], names=c["names"][:8], record=c.get("record", ""),
                 overlap=c.get("overlap", []), inspected=bool(c.get("inspected")))
            for c in candidates if re.fullmatch("[a-zA-Z0-9]{1,64}", c["id"])]
    db.execute("INSERT OR REPLACE INTO actor_suggestions VALUES(?,?,?)",
               (person, json.dumps(rows[:12]), time.time()))


def suggestions(contract, db, person):
    local = db.execute("SELECT name,actor FROM people WHERE id=? AND active", (person,)).fetchone()
    if not local:
        raise UserValueError("api.follow.invalidReleaseAction")
    names, refs, codes = identity(contract, person)
    names = list(dict.fromkeys([local["name"], *names]))
    wanted = {javdb.name_key(name) for name in names}
    cached = db.execute("SELECT * FROM actor_suggestions WHERE person=?", (person,)).fetchone()
    cards = {r["id"]: r for r in json.loads(cached["candidates"])} if cached else {}
    for actor in [*refs, local["actor"]]:
        if actor and re.fullmatch("[a-zA-Z0-9]{1,64}", actor):
            cards.setdefault(actor, dict(id=actor, names=names[:1], record="", inspected=False, overlap=[]))
    for card in cards.values():
        card["linked"] = card["id"] in refs
        card["exact"] = any(javdb.name_key(name) in wanted for name in card["names"])
        card["overlap"] = [code for code in card["overlap"] if release_identity(code) in codes]
        card["other"] = [r[0] for r in db.execute(
            "SELECT name FROM people WHERE actor=? AND id!=? AND active LIMIT 3", (card["id"], person))]
    return dict(names=names, actor=local["actor"], local_count=len(codes),
                fetched=cached["fetched_at"] if cached else 0,
                candidates=sorted(cards.values(), key=lambda r: (r["linked"], len(r["overlap"]), r["exact"]),
                                  reverse=True))


def search(contract, person, query, actor):
    names, _, codes = identity(contract, person)
    query = query or names[0]
    if not isinstance(query, str) or not query.strip() or len(query) > 100:
        raise UserValueError("api.follow.invalidReleaseAction")
    if actor and (not isinstance(actor, str) or not re.fullmatch("[a-zA-Z0-9]{1,64}", actor)):
        raise UserValueError("api.follow.invalidReleaseAction")
    with with_account(), page_reader(contract.follow_secrets_root) as read:
        if not actor:
            return javdb.search_cards(read("/search?f=actor&q=" + quote(query.strip(), safe="")))[:12]
        path = "/actors/" + actor
        page = read(path)
        identity_on_page = javdb.actor_id(page)
        if identity_on_page and identity_on_page != actor:
            raise UserValueError("errors.javdbPublic.identityMismatch")
        parsed = feeds.parse_javdb_actor(page, javdb.BASE.rstrip("/") + path)
        if parsed is None:
            raise UserValueError("errors.javdbPublic.unrecognizedFormat")
        items = [release_code_from_text(r.title) for r in parsed.entries]
        return [dict(id=actor, names=javdb.all_names(page)[:8], inspected=True,
                     overlap=[code for code in items if code and release_identity(code) in codes][:8])]
