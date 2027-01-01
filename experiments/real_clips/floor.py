"""Glute bridge, crunch, sit-up and plank on real videos, and false reps on other movements.

    python -m experiments.run --config experiments/configs/floor_exercises.json

1. Every clip of manifest_floor.json is counted with its own exercise. Test clips were run once, after
   the thresholds had been chosen on the dev clips.
2. Every counter then watches clips of OTHER exercises, where the right answer is 0 reps. There is no
   recogniser behind the floor exercises (it was never trained on them), so this is the counter alone.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .evaluate import _landmarks_for, _metrics
from .extract import LANDMARKS
from .fetch import MANIFEST, ROOT, fetch, load_manifest, sha256

FLOOR_MANIFEST = MANIFEST.with_name("manifest_floor.json")
FLOOR = ("bridge", "crunch", "situp", "plank")
STANDING = ("squat", "pushup", "curl", "press", "lunge")


def _count(clips: list[dict], out: Path, as_shipped: bool = False) -> list[dict]:
    """Runs the app's own engine (TypeScript) over the clips. as_shipped: with guard and wrong-exercise check."""
    listing = out.with_suffix(".clips.json")
    listing.write_text(json.dumps({"clips": clips}))
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    subprocess.run([npx, "tsx", "scripts/eval-clips.ts", str(listing), str(LANDMARKS), str(out)],
                   cwd=ROOT / "frontend", check=True, timeout=600,
                   env=os.environ | ({"AS_SHIPPED": "1"} if as_shipped else {}))
    listing.unlink()
    return json.loads(out.read_text())


def _false_reps(watched: list[dict], counters: tuple[str, ...], out: Path) -> dict:
    pairs = [{"id": f"{c['id']}__as_{ex}", "landmarks": c["id"], "exercise": ex, "gt_reps": 0}
             for c in watched for ex in counters if ex != c["exercise"]]
    rows = [r for r in _count(pairs, out) if "error" not in r]
    out.unlink()
    table = {}
    for ex in counters:
        rs = [r for r in rows if r["exercise"] == ex]
        minutes = sum(r["frames"] for r in rs) / 15 / 60
        table[ex] = {"clips": len(rs), "minutes": round(minutes, 1), "false_reps": sum(r["pred_reps"] for r in rs),
                     "per_minute": round(sum(r["pred_reps"] for r in rs) / max(minutes, 1e-9), 2),
                     "worst": sorted(((r["id"].split("__")[0], r["pred_reps"]) for r in rs if r["pred_reps"]),
                                     key=lambda x: -x[1])[:5]}
    return table


def run(cfg: dict, out_dir: Path) -> dict:
    floor = json.loads(FLOOR_MANIFEST.read_text())["clips"]
    others = load_manifest()["clips"]
    fps = cfg.get("analysis_fps", 15.0)
    for c in floor:
        fetch(c)
    with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
        list(pool.map(_landmarks_for, floor + others, [fps] * len(floor + others)))

    rows = _count(floor, out_dir / "per_clip.json")
    info = {c["id"]: c for c in floor}
    for r in rows:
        r.update({k: info[r["id"]][k] for k in ("split", "view", "conditions", "source_type")})
    (out_dir / "per_clip.json").write_text(json.dumps(rows, indent=1))
    counted = [r for r in rows if r["exercise"] != "plank"]
    return {
        "dataset": {"name": "formfit-real-clips-floor", "synthetic": False, "manifest_sha256": sha256(FLOOR_MANIFEST),
                    "n_clips": len(floor)},
        "counting": {sp: _metrics([r for r in counted if r["split"] == sp]) for sp in ("dev", "test")},
        "counting_per_exercise": {ex: _metrics([r for r in counted if r["exercise"] == ex]) for ex in FLOOR[:3]},
        "plank_seconds": [{k: r[k] for k in ("id", "split", "gt_hold_s", "pred_hold_s", "good_s")}
                          for r in rows if r["exercise"] == "plank"],
        "clips": [{k: r[k] for k in ("id", "split", "exercise", "gt_reps", "pred_reps", "scored_reps", "conditions")} for r in rows],
        "false_reps_floor_counters": _false_reps(floor + others, FLOOR, out_dir / "cross_a.json"),
        "false_reps_old_counters_on_floor_clips": _false_reps(floor, STANDING, out_dir / "cross_b.json"),
        "note": "Small sample from a few fitness channels. The labels are the dataset's; clips cut out of a workout "
                "often start or end in the middle of a repetition, which the app does not count.",
    }
