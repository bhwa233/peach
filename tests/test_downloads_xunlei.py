"""QNAP NAS 迅雷下载集成：客户端签名、路径映射、凭据隔离与 Web API 行为测试。"""
from __future__ import annotations

import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx

from peach.downloads_xunlei import (
    PathMapping,
    XunleiClient,
    XunleiConfig,
    XunleiProvider,
    clean_xunlei_address,
    compute_pan_auth,
    extract_pan_auth_salt,
    extract_sub_files,
    format_sub_file_index,
    has_xunlei_token,
    load_xunlei_config,
    load_xunlei_token,
    map_nas_path_to_local,
    save_xunlei_config,
    save_xunlei_token,
    _SALT_CACHE,
)
from peach.downloads import DONE, RUNNING, DownloadError, DownloadTask, Landing, Magnet
from peach.downloads_channels import LibraryChannels
from peach.follow_secrets import CredentialStore
from peach.migrations import upgrade
from peach.routes_mcp import handle_mcp_message
from peach.user_messages import UserValueError
from peach.web_state import WebContract
from peach.web_xunlei import (
    XunleiAutoIngestWatcher,
    check_xunlei_connection,
    classify_video_editions,
    detect_upgrade_reason,
    extract_download_links,
    lookup_code_editions,
    q_xunlei_actress_catalog,
    q_xunlei_config,
    q_xunlei_tasks,
    reveal_xunlei_local_path,
    save_xunlei_settings,
    search_peach_library,
    w_jav_browser_xunlei,
    w_xunlei_batch,
    w_xunlei_create,
    w_xunlei_resolve,
)

SAMPLE_JS = (
    'function a1(){return"alpha_"}function b2(){return"beta_salt"}'
    'function J8e(e){return e+"."+R8e(e+a1()+b2())}'
    'const s=J8e(u),h={"pan-auth":s,"Device-Space":l};'
)


def _mock_transport(tasks_state: list[dict], *, expected_token: str = "secret-tok", created_log: list[dict] | None = None):
    expected_salt = "alpha_beta_salt"
    now_ts = 1798200000
    expected_auth = compute_pan_auth(now_ts, expected_salt)

    def handler(request: httpx.Request) -> httpx.Response:
        if expected_token and request.headers.get("X-Proxy-Token") != expected_token:
            return httpx.Response(401, json={"error": "unauthorized"})
        path = request.url.path
        if path == "/":
            return httpx.Response(200, text='<script src="assets/index.deadbeef.js"></script>')
        if path == "/assets/index.deadbeef.js":
            return httpx.Response(200, text=SAMPLE_JS)
        if path == "/device/now":
            return httpx.Response(200, json={"now": now_ts})

        if request.headers.get("pan-auth") != expected_auth:
            return httpx.Response(403, json={"error": "permission_deny"})

        if path == "/device/info":
            return httpx.Response(200, json={
                "target": "device_id#test123",
                "product_name": "威联通",
                "client_version": "3.1.5",
                "is_connected": True,
                "download_running": True,
                "downloads": [
                    {
                        "path": "/share/CACHEDEV2_DATA/movie/迅雷下载",
                        "usage": 2_000_000_000_000,
                        "limit": 10_000_000_000_000,
                        "is_root_path": False,
                    }
                ],
                "plugin_banner": {"pc": [{"url": "https://ad.example.com"}]},
            })
        if path == "/device/config":
            return httpx.Response(200, json={"download_paths": ["/share/CACHEDEV2_DATA/movie/迅雷下载/"]})
        if path == "/drive/v1/about":
            return httpx.Response(200, json={"quota": {"usage": 1000, "limit": 5000}})
        if path == "/drive/v1/tasks" and request.method == "GET":
            if request.url.params.get("type") == "user#runner":
                return httpx.Response(200, json={"tasks": [{"name": "威联通-NAS51B303", "type": "user#runner"}]})
            return httpx.Response(200, json={"tasks": list(tasks_state)})
        if path == "/drive/v1/resource/list" and request.method == "POST":
            body = json.loads(request.content.decode("utf-8"))
            url = body.get("urls", "")
            if "dead" in url:
                return httpx.Response(200, json={"list": {"resources": []}})
            if "PROMO" in url:
                return httpx.Response(200, json={
                    "list": {
                        "resources": [{
                            "name": "Promo_Trailer_HD.mp4",
                            "file_size": 128 * 1024 * 1024,
                            "file_count": 1,
                            "meta": {"hash": hashlib.sha1(url.encode()).hexdigest()},
                        }]
                    }
                })
            if "BUNDLE" in url:
                return httpx.Response(200, json={
                    "list": {
                        "resources": [{
                            "name": "MIDV-842-Bundle",
                            "file_size": 6_450_000_000,
                            "file_count": 3,
                            "meta": {"hash": hashlib.sha1(url.encode()).hexdigest()},
                            "dir": {
                                "resources": [
                                    {"name": "MIDV-842.4K.HEVC.mkv", "file_size": 6_400_000_000, "file_index": "0", "is_dir": False},
                                    {"name": "promo.mp4", "file_size": 45_000_000, "file_index": "1", "is_dir": False},
                                    {"name": "readme.txt", "file_size": 2048, "file_index": "2", "is_dir": False},
                                ]
                            },
                        }]
                    }
                })
            name = "SSIS-904.4K.mp4" if "SSIS-904" in url else ("SONE-777.4K.LTX-UC.mp4" if "SONE-777" in url else "MIDV-842.4K.HEVC.mkv")
            return httpx.Response(200, json={
                "list": {
                    "resources": [{
                        "name": name,
                        "file_size": 6_400_000_000,
                        "file_count": 1,
                        "meta": {"hash": hashlib.sha1(url.encode()).hexdigest()},
                    }]
                }
            })
        if path == "/drive/v1/task" and request.method == "POST":
            body = json.loads(request.content.decode("utf-8"))
            new_task = {
                "id": f"task-{len(tasks_state) + 1}",
                "name": body["name"],
                "file_name": body["file_name"],
                "type": body["type"],
                "phase": "PHASE_TYPE_RUNNING",
                "progress": 0,
                "file_size": body["file_size"],
                "params": {"url": body["params"]["url"], "speed": "1048576"},
            }
            tasks_state.append(new_task)
            if created_log is not None:
                created_log.append(body)
            return httpx.Response(200, json={"task": new_task})
        if path == "/drive/v1/task" and request.method == "PATCH":
            body = json.loads(request.content.decode("utf-8"))
            spec = json.loads(body["set_params"]["spec"])
            for item in tasks_state:
                if item["id"] == body["id"]:
                    item["phase"] = spec["phase"]
            return httpx.Response(200, json={"ok": True})
        if path == "/drive/v1/tasks" and request.method == "DELETE":
            ids = set(request.url.params.get_list("task_ids"))
            if created_log is not None:
                created_log.append({
                    "_delete": True,
                    "task_ids": sorted(ids),
                    "delete_files": request.url.params.get("delete_files"),
                })
            tasks_state[:] = [item for item in tasks_state if item["id"] not in ids]
            return httpx.Response(200, json={})
        return httpx.Response(404, json={"error": "not_found"})

    return httpx.MockTransport(handler)


class XunleiCoreTests(unittest.TestCase):
    def setUp(self) -> None:
        _SALT_CACHE.clear()

    def test_extract_pan_auth_salt_and_sign(self) -> None:
        salt = extract_pan_auth_salt(SAMPLE_JS)
        self.assertEqual(salt, "alpha_beta_salt")
        sig = compute_pan_auth(123456, salt)
        self.assertEqual(sig, f"123456.{hashlib.md5(b'123456alpha_beta_salt').hexdigest()}")

    def test_extract_salt_fails_on_unknown_bundle(self) -> None:
        with self.assertRaises(DownloadError):
            extract_pan_auth_salt("console.log('nope')")

    def test_format_sub_file_index_and_extract_sub_files(self) -> None:
        self.assertEqual(format_sub_file_index([0, 1, 3, 4, 7]), "0-1,3-4,7")
        self.assertEqual(format_sub_file_index([2]), "2")
        self.assertEqual(format_sub_file_index([]), "")
        extracted = extract_sub_files({
            "dir": {
                "resources": [
                    {"name": "main.mkv", "file_size": 6_000_000_000, "file_index": "0", "is_dir": False},
                    {"name": "extras", "is_dir": True, "dir": {"resources": [
                        {"name": "ad.mp4", "file_size": 10_000_000, "file_index": "1", "is_dir": False},
                    ]}},
                ]
            }
        })
        self.assertEqual(len(extracted), 2)
        self.assertEqual(extracted[1]["file_index"], 1)

    def test_extract_download_links_splits_by_single_space_and_preserves_ed2k_spaces(self) -> None:
        raw = (
            "magnet:?xt=urn:btih:ae8209211232a187792755a8612fa2bf6964cbcb&dn=SSIS-743.torrent "
            "ed2k://|file|SSIS-743_restored_wm.mp4 LTX|8942825369|D764AEB04D043F3E0E54387C27802C35|/"
        )
        self.assertEqual(
            extract_download_links(raw),
            [
                "magnet:?xt=urn:btih:ae8209211232a187792755a8612fa2bf6964cbcb&dn=SSIS-743.torrent",
                "ed2k://|file|SSIS-743_restored_wm.mp4 LTX|8942825369|D764AEB04D043F3E0E54387C27802C35|/",
            ],
        )

    def test_map_nas_path_to_local_longest_prefix(self) -> None:
        mappings = (
            PathMapping("/share/CACHEDEV2_DATA/movie", r"V:"),
            PathMapping("/share/CACHEDEV2_DATA/movie/迅雷下载", r"V:\迅雷下载"),
        )
        self.assertEqual(
            map_nas_path_to_local("/share/CACHEDEV2_DATA/movie/迅雷下载/MIDV-842/movie.mkv", mappings),
            r"V:\迅雷下载\MIDV-842\movie.mkv",
        )
        self.assertEqual(map_nas_path_to_local("/other/path/a.mp4", mappings), "")

    def test_address_validation_and_config_token_isolation(self) -> None:
        self.assertEqual(clean_xunlei_address("192.168.50.32:21067/"), "http://192.168.50.32:21067")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            creds = CredentialStore(root / "secrets")
            cfg = XunleiConfig(
                address="http://192.168.50.32:21067",
                download_dir="/share/CACHEDEV2_DATA/movie/迅雷下载/",
                path_mappings=(PathMapping("/share/CACHEDEV2_DATA/movie/迅雷下载", r"V:\迅雷下载"),),
            )
            save_xunlei_config(root, cfg)
            save_xunlei_token(creds, "super-secret-token")

            raw_json = (root / "xunlei_config.json").read_text(encoding="utf-8")
            self.assertNotIn("super-secret-token", raw_json)
            self.assertEqual(load_xunlei_config(root).address, "http://192.168.50.32:21067")
            self.assertTrue(has_xunlei_token(creds))
            self.assertEqual(load_xunlei_token(creds), "super-secret-token")

    def test_client_and_provider_end_to_end(self) -> None:
        tasks_state = [
            {
                "id": "t1",
                "name": "MIDV-842.4K.HEVC.mkv",
                "file_name": "MIDV-842.4K.HEVC.mkv",
                "type": "user#download-url",
                "phase": "PHASE_TYPE_RUNNING",
                "progress": 68,
                "file_size": "6400000000",
                "params": {
                    "speed": "20000000",
                    "real_path": "/share/CACHEDEV2_DATA/movie/迅雷下载/MIDV-842.4K.HEVC.mkv",
                    "url": "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                    "info_hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                },
            }
        ]
        transport = _mock_transport(tasks_state)
        client = XunleiClient("http://192.168.50.32:21067", "secret-tok", transport=transport)
        summary = client.device_summary()
        self.assertTrue(summary.connected)
        self.assertEqual(summary.device_name, "威联通-NAS51B303")
        self.assertEqual(summary.device_space, "device_id#test123")

        tasks = client.list_tasks(mappings=(PathMapping("/share/CACHEDEV2_DATA/movie/迅雷下载", r"V:\迅雷下载"),))
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0]["local_path"], r"V:\迅雷下载\MIDV-842.4K.HEVC.mkv")
        self.assertEqual(tasks[0]["status"], "running")

        # OfflineProvider adapter (including automatic <500 MB sub-file filtering)
        created_log: list[dict] = []
        transport_filter = _mock_transport(tasks_state, created_log=created_log)
        client_filter = XunleiClient("http://192.168.50.32:21067", "secret-tok", transport=transport_filter)
        provider = XunleiProvider(client_filter, filter_small_files=True, min_file_size_mb=500)
        magnet = Magnet("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb&dn=BUNDLE", "MIDV-842")
        remote = provider.submit(magnet, "/share/CACHEDEV2_DATA/movie/迅雷下载/")
        self.assertEqual(remote.state, RUNNING)
        self.assertEqual(created_log[-1]["params"]["sub_file_index"], "0")
        self.assertEqual(created_log[-1]["file_size"], "6400000000")

        class _StubTask:
            remote_id = remote.remote_id
            info_hash = magnet.info_hash

        tasks_state[-1]["phase"] = "PHASE_TYPE_COMPLETE"
        self.assertEqual(provider.status(_StubTask()).state, DONE)
        self.assertTrue(provider.landed(_StubTask()))
        provider.cancel(_StubTask())
        self.assertEqual(len(tasks_state), 1)

    def test_unauthorized_token_rejected(self) -> None:
        transport = _mock_transport([], expected_token="right-token")
        client = XunleiClient("http://192.168.50.32:21067", "wrong-token", transport=transport)
        with self.assertRaises(DownloadError) as ctx:
            client.device_summary()
        self.assertEqual(ctx.exception.failure, "config")


class XunleiWebEndpointsTests(unittest.TestCase):
    def setUp(self) -> None:
        _SALT_CACHE.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.db_path = self.root / "ledger.db"
        upgrade(self.db_path, Path(__file__).resolve().parents[1] / "migrations")
        self.contract = WebContract(
            self.db_path,
            follow_state_root=self.root / "state",
            follow_secrets_root=self.root / "secrets",
        )
        with self.contract.write_transaction() as conn:
            conn.execute(
                "INSERT INTO asset (location, path, name, size, mtime, medium, code, catalog_title, width, height, vcodec) "
                "VALUES ('local', ?, 'SSIS-904.4K.mp4', 5200000000, '2026-12-20', 'video', 'SSIS-904', 'SSIS-904', 3840, 2160, 'hevc')",
                (r"V:\迅雷下载\SSIS-904.4K.mp4",),
            )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_web_config_tasks_resolve_create_and_batch(self) -> None:
        saved = save_xunlei_settings(
            self.contract,
            {
                "address": "http://192.168.50.32:21067",
                "token": "secret-tok",
                "download_dir": "/share/CACHEDEV2_DATA/movie/迅雷下载/",
                "path_mappings": [{"nas_prefix": "/share/CACHEDEV2_DATA/movie/迅雷下载", "local_prefix": r"V:\迅雷下载"}],
            },
        )
        self.assertTrue(saved["config"]["token_set"])
        self.assertNotIn("secret-tok", json.dumps(saved))

        cfg_resp = q_xunlei_config(self.contract, {})
        self.assertTrue(cfg_resp["config"]["configured"])
        self.assertNotIn("secret-tok", json.dumps(cfg_resp))

        tasks_state = [
            {
                "id": "t-ingested",
                "name": "SSIS-904.4K.mp4",
                "file_name": "SSIS-904.4K.mp4",
                "type": "user#download-url",
                "phase": "PHASE_TYPE_COMPLETE",
                "progress": 100,
                "file_size": "5200000000",
                "params": {
                    "real_path": "/share/CACHEDEV2_DATA/movie/迅雷下载/SSIS-904.4K.mp4",
                    "url": "magnet:?xt=urn:btih:1111111111111111111111111111111111111111",
                },
            },
            {
                "id": "t-ready",
                "name": "SONE-319.1080p.mp4",
                "file_name": "SONE-319.1080p.mp4",
                "type": "user#download-url",
                "phase": "PHASE_TYPE_COMPLETE",
                "progress": 100,
                "file_size": "4800000000",
                "params": {
                    "real_path": "/share/CACHEDEV2_DATA/movie/迅雷下载/SONE-319.1080p.mp4",
                    "url": "magnet:?xt=urn:btih:2222222222222222222222222222222222222222",
                },
            },
        ]
        transport = _mock_transport(tasks_state)
        real_init = XunleiClient.__init__

        def patched_init(client_self, address, token="", *, device_space="", transport_arg=None, timeout=15.0):
            real_init(client_self, address, token, device_space=device_space, transport=transport, timeout=timeout)

        with mock.patch.object(XunleiClient, "__init__", patched_init):
            chk = check_xunlei_connection(self.contract, {})
            self.assertTrue(chk["ok"])
            self.assertEqual(chk["device_name"], "威联通-NAS51B303")

            snap = q_xunlei_tasks(self.contract, {})
            self.assertTrue(snap["connected"])
            by_id = {row["id"]: row for row in snap["tasks"]}
            self.assertEqual(by_id["t-ingested"]["peach_status"], "ingested")
            self.assertEqual(by_id["t-ingested"]["peach_asset"]["code"], "SSIS-904")
            self.assertEqual(by_id["t-ready"]["peach_status"], "ready_to_ingest")

            resolved = w_xunlei_resolve(
                self.contract,
                {
                    "urls": [
                        "magnet:?xt=urn:btih:3333333333333333333333333333333333333333&dn=BUNDLE",
                        "magnet:?xt=urn:btih:5555555555555555555555555555555555555555&dn=PROMO",
                        "magnet:?xt=urn:btih:4444444444444444444444444444444444444444&dn=SSIS-904",
                        "magnet:?xt=urn:btih:deadbeef",
                    ]
                },
            )
            self.assertEqual(
                resolved["summary"],
                {"total": 4, "ready": 1, "upgrade": 0, "filtered": 1, "duplicate": 1, "failed": 1},
            )
            self.assertEqual(resolved["items"][0]["dedup_status"], "ready")
            self.assertTrue(resolved["items"][0]["selected"])
            self.assertEqual(resolved["items"][0]["kept_file_count"], 1)
            self.assertEqual(resolved["items"][0]["filtered_file_count"], 2)
            self.assertEqual(resolved["items"][0]["sub_file_index"], "0")
            self.assertEqual(resolved["items"][1]["dedup_status"], "too_small")
            self.assertFalse(resolved["items"][1]["selected"])
            self.assertEqual(resolved["items"][2]["dedup_status"], "in_peach")
            self.assertFalse(resolved["items"][2]["selected"])
            self.assertEqual(resolved["items"][3]["dedup_status"], "error")

            created = w_xunlei_create(self.contract, {"items": [resolved["items"][0]]})
            self.assertEqual(created["submitted"], 1)
            new_id = created["tasks"][0]["id"]

            paused = w_xunlei_batch(self.contract, {"action": "pause", "task_ids": [new_id]})
            self.assertEqual(paused["affected"], 1)
            self.assertEqual(tasks_state[-1]["phase"], "PHASE_TYPE_PAUSED")

            deleted = w_xunlei_batch(self.contract, {"action": "delete", "task_ids": [new_id]})
            self.assertEqual(deleted["affected"], 1)
            self.assertEqual(len(tasks_state), 2)

    def test_upgrade_detection_clear_ingested_reveal_watcher_and_mcp(self) -> None:
        # Insert a 1080p asset so SONE-777 4K LTX-UC triggers upgrade detection
        with self.contract.write_transaction() as conn:
            conn.execute(
                "INSERT INTO asset (location, path, name, size, mtime, medium, code, catalog_title, creator, studio, width, height, vcodec) "
                "VALUES ('local', ?, 'SONE-777.1080p.mp4', 3200000000, '2026-12-21', 'video', 'SONE-777', 'SONE-777 Title', '河北彩花', 'S1', 1920, 1080, 'h264')",
                (str(self.root / "mapped" / "SONE-777.1080p.mp4"),),
            )

        self.assertIn("4K", detect_upgrade_reason("SONE-777.4K.LTX-UC.mp4", {"width": 1920, "height": 1080, "name": "SONE-777.1080p.mp4", "path": ""}))
        self.assertEqual(detect_upgrade_reason("SSIS-904.1080p.mp4", {"width": 3840, "height": 2160, "name": "SSIS-904.4K.mp4", "path": ""}), "")

        mapped_dir = self.root / "mapped"
        mapped_dir.mkdir(parents=True, exist_ok=True)
        existing_file = mapped_dir / "SSIS-904.4K.mp4"
        existing_file.write_bytes(b"fake-video")
        new_video = mapped_dir / "NEW-101.mp4"
        new_video.write_bytes(b"fake-video-2")

        save_xunlei_settings(
            self.contract,
            {
                "address": "http://192.168.50.32:21067",
                "token": "secret-tok",
                "download_dir": "/share/CACHEDEV2_DATA/movie/迅雷下载/",
                "auto_ingest": True,
                "path_mappings": [{"nas_prefix": "/share/CACHEDEV2_DATA/movie/迅雷下载", "local_prefix": str(mapped_dir)}],
            },
        )

        # Reveal guard: rejects outside mapping & traversal, allows mapped existing file
        with self.assertRaises(UserValueError):
            reveal_xunlei_local_path(self.contract, {"local_path": r"C:\Windows\System32\cmd.exe"})
        with self.assertRaises(UserValueError):
            reveal_xunlei_local_path(self.contract, {"local_path": str(mapped_dir / ".." / "ledger.db")})
        with mock.patch("peach.web_xunlei.reveal_path", return_value=True) as mock_reveal:
            rev = reveal_xunlei_local_path(self.contract, {"local_path": str(existing_file)})
            self.assertTrue(rev["ok"])
            mock_reveal.assert_called_once()

        # Search library helper
        hits = search_peach_library(self.contract, "SONE-777")
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["creator"], "河北彩花")

        action_log: list[dict] = []
        tasks_state = [
            {
                "id": "t-ingested",
                "name": "SONE-777.1080p.mp4",
                "file_name": "SONE-777.1080p.mp4",
                "type": "user#download-url",
                "phase": "PHASE_TYPE_COMPLETE",
                "progress": 100,
                "file_size": "3200000000",
                "params": {
                    "real_path": "/share/CACHEDEV2_DATA/movie/迅雷下载/SONE-777.1080p.mp4",
                    "url": "magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                },
            },
            {
                "id": "t-running",
                "name": "NEW-101.mp4",
                "file_name": "NEW-101.mp4",
                "type": "user#download-url",
                "phase": "PHASE_TYPE_RUNNING",
                "progress": 50,
                "file_size": "4000000000",
                "params": {
                    "real_path": "/share/CACHEDEV2_DATA/movie/迅雷下载/NEW-101.mp4",
                    "url": "magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                },
            },
        ]
        transport = _mock_transport(tasks_state, created_log=action_log)
        real_init = XunleiClient.__init__

        def patched_init(client_self, address, token="", *, device_space="", transport_arg=None, timeout=15.0):
            real_init(client_self, address, token, device_space=device_space, transport=transport, timeout=timeout)

        with mock.patch.object(XunleiClient, "__init__", patched_init):
            # Upgrade resolve test
            res = w_xunlei_resolve(self.contract, {"urls": "magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc&dn=SONE-777"})
            self.assertEqual(res["summary"]["upgrade"], 1)
            self.assertEqual(res["items"][0]["dedup_status"], "upgrade")
            self.assertTrue(res["items"][0]["selected"])
            self.assertIn("4K", res["items"][0]["upgrade_reason"])

            # Auto-ingest watcher: first poll bootstraps without ingesting, second poll ingests newly completed task
            watcher = XunleiAutoIngestWatcher(self.contract, available=True, interval=30.0)
            self.assertEqual(watcher.poll_once(), 0)
            tasks_state[1]["phase"] = "PHASE_TYPE_COMPLETE"
            tasks_state[1]["progress"] = 100
            with mock.patch("peach.web_xunlei._ingest_local_target", return_value={"ok": True, "ingested": 1}) as mock_ing:
                self.assertEqual(watcher.poll_once(), 1)
                mock_ing.assert_called_once()
                self.assertEqual(watcher.poll_once(), 0)

            # MCP protocol & all 6 tools
            init_resp = handle_mcp_message(self.contract, {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
            self.assertEqual(init_resp["result"]["serverInfo"]["name"], "peach-mcp")
            self.assertIsNone(handle_mcp_message(self.contract, {"jsonrpc": "2.0", "method": "notifications/initialized"}))
            self.assertEqual(handle_mcp_message(self.contract, {"jsonrpc": "2.0", "id": 2, "method": "ping"})["result"], {})

            tools_resp = handle_mcp_message(self.contract, {"jsonrpc": "2.0", "id": 3, "method": "tools/list"})
            tool_names = [t["name"] for t in tools_resp["result"]["tools"]]
            self.assertEqual(
                tool_names,
                ["xunlei_status", "xunlei_list_tasks", "xunlei_resolve_links", "xunlei_add_downloads", "xunlei_batch_action", "peach_search_library"],
            )

            # Unknown method
            err_resp = handle_mcp_message(self.contract, {"jsonrpc": "2.0", "id": 4, "method": "unknown/method"})
            self.assertEqual(err_resp["error"]["code"], -32601)

            # Call peach_search_library
            search_resp = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 5, "method": "tools/call",
                "params": {"name": "peach_search_library", "arguments": {"query": "SONE-777"}},
            })
            self.assertFalse(search_resp["result"]["isError"])
            self.assertEqual(search_resp["result"]["structuredContent"]["count"], 1)

            # Call xunlei_status & xunlei_list_tasks
            status_resp = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 6, "method": "tools/call",
                "params": {"name": "xunlei_status", "arguments": {}},
            })
            self.assertTrue(status_resp["result"]["structuredContent"]["connected"])

            list_resp = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 7, "method": "tools/call",
                "params": {"name": "xunlei_list_tasks", "arguments": {"query": "NEW-101"}},
            })
            self.assertEqual(list_resp["result"]["structuredContent"]["matched"], 1)

            # Call xunlei_resolve_links & xunlei_add_downloads
            resolve_resp = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 8, "method": "tools/call",
                "params": {"name": "xunlei_resolve_links", "arguments": {"urls": "magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&dn=BUNDLE"}},
            })
            self.assertEqual(resolve_resp["result"]["structuredContent"]["summary"]["ready"], 1)

            add_resp = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 9, "method": "tools/call",
                "params": {"name": "xunlei_add_downloads", "arguments": {"urls": "magnet:?xt=urn:btih:dddddddddddddddddddddddddddddddddddddddd&dn=BUNDLE"}},
            })
            self.assertEqual(add_resp["result"]["structuredContent"]["submitted"], 1)

            # Call xunlei_batch_action(clear_ingested) and verify delete_files is NOT set
            clear_resp = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 10, "method": "tools/call",
                "params": {"name": "xunlei_batch_action", "arguments": {"action": "clear_ingested"}},
            })
            self.assertEqual(clear_resp["result"]["structuredContent"]["affected"], 1)
            del_entries = [e for e in action_log if e.get("_delete")]
            self.assertEqual(len(del_entries), 1)
            self.assertEqual(del_entries[0]["task_ids"], ["t-ingested"])
            self.assertIsNone(del_entries[0]["delete_files"])

            # Unknown tool returns isError=True
            unk_tool = handle_mcp_message(self.contract, {
                "jsonrpc": "2.0", "id": 11, "method": "tools/call",
                "params": {"name": "nonexistent_tool", "arguments": {}},
            })
            self.assertTrue(unk_tool["result"]["isError"])

    def test_library_channels_exposes_xunlei_when_configured(self) -> None:
        save_xunlei_settings(
            self.contract,
            {
                "address": "http://192.168.50.32:21067",
                "token": "secret-tok",
                "download_dir": "/share/CACHEDEV2_DATA/movie/迅雷下载/",
                "path_mappings": [{"nas_prefix": "/share/CACHEDEV2_DATA/movie/迅雷下载", "local_prefix": r"V:\迅雷下载"}],
            },
        )
        from peach.downloads import DownloadConfig

        class _StubLanding:
            declared_roots = {"local": (r"V:\迅雷下载",)}
            mounts = {}
            push_discovery = None

        class _StubService:
            config = DownloadConfig()
            landing = _StubLanding()
            credentials = CredentialStore(self.root / "secrets")
            state_root = self.root / "state"

        channels = LibraryChannels(_StubService(), lambda: {r"V:\迅雷下载": "迅雷媒体库"})
        snap = channels(probe=False)
        xunlei_rows = [row for row in snap["providers"] if row["key"] == "xunlei"]
        self.assertEqual(len(xunlei_rows), 1)
        self.assertEqual(xunlei_rows[0]["kind"], "local")
        self.assertIn("迅雷 NAS", xunlei_rows[0]["label"])
        self.assertEqual(xunlei_rows[0]["root"], r"V:\迅雷下载")
        self.assertEqual(xunlei_rows[0]["local_root"], "/share/CACHEDEV2_DATA/movie/迅雷下载/")

        # Landing.ledger_path maps NAS save path -> Windows local library path cleanly
        landing = Landing(None, declared_roots={"local": (r"V:\迅雷下载",)})
        landing.channel_catalog = lambda: snap
        task = DownloadTask(
            id=1,
            info_hash="b" * 40,
            provider="xunlei",
            source_uri="magnet:?xt=urn:btih:" + "b" * 40,
            display_name="MIDV-842.4K.HEVC.mkv",
            target="/share/CACHEDEV2_DATA/movie/迅雷下载",
            state="remote_done",
            remote_name="MIDV-842.4K.HEVC.mkv",
        )
        self.assertEqual(
            landing.ledger_path(task, DownloadConfig()),
            ("local", r"V:\迅雷下载\MIDV-842.4K.HEVC.mkv"),
        )

    def test_classify_video_editions_actress_catalog_and_jav_browser_xunlei(self) -> None:
        self.assertEqual(classify_video_editions("SONE-319-LTX-4K.mp4", "", 3840, 2160, "SONE-319"), ["ltx", "4k"])
        self.assertEqual(classify_video_editions("SSIS-743-UC.mp4", "", 1920, 1080, "SSIS-743"), ["uc"])
        self.assertEqual(classify_video_editions("MIDV-100-U.mp4", "", 1920, 1080, "MIDV-100"), ["cracked"])
        self.assertEqual(classify_video_editions("ABF-087.mp4", "", 1920, 1080, "ABF-087"), ["ordinary"])

        with self.contract.write_transaction() as conn:
            conn.execute(
                "INSERT INTO entity (kind, canonical_name, normalized_name, created_at, updated_at) "
                "VALUES ('performer', '河北彩花', '河北彩花', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
            )
            ent_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute(
                "INSERT INTO asset (location, path, name, size, mtime, first_seen, medium, code, catalog_title, release_date, width, height, vcodec) "
                "VALUES ('local', ?, 'SONE-319-LTX-4K.mp4', 8000000000, '2026-12-20', '2026-12-20 10:00:00', 'video', 'SONE-319', '五周年纪念', '2024-08-13', 3840, 2160, 'hevc')",
                (r"V:\迅雷下载\SONE-319-LTX-4K.mp4",),
            )
            a1 = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute(
                "INSERT INTO asset (location, path, name, size, mtime, first_seen, medium, code, catalog_title, release_date, width, height, vcodec) "
                "VALUES ('local', ?, 'SONE-100.mp4', 4000000000, '2026-12-10', '2026-12-10 10:00:00', 'video', 'SONE-100', '普通原版', '2024-01-10', 1920, 1080, 'h264')",
                (r"V:\迅雷下载\SONE-100.mp4",),
            )
            a2 = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
            conn.execute(
                "INSERT INTO asset_entity (asset_id, entity_id, role, source) "
                "VALUES (?, ?, 'performer', 'manual'), (?, ?, 'performer', 'manual')",
                (a1, ent_id, a2, ent_id),
            )

        save_xunlei_settings(
            self.contract,
            {
                "address": "http://192.168.50.32:21067",
                "token": "secret-tok",
                "download_dir": "/share/CACHEDEV2_DATA/movie/迅雷下载/",
                "path_mappings": [{"nas_prefix": "/share/CACHEDEV2_DATA/movie/迅雷下载", "local_prefix": r"V:\迅雷下载"}],
            },
        )

        # lookup_code_editions for userscript status enrichment
        ed_info = lookup_code_editions(self.contract, "SONE-319")
        self.assertEqual(ed_info["library_editions"], ["ltx", "4k"])
        self.assertEqual(ed_info["first_seen"], "2026-12-20")

        tasks_state = [
            {
                "id": "t-dl",
                "name": "SONE-285.4K.mp4",
                "file_name": "SONE-285.4K.mp4",
                "type": "user#download-url",
                "phase": "PHASE_TYPE_RUNNING",
                "progress": 64,
                "file_size": "6000000000",
                "params": {"speed": "10485760", "url": "magnet:?xt=urn:btih:1111111111111111111111111111111111111111"},
            }
        ]
        transport = _mock_transport(tasks_state)
        real_init = XunleiClient.__init__

        def patched_init(client_self, address, token="", *, device_space="", transport_arg=None, timeout=15.0):
            real_init(client_self, address, token, device_space=device_space, transport=transport, timeout=timeout)

        fake_dmm = {
            "total": 3, "page": 1, "pages": 1, "size": 24,
            "items": [
                {"id": "sone00319", "code": "SONE-319", "title": "五周年纪念", "date": "2024-08-13", "pre_order": False, "url": "https://dmm/319", "cover_url": "/cover-image?a=1", "duration": 7200},
                {"id": "sone00285", "code": "SONE-285", "title": "下载中作品", "date": "2024-07-23", "pre_order": False, "url": "https://dmm/285", "cover_url": "/cover-image?a=2", "duration": 7200},
                {"id": "sone00352", "code": "SONE-352", "title": "未下载新作", "date": "2024-09-10", "pre_order": False, "url": "https://dmm/352", "cover_url": "/cover-image?a=3", "duration": 7200},
            ],
        }
        with mock.patch.object(XunleiClient, "__init__", patched_init), \
                mock.patch("peach.web_jav_catalog.q_jav_catalog", return_value=fake_dmm):
            cat = q_xunlei_actress_catalog(self.contract, {"name": "河北彩花", "include_online": "1"})
            self.assertTrue(cat["online_loaded"])
            self.assertEqual(cat["counts"]["owned"], 2)
            self.assertEqual(cat["counts"]["downloading"], 1)
            self.assertEqual(cat["counts"]["unowned"], 1)
            self.assertEqual(cat["counts"]["ltx"], 1)
            self.assertEqual(cat["counts"]["ordinary"], 1)
            by_code = {it["code"]: it for it in cat["items"]}
            self.assertEqual(by_code["SONE-319"]["first_seen"], "2026-12-20")
            self.assertEqual(by_code["SONE-285"]["status"], "downloading")
            self.assertEqual(by_code["SONE-285"]["xunlei"]["progress"], 64)
            self.assertEqual(by_code["SONE-352"]["status"], "unowned")

            # Userscript direct-send to Xunlei with <500 MB sub-file filtering
            sent = w_jav_browser_xunlei(self.contract, {"url": "magnet:?xt=urn:btih:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&dn=BUNDLE"})
            self.assertTrue(sent["ok"])
            self.assertEqual(sent["submitted"], 1)
            self.assertEqual(sent["filtered_file_count"], 2)


if __name__ == "__main__":
    unittest.main()
