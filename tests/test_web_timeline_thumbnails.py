"""时间轴预览的档位与采集任务端点。"""
from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from peach import timeline_sheets, web_timeline_thumbnails


class ModeFileTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="timeline-mode-"))
        self.addCleanup(lambda: shutil.rmtree(self.root, ignore_errors=True))
        self.path = self.root / "timeline-thumbnails.json"

    def test_an_unreadable_setting_means_the_job_stays_off(self):
        """这条链会写盘也会读片子，不能靠猜来开。"""
        self.assertEqual(web_timeline_thumbnails.read_mode(self.path), "off")
        self.path.write_text("{", encoding="utf-8")
        self.assertEqual(web_timeline_thumbnails.read_mode(self.path), "off")
        self.path.write_text(json.dumps({"mode": "hourly"}), encoding="utf-8")
        self.assertEqual(web_timeline_thumbnails.read_mode(self.path), "off")

    def test_a_saved_density_does_not_restart_generation(self):
        web_timeline_thumbnails.write_mode("coarse", self.path)
        self.assertEqual(web_timeline_thumbnails.read_mode(self.path), "off")


class ThumbnailJobEndpointTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="timeline-endpoint-"))
        self.addCleanup(lambda: shutil.rmtree(self.root, ignore_errors=True))
        self.contract = MagicMock()
        self.contract.follow_state_root = self.root
        self.contract.read_connection.return_value.__enter__.return_value.execute.return_value.fetchone.return_value = None
        self.contract.timeline_root = self.root / "sheets"
        self.contract.db_path = self.root / "ledger.db"
        self.contract.thumbnail_job.snapshot.return_value = {}
        patcher = patch.object(web_timeline_thumbnails, "MODE_PATH",
                               self.root / "timeline-thumbnails.json")
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_an_unknown_density_is_refused_before_anything_starts(self):
        with self.assertRaises(ValueError):
            web_timeline_thumbnails.w_thumbnail_jobs(self.contract, {"mode": "every-second"})
        self.contract.thumbnail_job.start.assert_not_called()
        self.assertEqual(web_timeline_thumbnails.read_mode(), "off")

    def test_density_requests_keep_generation_off(self):
        for mode in ("coarse", "precise"):
            with self.subTest(mode=mode):
                result = web_timeline_thumbnails.w_thumbnail_jobs(self.contract, {"mode": mode})
                self.assertEqual(result["mode"], "off")
                self.contract.thumbnail_job.start.assert_not_called()
                self.contract.thumbnail_job.stop.assert_called_with(resume=False)
                self.assertEqual(json.loads(web_timeline_thumbnails.MODE_PATH.read_text())["mode"], "off")

    def test_turning_it_off_stops_the_run_and_keeps_the_sheets(self):
        """几 GB 的产物删不删是另一件事，走数据管理页那条清理链。"""
        web_timeline_thumbnails.write_mode("precise")
        made = timeline_sheets.sheet_path(self.contract.timeline_root, 3, 0)
        made.parent.mkdir(parents=True)
        made.write_bytes(b"sheet")
        state = web_timeline_thumbnails.w_thumbnail_jobs(self.contract, {"mode": "off"})
        self.contract.thumbnail_job.stop.assert_called_once_with(resume=False)
        self.assertEqual(state["mode"], "off")
        self.assertTrue(made.is_file())

    def test_a_video_with_no_sheets_reports_an_empty_index(self):
        """页面据此决定要不要画这一层；空对象就是退回九宫格。"""
        self.assertEqual(web_timeline_thumbnails.q_timeline(self.contract, {"id": "7"}), {})
        self.assertEqual(web_timeline_thumbnails.q_timeline(self.contract, {}), {})

    def test_a_video_with_sheets_reports_the_interval_and_frame_count(self):
        directory = timeline_sheets.sheet_dir(self.contract.timeline_root, 7)
        directory.mkdir(parents=True)
        (directory / "meta.json").write_text(
            json.dumps({"interval": 30, "frames": 120, "sheets": 2, "columns": 10}),
            encoding="utf-8")
        index = web_timeline_thumbnails.q_timeline(self.contract, {"id": "7"})
        self.assertEqual((index["interval"], index["frames"]), (30, 120))


if __name__ == "__main__":
    unittest.main()
