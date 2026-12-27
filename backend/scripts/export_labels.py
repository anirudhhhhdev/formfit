"""Builds a dataset from the reps that users labelled themselves (B3).

    python -m scripts.export_labels                     # -> ../data/labelled_reps/reps.csv + about.json
    python -m scripts.export_labels --out some/folder

Only sessions with stored consent are exported. No names, emails or account ids are written: people
become p01, p02, ... in the order of their first label. One account can hold several people (the
"who was filmed" field), and every split must be made BY PERSON (experiments/evaluate_labelled.py does),
otherwise the same body appears in training and test and the result looks better than it is.
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import pymongo
from app.config import get_settings
from ml.features import FEATURES, FEATURES_VERSION

COLUMNS = ["person", "session", "exercise", "view", "source", "rep", "clean", "label_faults",
           "rule_score", "rule_faults", "model_score", "model_status", "confidence", *FEATURES]


def rows_from(sessions) -> list[dict]:
    people: dict[tuple, str] = {}
    out = []
    for n, s in enumerate(sorted(sessions, key=lambda s: s["labels"]["consent_at"]), 1):
        lab = s["labels"]
        person = people.setdefault((s["user_id"], lab["person"]), f"p{len(people) + 1:02d}")
        for r in s.get("reps", []):
            faults = lab["reps"].get(str(r["i"]))
            if faults is None:   # not every rep has to be labelled
                continue
            feats = {k: r["features"].get(k) for k in FEATURES}
            out.append({"person": person, "session": f"s{n:03d}", "exercise": s["exercise"], "view": lab["view"],
                        "source": s["source"], "rep": r["i"], "clean": int(not faults), "label_faults": " ".join(faults),
                        "rule_score": r.get("score"), "rule_faults": " ".join(r.get("faults", [])),
                        "model_score": r.get("model_score"), "model_status": r.get("model_status"),
                        "confidence": r.get("confidence"), **feats})
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[2] / "data" / "labelled_reps")
    args = ap.parse_args()
    s = get_settings()
    with pymongo.MongoClient(s.mongo_uri) as client:
        rows = rows_from(client[s.mongo_db].sessions.find({"labels.consent_at": {"$exists": True}, "status": "done", "demo": {"$ne": True}}))
    if not rows:
        raise SystemExit("No labelled reps yet. Label a session in the app first (docs/RECORDING_PROTOCOL.md).")
    args.out.mkdir(parents=True, exist_ok=True)
    with open(args.out / "reps.csv", "w", newline="") as f:
        w = csv.DictWriter(f, COLUMNS)
        w.writeheader()
        w.writerows(rows)
    about = {"synthetic": False, "labels": "given by the people who were filmed or filmed themselves; not checked by a coach",
             "exported_at": datetime.now(UTC).isoformat(), "features_version": FEATURES_VERSION, "reps": len(rows),
             "people": len({r["person"] for r in rows}), "clean": sum(r["clean"] for r in rows),
             "per_exercise": dict(Counter(r["exercise"] for r in rows)), "per_view": dict(Counter(r["view"] for r in rows))}
    (args.out / "about.json").write_text(json.dumps(about, indent=1))
    print(json.dumps(about, indent=1))


if __name__ == "__main__":
    main()
