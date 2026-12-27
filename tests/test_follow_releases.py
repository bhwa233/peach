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
        self.pages = {}
        self.original_catalog = web_jav_catalog.javdb_actor_catalog
        self.catalog = self.enterContext(patch.object(web_jav_catalog, "javdb_actor_catalog", side_effect=self.fetch))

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
        self.assertEqual([c.args[2:] for c in self.catalog.call_args_list], [(1, ""), (1, ""), (1, "l")])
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
