"""Lateral raise, triceps pushdown and machine shoulder press on real videos, and false reps on other movements.

    python -m experiments.run --config experiments/configs/gym_exercises.json

Same method as floor.py. The reps were counted by eye before any counter saw the clips. The thresholds of the
two new exercises were chosen on the dev clips; the test clips show other people and were run once afterwards.
Nothing in the shoulder press was changed for these clips, so for the press all of them are test clips.
"""
from __future__ import annotations

import json
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .evaluate import _landmarks_for, _metrics
from .fetch import MANIFEST, fetch, load_manifest, sha256
from .floor import FLOOR_MANIFEST, _count, _false_reps

GYM_MANIFEST = MANIFEST.with_name("manifest_gym.json")
NEW = ("lateral", "pushdown")


def run(cfg: dict, out_dir: Path) -> dict:
    gym = json.loads(GYM_MANIFEST.read_text())["clips"]
    others = load_manifest()["clips"] + json.loads(FLOOR_MANIFEST.read_text())["clips"]
    fps = cfg.get("analysis_fps", 15.0)
    for c in gym + others:
        fetch(c)
    with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
        list(pool.map(_landmarks_for, gym + others, [fps] * len(gym + others)))

    rows = _count(gym, out_dir / "per_clip.json")
    info = {c["id"]: c for c in gym}
    for r in rows:
        r.update({k: info[r["id"]][k] for k in ("split", "view", "person", "conditions", "source_type")})
    (out_dir / "per_clip.json").write_text(json.dumps(rows, indent=1))
    shipped = _count(gym, out_dir / "per_clip_as_shipped.json", as_shipped=True)
    counting = {ex: {sp: _metrics([r for r in rows if r["exercise"] == ex and r["split"] == sp]) | {
                     "people": len({r["person"] for r in rows if r["exercise"] == ex and r["split"] == sp})}
                     for sp in ("dev", "test") if any(r["exercise"] == ex and r["split"] == sp for r in rows)}
                for ex in (*NEW, "press")}
    return {
        "dataset": {"name": "formfit-real-clips-gym", "synthetic": False, "manifest_sha256": sha256(GYM_MANIFEST), "n_clips": len(gym)},
        "counting": counting,
        "counting_as_shipped": {ex: _metrics([r for r in shipped if r["exercise"] == ex]) | {
                                    "rejected_reps": sum(r["rejected_reps"] for r in shipped if r["exercise"] == ex)} for ex in (*NEW, "press")},
        "clips": [{k: r[k] for k in ("id", "split", "person", "view", "gt_reps", "pred_reps", "scored_reps", "conditions")} for r in rows],
        "false_reps_new_counters": _false_reps(gym + others, NEW, out_dir / "cross.json"),
        "note": "Small sample from a few fitness channels: short clips, mostly experienced people. This measures counting, "
                "not whether the form scores are right: nobody has labelled the form in these clips.",
    }
