"""Windows 桌面端本机回环免密登录票据。"""
from __future__ import annotations

import json
import logging
from pathlib import Path
import secrets
import time
from urllib.parse import urljoin

from .fsutil import atomic_write_text

_LOGGER = logging.getLogger(__name__)
DESKTOP_TICKET_FILENAME = "desktop-login-ticket.json"
DESKTOP_TICKET_TTL = 30.0


def _write_login_ticket(data_root: Path) -> str:
    """签发一次性的本机桌面免登票据（30 秒内有效，仅回环消费一次即删）。"""
    ticket = secrets.token_urlsafe(32)
    state_dir = data_root / "state"
    state_dir.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"ticket": ticket, "expires": time.time() + DESKTOP_TICKET_TTL})
    atomic_write_text(state_dir / DESKTOP_TICKET_FILENAME, payload)
    return ticket


def desktop_launch_url(url: str, data_root: Path) -> str:
    try:
        ticket = _write_login_ticket(data_root)
    except OSError:
        _LOGGER.debug("Could not write desktop login ticket", exc_info=True)
        return url
    base = url if url.endswith("/") else url + "/"
    return urljoin(base, f"desktop-auth?ticket={ticket}&next=/")
