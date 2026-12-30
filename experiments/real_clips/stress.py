"""What happens to the rep counter in difficult conditions?

    python -m experiments.run --config experiments/configs/stress.json

Takes real clips and changes the PICTURES by computer (darker, faster, cut off, a second person), then runs
pose detection and the app's own counting code on them. The people are real, the difficulty is simulated:
a dark room adds blur and colour noise that this doesn't fully copy.
"""
from __future__ import annotations

import json
import subprocess
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from .extract import extract
from .fetch import ROOT, fetch


def dark(gain: float):
    rng = np.random.default_rng(0)

    def change(fr):   # less light, and the sensor noise that comes with it
        return np.clip(fr * gain + rng.normal(0, 5, fr.shape), 0, 255).astype(np.uint8)
    return change


def cut_off(fr):
    """The lower 45% of the picture is hidden: hips or knees and feet are missing."""
    out = fr.copy()
    out[int(fr.shape[0] * 0.55):] = 90
    return out


def second_person(scale: float):
    """A mirrored copy of the same person, half a movement later, stands to the right."""
    import cv2
    past: list = []

    def change(fr):
        past.append(fr)
        other = cv2.flip(past.pop(0) if len(past) > 12 else fr, 1)
        h, w = fr.shape[:2]
        small = cv2.resize(other, (int(w * scale), int(h * scale)))
        out = np.full((h, w + small.shape[1], 3), 90, np.uint8)
        out[:, :w] = fr
        out[h - small.shape[0]:, w:] = small
        return out
    return change


CONDITIONS = {   # name: (makes the picture change, speed)
    "unchanged": (None, 1.0),
    "half speed": (None, 0.5),
    "1.5 times as fast": (None, 1.5),
    "twice as fast": (None, 2.0),
    "dark (25% light)": (lambda: dark(0.25), 1.0),
    "very dark (8% light)": (lambda: dark(0.08), 1.0),
    "lower body cut off": (lambda: cut_off, 1.0),
    "smaller second person": (lambda: second_person(0.6), 1.0),
    "second person, same size": (lambda: second_person(1.0), 1.0),
}


def _one(job: tuple[str, str, str, list | None]) -> None:
    src, dst, name, segment = job
    make, speed = CONDITIONS[name]
    extract(Path(src), Path(dst), segment=segment, change=make() if make else None, speed=speed)


def run(cfg: dict, out: Path) -> dict:
    known = {c["id"]: c for m in cfg["manifests"] for c in json.loads((ROOT / m).read_text())["clips"]}
    with tempfile.TemporaryDirectory() as tmp:
        jobs, clips = [], []
        for cid in cfg["clips"]:
            src = Path(tmp) / f"{cid}.mp4"   # webcam size: 360 lines (the originals are up to 1080)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(fetch(known[cid])), "-vf", "scale=-2:360", "-an", str(src)], check=True)
            for i, name in enumerate(CONDITIONS):
                key = f"{cid}__{i}"
                jobs.append((str(src), f"{tmp}/{key}.json", name, known[cid].get("segment")))
                clips.append({"id": key, "exercise": known[cid]["exercise"], "gt_reps": known[cid]["gt_reps"]})
        with ProcessPoolExecutor(cfg.get("workers", 4)) as pool:
            list(pool.map(_one, jobs))
        (Path(tmp) / "manifest.json").write_text(json.dumps({"clips": clips}))
        text = subprocess.run(["npx", "tsx", "scripts/eval-clips.ts", f"{tmp}/manifest.json", tmp],
                              cwd=ROOT / "frontend", check=True, capture_output=True, text=True).stdout
    rows = []
    for (_, _, name, _), r in zip(jobs, json.loads(text), strict=True):
        rows.append({"clip": r["id"].split("__")[0], "condition": name, "true": r["gt_reps"], "counted": r["pred_reps"],
                     "scored": r["scored_reps"], "usable_frames": round(r["frames_usable"] / max(1, r["frames"]), 2)})
    summary = {}
    for name in CONDITIONS:
        mine = [r for r in rows if r["condition"] == name]
        summary[name] = {"true": sum(r["true"] for r in mine), "counted": sum(r["counted"] for r in mine),
                         "mean_error_per_clip": round(sum(abs(r["counted"] - r["true"]) for r in mine) / len(mine), 2),
                         "scored": sum(r["scored"] for r in mine),
                         "usable_frames": round(sum(r["usable_frames"] for r in mine) / len(mine), 2)}
    return {"what": "real clips, scaled to 360 lines, with computer-made difficulties (simulated conditions), counter without the exercise check",
            "summary": summary, "rows": rows}
