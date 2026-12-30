"""新作索引的边界在本机副本；请求使用演员目录的页级契约。"""
from __future__ import annotations

import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import Mock, patch

from peach import web_jav_catalog, web_release_feed as release_feed
from peach.media import FilesystemBackend
from peach.sources.base import FailureReason, SourceFailure
from peach.user_messages import UserValueError
from peach.web_router import dispatch_api_get, dispatch_api_post
from peach.web_state import WebContract
from support.ledger import fresh_ledger


URL = "/api/follow/releases"


def work(code, date="2026-12-10", **flags):
    return dict(code=code, title=code, date=date, javdb_url="https://javdb.com/v/" + code, **flags)


class FollowReleaseTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.filesystem = FilesystemBackend((root,), root / "snapshots")
        self.contract = WebContract(
            fresh_ledger(root), root / "snapshots", avatar_root=root / "avatars", poster_root=root / "posters",
            cover_root=root / "covers", follow_state_root=root / "state", follow_secrets_root=root / "secrets",
            follow_sources_root=root / "sources")
        with self.contract.write_transaction() as db:
            self.asset = db.execute("""INSERT INTO asset(location,path,name,size,mtime,medium,code,release_date)
                VALUES('local','sample','EXM-101-LTX.mp4',123,'2025-01-01','video','EXM-101','2026-12-01')""").lastrowid
        self.person = self.add_person("Alice")
        self.clock = self.enterContext(patch.object(release_feed, "_today", return_value="2026-12-27"))
        self.feed = self.contract.release_feed = release_feed.ReleaseFeed(self.contract, self.filesystem, True)
        self.addCleanup(self.feed.stop)
        self.feed.prepare()
        self.defaults = self.read(roster="1")
        self.send("roster_rule", enabled=True, minimum=1, mode="all")
        self.pages = {}
        self.original_catalog = web_jav_catalog.javdb_actor_catalog
        self.catalog = self.enterContext(patch.object(web_jav_catalog, "javdb_actor_catalog", side_effect=self.fetch))

    def test_default_rule_uses_distinct_lifetime_works_and_solo_evidence(self):
        self.assertEqual(self.defaults["rule"], dict(enabled=True, minimum=3, mode="one"))
        self.assertFalse(self.defaults["people"][0]["active"])
        self.send("roster_rule", **self.defaults["rule"])
        with self.contract.write_transaction() as db:
            for i, code in enumerate(("EXM-101", "EXM-102", "EXM-103")):
                asset = db.execute("""INSERT INTO asset(location,path,name,size,mtime,medium,code,release_date)
                    VALUES('local',?,?,123,'2020-01-01','video',?,'2020-01-01')""",
                    (str(i), code + ".mp4", code)).lastrowid
                db.execute("INSERT INTO asset_entity(asset_id,entity_id,role,source) VALUES(?,?,'performer','manual')",
                           (asset, self.person))
        person = self.read(roster="1")["people"][0]
        self.assertEqual((person["total"], person["solo"], person["active"]), (3, 0, 0))
        with self.contract.write_transaction() as db:
            db.execute("INSERT INTO asset_tag(asset_id,tag,source) VALUES(?,'単体作品','manual')", (asset,))
        person = self.read(roster="1")["people"][0]
        self.assertEqual((person["solo"], person["active"]), (1, 1))
        self.send("roster_rule", enabled=True, minimum=3, mode="solo")
        self.assertFalse(self.read()["people"])
        self.catalog.assert_not_called()

    def test_override_survives_restart_keeps_shared_work_and_prunes_queue(self):
        other = self.add_person("Bob")
        cast = self.read(roster="cast", asset=str(self.asset))["people"]
        self.assertEqual({p["id"] for p in cast}, {self.person, other})
        self.assertTrue(all(p["shared"] == 1 and not p["solo"] for p in cast))
        self.assertEqual(self.read(roster="cast", names="Bob")["people"][0]["id"], other)
        with self.feed.connect() as db:
            db.execute("INSERT INTO queue VALUES(?,0,1,0)", (self.person,))
        self.send("roster_choice", changes=[dict(id=self.person, choice="ignore"), dict(id=other, choice="always")])
        self.feed.prepare()
        data = self.read()
        self.assertEqual(data["remaining"], 0)
        self.assertEqual(data["items"][0]["people"], [other])
        self.assertEqual({p["id"] for p in data["items"][0]["cast_refs"]}, {self.person, other})
        self.send("roster_rule", enabled=False, minimum=1, mode="all")
        self.assertEqual([p["id"] for p in self.read()["people"]], [other])
        self.send("roster_choice", changes=[dict(id=p["id"], choice="auto") for p in cast])
        self.assertFalse(self.read()["people"])
        self.send("roster_rule", enabled=True, minimum=1, mode="all")
        self.assertEqual(len(self.read()["people"]), 2)
        self.catalog.assert_not_called()

    def test_version_preference_and_loss_warning(self):
        from peach import release_alerts as alerts, version_policy as vp
        versions = [alerts.resource(dict(name="EXM-101-" + suffix + ".mp4", resolution=1080), "EXM-101")
                    for suffix in ("LTX-UC", "LTX", "UC", "C", "original")]
        self.assertEqual(sorted(versions[::-1], key=lambda r: vp.rank(r, vp.DEFAULT), reverse=True), versions)
        local = dict(versions[-2], id=1, height=2160)
        choice = vp.compare([local], [versions[1]], None)
        self.assertEqual(set(choice["risks"]), {"cn", "quality"})
        self.assertFalse(vp.compare([versions[1]], [versions[-1]], None))
        self.assertFalse(vp.compare([local], [versions[1]], None, rules=[("all", "")]))
        prefs = dict(vp.DEFAULT, order=["cn", "ltx", "uc", "original"])
        self.send("version_options", options=prefs)
        self.assertEqual(self.read(center="1")["versions"], prefs)
        self.assertIsNone(vp.compare([local], [versions[1]], None, prefs=prefs))

    def version_fixture(self):
        from peach import web_xunlei as nas
        from peach.downloads_xunlei import XunleiConfig, PathMapping
        from peach.wants_magnets import search_for
        root = self.contract.follow_state_root.parent
        source = root / "EXM-101.mp4"
        source.write_bytes(b"a" * 123)
        target = root / "EXM-101-LTX-1080p.mp4"
        with self.contract.write_transaction() as db:
            db.execute("UPDATE asset SET name=?,path=?,height=720,duration=100,rating=5 WHERE id=?",
                       (source.name, str(source), self.asset))
        magnet = dict(name=target.name, resolution=1080, size=234, protocol="magnet",
                      uri="magnet:?xt=urn:btih:" + "1"*40, info_hash="1"*40)
        searcher = search_for(self.contract.follow_secrets_root)
        self.enterContext(patch.object(searcher, "cached_codes", return_value=["EXM-101"]))
        self.enterContext(patch.object(searcher, "known_resources", return_value=(123, [magnet])))
        cfg = XunleiConfig(address="http://example.invalid", download_dir="/media",
                           path_mappings=(PathMapping("/media", str(root)),))
        client = Mock()
        client.list_tasks.return_value = []
        client.resolve_url.return_value = dict(ok=True, name=target.name, file_size=234, file_count=1)
        client.create_task.return_value = {"id": "one"}
        self.enterContext(patch.object(nas, "_build_client", return_value=(cfg, client)))
        self.enterContext(patch.object(nas, "load_xunlei_config", return_value=cfg))
        self.enterContext(patch.object(nas, "_state_root", return_value=root))
        upgrade, = self.read(center="1")["upgrades"]
        client.create_task.assert_not_called()
        request = dict(code="EXM-101", token=upgrade["candidate"]["token"], candidate=upgrade["candidate"],
                       local=upgrade["local"], risks=upgrade["risks"], policy="trash")
        return client, source, target, request

    def test_replace_requires_exact_confirmation_and_can_ignore(self):
        client, source, _, request = self.version_fixture()
        self.assertEqual(self.send("version_start", **dict(request, token="stale"))["outcome"], "review")
        self.send("version_ignore", rule="resource", **request)
        self.assertFalse(self.read(center="1")["upgrades"])
        client.create_task.assert_not_called()
        self.assertTrue(source.is_file())

    def test_confirm_replace_restarts_verifies_and_restores(self):
        from peach import web_xunlei as nas
        from peach import replacement_landing as landing
        client, source, target, request = self.version_fixture()
        self.assertEqual(self.send("version_start", **request)["outcome"], "submitted")
        self.assertEqual(self.send("version_start", **request)["outcome"], "duplicate")
        self.assertEqual(client.create_task.call_count, 1)
        target.write_bytes(b"x" * 234)
        client.list_tasks.return_value = [dict(id="one", status="completed", name=target.name,
            file_size=234, local_path=str(target), info_hash="1"*40, progress=100)]

        def ingest(contract, path):
            with contract.write_transaction() as db:
                db.execute("""INSERT INTO asset(location,path,name,size,mtime,medium,code,duration,height)
                    VALUES('local',?,?,234,'2025-01-01','video','EXM-101',100,1080)""", (path, target.name))
            return {"ingested": 1}

        self.contract.header_repairs = Mock()
        self.enterContext(patch.object(landing, "decodes", return_value=True))
        from peach.subtitle_memory import SubtitleMemory
        memory = self.contract.follow_state_root / "player-subtitles"
        SubtitleMemory(memory, f"item:{self.asset}").patch({"position": {"seconds": 25, "updated_at": 1234}})

        def poll():
            return nas.XunleiAutoIngestWatcher(self.contract).poll_once()
        with patch.object(nas, "_ingest_local_target", side_effect=ingest), patch.object(
                landing.media_probe, "probe_file", return_value=(30, 1920, 1080, "h264", 30, None)) as probe:
            poll()
            self.assertEqual(self.read(center="1")["replacements"][0]["state"], "checking")
            poll()
            job = self.read(center="1")["replacements"][0]
            self.assertEqual(job["state"], "failed", job)
            self.assertTrue(source.is_file())
            self.send("version_job", id=job["id"], operation="retry")
            probe.return_value = (100, 1920, 1080, "h264", 30, None)
            update = landing.vp.update

            def interrupted(db, job, state, data, progress=None):
                if state == "done":
                    raise InterruptedError()
                update(db, job, state, data, progress)

            with patch.object(landing.vp, "update", side_effect=interrupted), self.assertRaises(InterruptedError):
                poll()
            client.list_tasks.return_value = []
            with patch.object(self.contract.release_feed, "ingested", side_effect=OSError("offline")), self.assertLogs(
                    landing.__name__, level="ERROR"):
                poll()
            job = self.read(center="1")["replacements"][0]
            self.assertEqual(job["state"], "done", job)
            self.assertEqual(SubtitleMemory(memory, f"item:{job['asset']}").read()["position"]["seconds"], 25)
            with self.contract.read_connection() as db:
                self.assertEqual(db.execute("SELECT disposal FROM asset WHERE id=?", (self.asset,)).fetchone()[0], "trash")
                self.assertEqual(db.execute("SELECT rating FROM asset WHERE id=?", (job["asset"],)).fetchone()[0], 5)
            self.send("version_job", id=job["id"], operation="restore")
            with self.contract.read_connection() as db:
                self.assertIsNone(db.execute("SELECT disposal FROM asset WHERE id=?", (self.asset,)).fetchone()[0])
            self.assertTrue(source.is_file())
            self.assertTrue(target.is_file())

    def add_person(self, name):
        with self.contract.write_transaction() as db:
            person = db.execute("""INSERT INTO entity(kind,canonical_name,normalized_name,created_at,updated_at)
                VALUES('performer',?,?,'2026-01-01','2026-01-01')""", (name, name.lower())).lastrowid
            db.execute("INSERT INTO asset_entity(asset_id,entity_id,role,source) VALUES(?,?,'performer','manual')",
                       (self.asset, person))
        return person

    def fetch(self, contract, name, page, filters, *, actor_id):
        pages = self.pages.get((name, filters), [[]])
        return {"actor_id": actor_id or name + "1", "items": pages[page - 1], "pages": len(pages)}

    def read(self, **args):
        return dispatch_api_get(self.contract, URL, args)

    def send(self, action, **fields):
        return dispatch_api_post(self.contract, URL, dict(action=action, **fields))

    def sync(self, action="start", **fields):
        self.send(action, **fields)
        self.feed.job.thread.join()
        self.assertEqual(self.feed.job.snapshot()["status"], "complete")
        return self.read()

    def test_local_release_and_new_performers_share_one_work_and_one_read_position(self):
        with patch.object(self.filesystem, "file_for") as probe:
            initial = self.read()
            probe.assert_not_called()
        self.assertEqual((initial["interval"], initial["unread"], len(initial["items"])), (1440, 0, 1))
        self.assertEqual(initial["items"][0]["asset_id"], self.asset)
        self.assertIn("ltx", initial["items"][0]["editions"])
        self.assertEqual(initial["items"][0]["resource_editions"], [])
        self.assertIsNone(initial["items"][0]["has_magnet"])
        self.assertEqual(self.read(media=str(self.asset))["media"][0]["code"], "EXM-101")
        self.pages["Alice", ""] = [[work("EXM-102")]]
        self.assertEqual(self.sync("initial")["unread"], 0)
        second = self.add_person("Bob")
        self.pages["Bob", ""] = self.pages["Alice", ""] = [[work("EXM-103"), work("EXM-102")]]
        current = self.sync()
        self.assertEqual((len(current["items"]), current["unread"]), (3, 1))
        new, = [item for item in current["items"] if item["unread"]]
        self.assertEqual(new["people"], [self.person, second])
        self.assertEqual(new["events"], ["new"])
        self.send("read", rows=[new], unread=False)
        delta = self.read(since=str(current["revision"]))
        self.assertTrue(delta["partial"])
        self.assertEqual([row["key"] for row in delta["items"]], [new["key"]])
        self.assertEqual(self.read(summary="1")["unread"], 0)
        self.send("read", rows=[new], unread=True)
        other = release_feed.ReleaseFeed(self.contract, self.filesystem, True)
        self.assertEqual(other.read({"summary": "1"})["unread"], 1)

    def test_duplicate_work_prefers_playable_file_and_keeps_one_card_when_all_are_missing(self):
        root = self.contract.db_path.parent
        old = root / "EXM-101-LTX.mp4"
        latest = root / "EXM-101.mp4"
        old.write_bytes(b"available")
        with self.contract.write_transaction() as db:
            db.execute("UPDATE asset SET path=?, first_seen='2026-01-01' WHERE id=?", (str(old), self.asset))
            other = db.execute("""INSERT INTO asset(location,path,name,size,mtime,first_seen,medium,code)
                VALUES('local',?,'EXM-101.mp4',123,'2026-02-01','2026-02-01','video','EXM-101')""",
                (str(latest),)).lastrowid
            db.execute("INSERT INTO asset_entity(asset_id,entity_id,role,source) VALUES(?,?,'performer','manual')",
                       (other, self.person))
        row, = self.read()["items"]
        self.assertEqual(row["asset_id"], self.asset)
        self.assertIn("ltx", row["editions"])
        latest.write_bytes(b"back online")
        # 两个版本都可播放时遵从用户的版本偏好，显式优先原版时再切回新文件。
        row, = self.read()["items"]
        self.assertEqual(row["asset_id"], self.asset)
        from peach.version_policy import DEFAULT
        self.send("version_options", options=dict(DEFAULT, order=["original", "ltx", "uc", "cn"]))
        row, = self.read()["items"]
        self.assertEqual(row["asset_id"], other)
        latest.unlink()
        old.unlink()
        row, = self.read()["items"]
        self.assertEqual(row["asset_id"], other)
        self.assertFalse(row["unread"])
        self.catalog.assert_not_called()

    def test_release_and_positive_only_resource_changes_do_not_repeat(self):
        self.pages["Alice", ""] = [[work("EXM-102", "2026-12-28")]]
        first = self.sync()
        self.sync()
        unchanged = self.read(since=str(first["revision"]))
        self.assertTrue(unchanged["partial"])
        self.assertEqual(unchanged["items"], [])
        self.clock.return_value = "2026-12-28"
        self.pages["Alice", ""] = [[work("EXM-103", "2026-12-30")]]
        rows = {r["code"]: r for r in self.sync()["items"]}
        delta = self.read(since=str(unchanged["revision"]))
        self.assertTrue(delta["partial"])
        self.assertEqual({item["code"] for item in delta["items"]}, {"EXM-102", "EXM-103"})
        self.assertEqual(rows["EXM-103"]["events"], ["preview"])
        self.assertEqual(rows["EXM-102"]["events"], ["released"])
        self.pages["Alice", ""] = [[work("EXM-102", "2026-12-28", has_magnet=True, cn=True)]]
        self.pages["Alice", "l"] = [[work("EXM-102", "2026-12-28", ltx=True)]]
        changed = self.sync()
        row = next(item for item in changed["items"] if item["code"] == "EXM-102")
        self.assertEqual(row["events"], ["released", "has_magnet", "cn", "ltx"])
        self.send("read", rows=list(rows.values()), unread=False)
        self.assertEqual(self.read(summary="1")["unread"], 1)
        self.send("read", rows=[row], unread=False)
        self.assertEqual(self.sync()["unread"], 0)

    def test_past_month_and_future_only_in_all_catalogs(self):
        self.add_person("Bob")
        self.pages["Alice", ""] = [[work("EXM-102", "2027-04-01"), work("EXM-103", "2026-11-27"),
                                    work("EXM-104", "2026-11-26"), work("EXM-105", "")], [work("EXM-106", "2022-04-01")]]
        self.pages["Alice", "s"] = [[work("EXM-103", "2026-11-27", solo=True), work("EXM-104", "2026-11-26")],
                                   [work("EXM-107", "2020-01-01")]]
        self.pages["Alice", "l"] = [[work("EXM-102", "2027-04-01", ltx=True), work("EXM-108", "2021-01-01")],
                                   [work("EXM-109", "2020-04-01")]]
        self.pages["Bob", ""] = [[work("EXM-110", "2025-11-20")], [work("EXM-111", "2025-10-01")]]
        result = self.sync()
        rows = {item["code"]: item for item in result["items"]}
        self.assertEqual(result["cutoff"], "2026-11-27")
        self.assertEqual(set(rows), {"EXM-101", "EXM-102", "EXM-103"})
        self.assertTrue(rows["EXM-103"]["solo"])
        self.assertIn("ltx", rows["EXM-102"]["editions"])
        self.assertEqual(rows["EXM-102"]["release_state"], "upcoming")
        self.assertEqual([p["works"] for p in result["people"]], [3, 1])
        self.assertEqual([c.args[1:] for c in self.catalog.call_args_list],
                         [("Alice", 1, ""), ("Bob", 1, ""), ("Alice", 1, "s"), ("Alice", 1, "l")])
        with self.feed.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM works").fetchone()[0], 3)
        self.catalog.reset_mock()
        self.assertEqual(self.sync()["unread"], 0)
        # 近期列表不变、标签刚检查过时，只查普通页面。
        self.assertEqual([c.args[2:] for c in self.catalog.call_args_list], [(1, ""), (1, "")])
        with self.assertRaises(UserValueError):
            self.send("history", person=self.person)

    def test_expiry_refreshes_open_tabs_counts_and_unread_without_fetching(self):
        self.pages["Alice", ""] = [[work("EXM-120", "2026-11-27")]]
        recent = self.sync()
        edge, = [r for r in recent["items"] if r["code"] == "EXM-120"]
        self.send("read", rows=[edge], unread=True)
        before = self.read()
        self.assertEqual(before["unread"], 1)
        self.catalog.reset_mock()
        self.clock.return_value = "2026-12-28"
        summary = self.read(summary="1")
        self.assertEqual((summary["cutoff"], summary["unread"], summary["changed"]), ("2026-11-28", 0, 0))
        after = self.read(since=str(before["revision"]))
        self.assertFalse(after["partial"])
        self.assertEqual([r["code"] for r in after["items"]], ["EXM-101"])
        self.assertEqual(after["people"][0]["works"], 1)
        self.assertEqual(self.read(since=str(after["revision"]))["items"], [])
        self.catalog.assert_not_called()

    def test_corrected_old_release_date_removes_a_cached_preview(self):
        self.pages["Alice", ""] = [[work("EXM-123", "2027-01-31")]]
        before = self.sync()
        self.pages["Alice", ""] = [[work("EXM-123", "2020-02-01")]]
        self.sync()
        page = self.read(since=str(before["revision"]))
        self.assertFalse(page["partial"])
        self.assertEqual([item["code"] for item in page["items"]], ["EXM-101"])

    def test_calendar_month_boundaries_and_undated_local_records(self):
        for day, cutoff in (("2027-01-31", "2026-12-31"), ("2028-03-31", "2028-02-29"),
                            ("2027-03-30", "2027-02-28")):
            self.assertEqual(release_feed._month_ago(day), cutoff)
        for stamp in ("2026-11-26", "", "2027-02-30", "unknown"):
            with self.contract.write_transaction() as db:
                db.execute("UPDATE asset SET release_date=? WHERE id=?", (stamp, self.asset))
            self.assertEqual(self.read()["items"], [])
        self.assertEqual(self.read(media=str(self.asset))["media"][0]["id"], self.asset)

    def test_upgrade_drops_history_jobs_and_keeps_unvisited_first_pages(self):
        bob = self.add_person("Bob")
        with self.feed.connect() as db:
            db.execute("DELETE FROM release_window")
            db.execute("UPDATE sync SET state='paused', total=2")
            db.executemany("INSERT INTO queue VALUES(?,?,?,1)", [(self.person, 1, 5), (self.person, 2, 3),
                           (self.person, 3, 2), (self.person, 4, 2), (bob, 0, 1)])
            release_feed._record(db, self.person, work("EXM-180", "2024-06-01"), True, 0)
        self.assertEqual(self.feed.prepare(), "paused")
        self.assertEqual(self.read()["remaining"], 1)
        self.assertEqual(self.sync("resume")["state"], "complete")
        self.assertEqual([c.args[1:] for c in self.catalog.call_args_list], [("Bob", 1, "")])

    def test_auth_is_paused_once_and_restarts_at_failed_page_across_restart(self):
        self.pages["Alice", ""] = [[work("EXM-102")], [work("EXM-103")]]
        failure = SourceFailure(FailureReason.AUTH_REQUIRED, "errors.javdb.loginRequired", status_code=401)
        self.catalog.side_effect = [self.fetch(self.contract, "Alice", 1, "", actor_id="Actor1"), failure]
        check = self.enterContext(patch.object(release_feed, "check_javdb_session",
            return_value={"results": [{"ok": False, "kind": "auth"}]}))
        result = self.sync()
        self.assertEqual((result["state"], result["remaining"], len(result["items"])), ("auth", 1, 2))
        self.assertEqual(result["errors"], 0)
        self.assertTrue(self.feed.automatic()["idle"])
        self.sync("resume")
        self.assertEqual((check.call_count, self.catalog.call_count), (2, 2))
        check.return_value = {"results": [{"ok": True}]}
        self.catalog.reset_mock()
        self.catalog.side_effect = self.fetch
        self.feed = self.contract.release_feed = release_feed.ReleaseFeed(self.contract, self.filesystem, True)
        self.addCleanup(self.feed.stop)
        self.assertEqual(self.feed.prepare(), "auth")
        self.assertEqual(self.sync("resume")["state"], "complete")
        self.assertEqual(self.catalog.call_args_list[0].args[2:], (2, ""))
        self.assertEqual(self.catalog.call_args_list[0].kwargs["actor_id"], "Actor1")

    def test_login_wall_with_valid_profile_and_match_failure_are_per_person(self):
        self.add_person("Bob")
        self.add_person("Carol")

        def partial(contract, name, page, filters, *, actor_id):
            if name == "Alice":
                raise SourceFailure(FailureReason.AUTH_REQUIRED, "errors.javdb.loginRequired")
            if name == "Bob":
                raise UserValueError("api.feeds.javdbActorMatch")
            return self.fetch(contract, name, page, filters, actor_id=actor_id)

        self.catalog.side_effect = partial
        with patch.object(release_feed, "check_javdb_session", return_value={"results": [{"ok": True}]}):
            result = self.sync()
        self.assertEqual(result["state"], "complete")
        self.assertEqual({p["name"]: p["error"] for p in result["people"]},
                         {"Alice": "access", "Bob": "match", "Carol": ""})
        self.send("bind", person=self.person, actor="Correct1")
        self.catalog.reset_mock()
        self.catalog.side_effect = self.fetch
        self.sync(person=self.person)
        self.assertEqual(self.catalog.call_args_list[0].kwargs["actor_id"], "Correct1")
        self.send("toggle", person=self.person)
        self.catalog.reset_mock()
        self.sync()
        self.assertFalse(any(c.args[1] == "Alice" for c in self.catalog.call_args_list))

    def test_pause_and_cancel_discard_inflight_response_but_keep_index(self):
        def pending(*args, **kwargs):
            self.send("pause")
            self.assertTrue(self.send("resume")["busy"])
            return self.fetch(*args, **kwargs)

        self.pages["Alice", ""] = [[work("EXM-104")]]
        self.catalog.side_effect = pending
        self.assertEqual(self.sync()["state"], "paused")
        self.assertEqual(len(self.read()["items"]), 1)
        self.catalog.side_effect = self.fetch
        self.assertEqual(len(self.sync("resume")["items"]), 2)
        self.catalog.side_effect = SourceFailure(FailureReason.RATE_LIMITED, "errors.javdb.loginRequired")
        self.assertEqual(self.sync()["state"], "unavailable")
        self.send("cancel")
        cancelled = self.read()
        self.assertEqual((cancelled["state"], cancelled["remaining"], len(cancelled["items"])), ("cancelled", 0, 2))

    def test_cancel_during_login_wall_does_not_issue_a_second_request(self):
        def cancel(*args, **kwargs):
            self.send("cancel")
            raise SourceFailure(FailureReason.AUTH_REQUIRED, "errors.javdb.loginRequired")

        self.catalog.side_effect = cancel
        with patch.object(release_feed, "check_javdb_session") as check:
            self.assertEqual(self.sync()["state"], "cancelled")
            check.assert_not_called()

    def test_service_restarts_after_the_last_committed_page(self):
        self.pages["Alice", ""] = [[work("EXM-102")], [work("EXM-103")]]

        def shutdown(*args, **kwargs):
            self.feed.closing = True
            return self.fetch(*args, **kwargs)

        self.catalog.side_effect = shutdown
        self.assertEqual(self.sync()["state"], "running")
        self.catalog.reset_mock()
        self.catalog.side_effect = self.fetch
        self.feed = self.contract.release_feed = release_feed.ReleaseFeed(self.contract, self.filesystem, True)
        self.addCleanup(self.feed.stop)
        self.feed.start()
        self.feed.job.thread.join()
        self.assertEqual(self.catalog.call_args_list[0].args[2:], (2, ""))
        result = self.read()
        self.assertEqual((result["state"], result["unread"], len(result["items"])), ("complete", 0, 3))

    def test_interval_validation_and_read_only_service(self):
        for value in (360, 720, 1440, 0):
            self.send("schedule", interval=value)
            self.assertEqual(self.read(summary="1")["interval"], value)
        self.assertFalse(release_feed.ReleaseFeed(self.contract, self.filesystem, True).schedule.config.enabled)
        for actor in (None, "../actors/abc", "", 100):
            with self.assertRaises(UserValueError):
                self.send("bind", person=self.person, actor=actor)
        self.feed.available = False
        self.assertEqual(self.read()["state"], "disabled")
        with self.assertRaises(UserValueError):
            self.send("start")

    def test_roster_changes_while_signed_out_do_not_start_catalog_requests(self):
        self.add_person("Bob")
        first = self.read()
        self.assertEqual(len(first["people"]), 2)
        with self.contract.write_transaction() as db:
            db.execute("DELETE FROM asset_entity WHERE entity_id=?", (self.person,))
        second = self.read(since=str(first["revision"]))
        self.assertFalse(second["partial"])
        self.assertEqual([p["name"] for p in second["people"]], ["Bob"])
        self.catalog.assert_not_called()

    def test_empty_directory_does_not_request_unused_filters(self):
        self.assertEqual(self.sync()["state"], "complete")
        self.catalog.assert_called_once()

    def test_actor_filter_metadata_and_cover_are_reusable(self):
        card = ('<a href="/v/Work1" class="box"><div class="cover">'
                '<img src="https://c1.jdbstatic.com/covers/wo/Work1.jpg"></div>'
                '<div class="video-title"><strong>EXM-103</strong> Sample</div>'
                '<span class="tag">含中字磁鏈</span><div class="meta">2026-01-02</div></a>')
        read = Mock(return_value=card)
        with patch("peach.sources.javdb.page_reader", return_value=nullcontext(read)):
            result = self.original_catalog(self.contract, "Alice", 1, "l", actor_id="Actor1")
        self.assertEqual(result["actor_id"], "Actor1")
        row, = result["items"]
        self.assertTrue(row["has_magnet"] and row["cn"] and row["ltx"])
        self.assertIn("catalog=", row["cover_url"])

    def test_subscription_requires_one_real_resource_and_only_notifies(self):
        from peach.wants_magnets import search_for
        from peach import wants
        code = "EXM-112"
        self.pages["Alice", ""] = [[work(code, cn=True, ltx=True, has_magnet=True)]]
        self.sync()
        searcher = search_for(self.contract.follow_secrets_root)
        def resource(name, height, cn, size):
            return {"protocol": "magnet", "name": name, "chinese": cn, "resolution": height, "size": size,
                    "uri": "magnet:?xt=urn:btih:" + "a" * 40}
        criteria = dict(cn=True, ltx=True, magnet=True, height=1080, minimum=1024, maximum=4096)
        self.send("subscribe", code=code, criteria=criteria)
        self.send("subscribe", code=code, criteria=criteria)
        with self.contract.read_connection() as db:
            self.assertEqual([r["code"] for r in wants.list_rows(db)], [code])
        resources = [resource("EXM-112", 1080, True, 2048), resource("EXM-112 LTX", 2160, False, 2048),
                     resource("EXM-112 LTX", 2160, True, 0), resource("EXM-112 LTX", 2160, True, 4097)]
        with patch.object(searcher, "query", side_effect=AssertionError("background read queried a source")), \
                patch.object(searcher, "known_resources", side_effect=lambda c: (123, resources if c == code else [])):
            before = self.read(center="1")
            self.assertEqual(before["subscriptions"][0]["state"], "waiting")
            resources.append(resource("EXM-112 LTX", 2160, True, 2048))
            result = self.read(center="1")
            self.assertEqual(result["subscriptions"][0]["state"], "matched")
            self.assertNotIn("magnet:?", str(result))
            alerts = [n for group in result["notices"] for n in group if n["kind"] == "subscription"]
            self.assertEqual(len(alerts), 1)
            self.send("dismiss", alerts=alerts)
            self.assertFalse(self.read(center="1")["notices"])
            self.assertEqual(self.read(center="1")["subscriptions"][0]["state"], "matched")
        self.send("unsubscribe", code=code)
        self.assertEqual(self.read(center="1")["subscriptions"], [])
        with self.contract.read_connection() as db:
            self.assertEqual(len(wants.list_rows(db)), 1)
        for bad in ({}, {"cn": 1}, {"download": True}, {"minimum": -1}, {"maximum": 4, "minimum": 8}, {"height": 900}):
            with self.assertRaises(UserValueError):
                self.send("subscribe", code=code, criteria=bad)

    def test_release_alerts_survive_rollover_and_can_be_muted(self):
        self.pages["Alice", ""] = [[work("EXM-115", "2026-12-28")]]
        self.sync()
        self.send("subscribe", code="EXM-115", criteria={"release": True})
        self.assertEqual(self.read(center="1")["subscriptions"][0]["state"], "upcoming")
        self.clock.return_value = "2026-12-28"
        self.send("preferences", kind="subscription", enabled=False)
        ready = self.read(center="1")
        self.assertEqual(ready["subscriptions"][0]["state"], "matched")
        self.assertFalse(ready["notices"])
        self.send("preferences", kind="subscription", enabled=True)
        self.assertEqual(len(self.read(center="1")["notices"]), 1)
        self.clock.return_value = "2027-02-01"
        self.assertFalse(self.read()["items"])
        self.assertEqual(len(self.read(center="1")["subscriptions"]), 1)

    def test_local_upgrade_uses_all_existing_copies_and_never_submits(self):
        from peach.wants_magnets import search_for
        from peach import wants
        with self.contract.write_transaction() as db:
            db.execute("UPDATE asset SET height=720,width=1280 WHERE id=?", (self.asset,))
        self.send("subscribe", code="EXM-101", criteria={"height": 2160})
        candidate = dict(name="EXM-101 4K", resolution=2160, chinese=True, size=2500)
        with patch.object(search_for(self.contract.follow_secrets_root), "known_resources", return_value=(123, [candidate])):
            result = self.read(center="1")
            upgrade, = result["upgrades"]
            self.assertEqual(set(upgrade["reasons"]), {"cn", "quality", "missing"})
            self.assertEqual(upgrade["local"]["height"], 720)
            self.assertEqual(upgrade["candidate"]["height"], 2160)
            self.assertEqual(len(result["notices"]), 1)
            self.assertEqual(len(result["notices"][0]), 2)
            with self.contract.read_connection() as db:
                self.assertFalse(wants.list_rows(db))
            with self.contract.write_transaction() as db:
                db.execute("UPDATE asset SET height=2160,width=3840,name='EXM-101-C.mp4' WHERE id=?", (self.asset,))
            self.feed._availability.clear()
            with patch.object(self.filesystem, "file_for", return_value=Path("example")):
                self.assertFalse(self.read(center="1")["upgrades"])

    def test_batch_and_daily_limits_survive_restart_and_defer_requests(self):
        from peach import release_policy
        self.send("limits", daily=48, batch=6)
        self.pages["Alice", ""] = [[work(f"EXM-{n}")] for n in range(130, 138)]
        state = self.sync()
        self.assertEqual((state["state"], state["reason"], state["used"]), ("waiting", "batch", 6))
        self.assertTrue(self.send("resume")["deferred"])
        self.assertTrue(self.feed.automatic()["idle"])
        self.assertEqual(self.catalog.call_count, 5)
        with self.feed.connect() as db:
            db.execute("UPDATE pacing SET used=48, burst=0, resume_at=0")
        self.feed.prepare()
        self.assertEqual(self.read(summary="1")["reason"], "budget")
        with self.feed.connect() as db:
            db.execute("UPDATE pacing SET reset_at=0")
        self.assertEqual(self.sync("resume")["state"], "complete")
        self.assertEqual(self.catalog.call_args_list[5].args[2], 6)
        with patch.object(release_policy, "paused_until", return_value=10**11):
            self.assertEqual(self.send("start")["reason"], "cooldown")
            self.assertEqual(self.read(summary="1")["resume_at"], 10**11)
        with self.assertRaises(UserValueError):
            self.send("limits", daily=100000, batch=1)

    def test_candidate_evidence_needs_confirmation_and_no_auto_bind(self):
        from peach import release_matches
        sample = [dict(id="One", names=["Alice"], record=""), dict(id="Two", names=["Other"], record="")]
        with patch.object(release_matches, "search", return_value=sample):
            reply = self.send("suggest", person=self.person)
        self.assertEqual(reply["actor"], "")
        self.assertTrue(reply["candidates"][0]["exact"])
        self.assertFalse(reply["candidates"][1]["exact"])
        inspected = [dict(id="One", names=["Alice"], inspected=True, overlap=["EXM-101", "EXM-102"])]
        with patch.object(release_matches, "search", return_value=inspected):
            reply = self.send("suggest", person=self.person, actor="One")
        self.assertEqual(reply["candidates"][0]["overlap"], ["EXM-101"])
        self.send("bind", person=self.person, actor="One")
        self.feed.prepare()
        self.assertEqual(self.read(matches=str(self.person))["actor"], "One")

    def test_limits_hold_for_manual_queries_and_scheduled_subscriptions(self):
        from peach import release_policy
        self.pages["Alice", ""] = [[work("EXM-142")]]
        self.sync()
        self.send("subscribe", code="EXM-142", criteria={"height": 1080, "cn": True})
        with patch("peach.web_wants._search_one", return_value=("none", "", None)) as lookup:
            with patch.object(release_policy, "paused_until", return_value=10**11):
                self.assertTrue(self.send("check_rule", code="EXM-142")["deferred"])
                self.assertTrue(self.send("suggest", person=self.person)["deferred"])
                self.assertTrue(self.feed.automatic()["idle"])
                lookup.assert_not_called()
            # 实际冷却期由资料来源管理。模拟到期。
            with self.feed.connect() as db:
                db.execute("UPDATE pacing SET resume_at=0")
            self.feed.automatic()
            lookup.assert_called_once()
            self.assertTrue(self.feed.automatic()["idle"])
            lookup.assert_called_once()

    def test_repeated_notices_are_stable_and_acquisition_merges_by_title(self):
        from peach import wants
        self.pages["Alice", ""] = [[work("EXM-156", has_magnet=True)]]
        self.sync()
        self.send("subscribe", code="EXM-156", criteria={"magnet": True})
        with self.feed.connect() as db:
            db.execute("UPDATE people SET error='match'")
        initial = self.read(center="1")
        self.assertEqual(initial["notices"], self.read(center="1")["notices"])
        self.assertEqual(initial["subscriptions"][0]["state"], "matched")
        with self.contract.write_transaction() as db:
            # 迅雷刚登记文件时只有文件名，元数据队列尚未填入番号。
            aid = db.execute("""INSERT INTO asset(location,path,name,size,mtime,medium)
                VALUES('local','found','EXM-156.mp4',500,'2026-12-26','video')""").lastrowid
            wants.reconcile(db, [aid])
        self.feed.ingested("EXM-156", aid)
        center = self.read(center="1")
        self.assertEqual(center["subscriptions"][0]["state"], "acquired")
        reminders = [r for group in center["notices"] for r in group if r["code"] == "EXM-156"]
        self.assertEqual([r["kind"] for r in reminders], ["ingested"])
        self.assertEqual(reminders[0]["value"]["asset"], aid)
        self.assertTrue(center["subscriptions"][0]["owned"])
        card, = [r for r in self.read()["items"] if r["code"] == "EXM-156"]
        self.assertEqual(card["asset_id"], aid)
        self.send("subscribe", code="EXM-156", criteria={"height": 2160})
        with self.contract.read_connection() as db:
            self.assertEqual(wants.list_rows(db)[0]["state"], "acquired")
        self.send("dismiss", alerts=reminders)
        self.assertFalse(any(r["code"] == "EXM-156" for g in self.read(center="1")["notices"] for r in g))
        self.send("dismiss", alerts=reminders, restore=True)
        self.assertEqual(self.read(center="1")["notices"], center["notices"])

    def test_cache_filters_trailers_wrong_titles_and_invalid_magnets(self):
        from peach.wants_magnets import search_for
        from peach.catalog_rules import normalise_code_key
        searcher = search_for(self.contract.follow_secrets_root)
        code = "EXM-150"
        magnet = dict(protocol="magnet", name=code + " 1080p", uri="magnet:?xt=urn:btih:" + "a" * 40)
        searcher.cache[normalise_code_key(code)] = (1, {"items": [
            dict(magnet, name="EXM-151 4K"), dict(magnet, uri="invalid"),
            dict(magnet, name=code + " trailer"), magnet]})
        self.assertEqual(searcher.known_resources(code)[1], [magnet])

    def test_dormant_performers_wait_until_weekly_recheck_and_active_ones_come_first(self):
        self.add_person("Bob")
        self.pages["Alice", ""] = [[work("EXM-145")]]
        self.sync()
        with self.feed.connect() as db:
            db.execute("UPDATE pacing SET last_run=1")
        self.catalog.reset_mock()
        self.feed.automatic()
        self.feed.job.thread.join()
        self.assertEqual([c.args[1] for c in self.catalog.call_args_list], ["Alice"])
        with self.feed.connect() as db:
            db.execute("UPDATE pacing SET last_run=1")
            db.execute("UPDATE performer_checks SET recent_at=1")
        self.catalog.reset_mock()
        self.feed.automatic()
        self.feed.job.thread.join()
        self.assertEqual({c.args[1] for c in self.catalog.call_args_list}, {"Alice", "Bob"})
