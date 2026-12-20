"""读取最近一个有对应安装制品的公开版本，并按发布签名验证。"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from peach import release_signing, release_updates, release_version
from peach.peach_proxy import http_client
from peach.standalone_update import _fetch_small, checked_asset, download


def version_key(text: str) -> tuple[int, ...]:
    key = release_version.parse(text)
    if key is None:
        raise ValueError(f"Invalid release version: {text}")
    return key


def download_previous(output: Path, version: str, suffix: str) -> tuple[str, Path] | None:
    current = version_key(version)
    with http_client(follow_redirects=True, timeout=30) as client:
        response = client.get(release_updates.API_URL)
        response.raise_for_status()
        rows = response.json()
        candidates = []
        for release in rows:
            key = release_version.calendar_tag(release["tag_name"])
            if release.get("draft") or release.get("prerelease") or key is None or key >= current:
                continue
            base = release["tag_name"][1:]
            filename = f"Peach-{base}-{suffix}"
            for asset in release.get("assets", []):
                if asset.get("name") == filename and asset.get("state") == "uploaded":
                    candidates.append((base, asset))
        if not candidates:
            return None
        base, asset = max(candidates, key=lambda item: version_key(item[0]))
        directory = f"{release_updates.RELEASES_URL}/download/v{base}"
        sums = _fetch_small(client, f"{directory}/{release_signing.SUMS}")
        signature = _fetch_small(client, f"{directory}/{release_signing.SIGNATURE}")
    digests = release_signing.verify(sums, signature)
    filename = asset["name"]
    checksum, size = checked_asset("sha256:" + digests[filename], asset["size"], filename)
    previous = output / filename
    download(f"{directory}/{filename}", previous, size, checksum, lambda _: None)
    return base, previous
