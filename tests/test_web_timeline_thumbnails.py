"""已有时间轴缩略图读取。"""
from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock

from peach import timeline_sheets, web_timeline_thumbnails


class TimelineIndexTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="timeline-endpoint-"))
        self.addCleanup(lambda: shutil.rmtree(self.root, ignore_errors=True))
        self.contract = MagicMock()
        self.contract.follow_state_root = self.root
        self.contract.read_connection.return_value.__enter__.return_value.execute.return_value.fetchone.return_value = None
        self.contract.timeline_root = self.root / "sheets"
        self.contract.db_path = self.root / "ledger.db"
    def test_a_video_with_no_sheets_reports_an_empty_index(self):
        """没有本地缓存时返回空索引。"""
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
