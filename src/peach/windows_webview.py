"""在 Windows 原生窗口打开本机 Peach。"""
from __future__ import annotations

from hashlib import sha256
import json
import logging
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
from urllib.parse import urljoin

from . import local_playback
from .config import PROJECT_ROOT
from .distribution import user_data_root
from .fsutil import atomic_write_bytes, atomic_write_text

_LOGGER = logging.getLogger(__name__)
_EXECUTABLE = "PeachWindow.exe"
_FILES = (_EXECUTABLE, "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll")
DESKTOP_TICKET_FILENAME = "desktop-login-ticket.json"
DESKTOP_TICKET_TTL = 30.0


def _window_executable(local: Path) -> Path:
    if not getattr(sys, "frozen", False):
        return PROJECT_ROOT / "build" / "windows-webview" / _EXECUTABLE

    bundle = Path(sys._MEIPASS) / "tools" / "peach-webview"
    files = {name: (bundle / name).read_bytes() for name in _FILES}
    digest = sha256(b"".join(sha256(content).digest() for content in files.values())).hexdigest()
    # 独立进程继续使用这些文件时，PyInstaller 可清理临时目录，安装器也可以替换源码包。
    destination = local / "host" / digest
    for name, content in files.items():
        target = destination / name
        if not target.is_file():
            atomic_write_bytes(target, content)
    return destination / _EXECUTABLE


def _write_login_ticket(data_root: Path) -> str:
    """签发一次性的本机桌面免登票据（30 秒内有效，仅回环消费一次即删）。"""
    ticket = secrets.token_urlsafe(32)
    state_dir = data_root / "state"
    state_dir.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"ticket": ticket, "expires": time.time() + DESKTOP_TICKET_TTL})
    atomic_write_text(state_dir / DESKTOP_TICKET_FILENAME, payload)
    return ticket


def _desktop_launch_url(url: str, data_root: Path) -> str:
    try:
        ticket = _write_login_ticket(data_root)
    except OSError:
        _LOGGER.debug("Could not write desktop login ticket", exc_info=True)
        return url
    base = url if url.endswith("/") else url + "/"
    return urljoin(base, f"desktop-auth?ticket={ticket}&next=/")


def _mpv_executable() -> str:
    try:
        found = local_playback.installed().get("mpv")
        return found[1] if found else ""
    except Exception:
        return ""


def _cache_dirs(data_root: Path) -> tuple[str, str]:
    cover_thumbs = data_root / "generated" / "cover-thumbs"
    posters = data_root / "generated" / "posters"
    for directory in (cover_thumbs, posters):
        try:
            directory.mkdir(parents=True, exist_ok=True)
        except OSError:
            pass
    return (
        str(cover_thumbs) if cover_thumbs.is_dir() else "",
        str(posters) if posters.is_dir() else "",
    )


def open_window(url: str, data_root: Path) -> bool:
    """原生入口不可用时返回 False，由调用方打开默认浏览器。"""
    if sys.platform != "win32":
        return False
    local = user_data_root(os.environ).parent / "WebView2"
    try:
        host = _window_executable(local)
        if not host.is_file():
            return False
        profile = sha256(os.path.normcase(str(data_root.resolve())).encode("utf-8")).hexdigest()
        launch_url = _desktop_launch_url(url, data_root)
        mpv_path = _mpv_executable()
        cover_dir, preview_dir = _cache_dirs(data_root)
        subprocess.Popen(
            [str(host), launch_url, str(local / "profiles" / profile), mpv_path, cover_dir, preview_dir],
            cwd=host.parent,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    except OSError:
        _LOGGER.exception("Could not launch the Peach WebView2 window")
        return False
    return True


def close_window(url: str, data_root: Path) -> None:
    """托盘真正退出 Peach 时，通知后台保活的 PeachWindow 及其常驻 MPV 一并退出。"""
    if sys.platform != "win32":
        return
    local = user_data_root(os.environ).parent / "WebView2"
    try:
        host = _window_executable(local)
        if not host.is_file():
            return
        profile = sha256(os.path.normcase(str(data_root.resolve())).encode("utf-8")).hexdigest()
        subprocess.Popen(
            [str(host), "--quit", url, str(local / "profiles" / profile)],
            cwd=host.parent,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    except OSError:
        _LOGGER.debug("Could not signal PeachWindow to quit", exc_info=True)
