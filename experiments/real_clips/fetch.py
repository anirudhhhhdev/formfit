"""Download the clips listed in data/real_clips/manifest.json into data/real_clips/cache/ (git-ignored).

    python -m experiments.real_clips.fetch            # all clips
    python -m experiments.real_clips.fetch squat_kb_goblet

Files are checked against the sha256 in the manifest. Wikimedia asks for a descriptive
User-Agent and rate-limits aggressively, so downloads are sequential with back-off.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "data" / "real_clips" / "manifest.json"
CACHE = ROOT / "data" / "real_clips" / "cache"
UA = {"User-Agent": "FormFit-eval/1.0 (student portfolio project; evaluation of rep counting)"}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_manifest() -> dict:
    return json.loads(MANIFEST.read_text())


def clip_path(clip: dict) -> Path:
    if clip.get("local_path"):
        return ROOT / clip["local_path"]
    if clip.get("parquet"):
        return CACHE / f"{clip['id']}.mp4"
    return CACHE / f"{clip['id']}{Path(clip['url']).suffix.lower()}"


def download(url: str, out: Path, retries: int, name: str) -> bool:
    """Sequential download with growing pauses (servers answer 429 when asked too often)."""
    part = out.with_suffix(".part")
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r, open(part, "wb") as fh:
                shutil.copyfileobj(r, fh)
            part.replace(out)
            return True
        except Exception as e:  # noqa: BLE001 - any network problem: wait and try again
            wait = 30 * (attempt + 1)
            print(f"[fetch] {name}: {e}; retrying in {wait}s", flush=True)
            time.sleep(wait)
    return False


def fetch(clip: dict, retries: int = 5) -> Path | None:
    out = clip_path(clip)
    if out.exists() and (not clip.get("sha256") or sha256(out) == clip["sha256"]):
        return out
    if clip.get("local_path"):
        print(f"[fetch] {clip['id']}: local file missing: {out}")
        return None
    out.parent.mkdir(parents=True, exist_ok=True)
    if clip.get("parquet"):
        return fetch_from_parquet(clip, out, retries)
    if not download(clip["url"], out, retries, clip["id"]):
        return None
    digest = sha256(out)
    if clip.get("sha256") and digest != clip["sha256"]:
        print(f"[fetch] {clip['id']}: sha256 mismatch ({digest}), file changed upstream")
        return None
    print(f"[fetch] {clip['id']}: ok ({out.stat().st_size / 1e6:.1f} MB)")
    return out


def fetch_from_parquet(clip: dict, out: Path, retries: int) -> Path | None:
    """Clips stored as rows of a (large) parquet file on Hugging Face: download it once, then cut out the row."""
    import pyarrow.parquet as pq  # requirements-eval.txt

    src = clip["parquet"]
    pq_path = CACHE / "parquet" / src["dataset"].replace("/", "__") / Path(src["file"]).name
    if not pq_path.exists():
        pq_path.parent.mkdir(parents=True, exist_ok=True)
        url = f"https://huggingface.co/datasets/{src['dataset']}/resolve/main/{src['file']}"
        if not download(url, pq_path, retries, clip["id"]):
            return None
    row = pq.ParquetFile(pq_path).read(columns=["video"]).slice(src["row"], 1).to_pylist()[0]
    out.write_bytes(row["video"]["bytes"])
    if sha256(out) != clip["sha256"]:
        print(f"[fetch] {clip['id']}: sha256 mismatch, file changed upstream")
        return None
    print(f"[fetch] {clip['id']}: ok")
    return out


def main(ids: list[str]) -> None:
    for clip in load_manifest()["clips"]:
        if ids and clip["id"] not in ids:
            continue
        fetch(clip)
        time.sleep(3)


if __name__ == "__main__":
    main(sys.argv[1:])
