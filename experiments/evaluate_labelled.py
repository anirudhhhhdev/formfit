"""Rules against the classifier on reps labelled by real people (B3).

    cd backend && python -m scripts.export_labels && cd ..
    python -m experiments.evaluate_labelled            # -> experiments/results/<time>-labelled_reps/

Question: does the learned model judge real reps better than the hand-written rules? Three judges:
  rules        rule score (what the app shows as the form score)
  served model the classifier trained on SYNTHETIC reps; reps it declines to score count as "no answer"
  retrained    logistic regression trained on the labelled reps themselves, tested only on people it has not
               seen (leave-one-person-out), so nobody is in training and test at once
ROC-AUC intervals come from resampling PEOPLE, not reps, because reps of one person resemble each other.
`per_fault` compares single faults: recall = share of the labelled faults the rules found, precision = share
of the rules' faults the person agrees with. Exercises without a classifier have no served model to judge.
Below the minimum amount of data the script stops instead of printing numbers that mean nothing.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, roc_auc_score
from sklearn.model_selection import LeaveOneGroupOut
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from ml.features import EXERCISE_FEATURES, FEATURES, NEUTRAL  # noqa: E402

MIN_PEOPLE, MIN_PER_CLASS = 3, 20


def auc(y, p):
    return float(roc_auc_score(y, p)) if len(set(y)) == 2 else None


def judge(y, p, people, threshold, seed=0) -> dict:
    """y: 1 = clean; p: probability-like score, NaN where the judge gave no answer."""
    ok = ~np.isnan(p)
    out = {"answered": round(float(ok.mean()), 3), "n": int(ok.sum())}
    y, p, people = y[ok], p[ok], people[ok]
    if len(set(y)) < 2:
        return out
    rng, boots, names = np.random.default_rng(seed), [], np.unique(people)
    for _ in range(1000):
        idx = np.concatenate([np.flatnonzero(people == x) for x in rng.choice(names, len(names))])
        a = auc(y[idx], p[idx])
        if a is not None:
            boots.append(a)
    return out | {"roc_auc": round(auc(y, p), 3), "roc_auc_95": [round(float(x), 3) for x in np.percentile(boots, [2.5, 97.5])],
                  "balanced_accuracy": round(float(balanced_accuracy_score(y, p >= threshold)), 3)}


def per_fault(rows: list[dict]) -> dict:
    """How often the rules and the person agree on each single fault."""
    said = [(set(r.get("label_faults", "").split()), set(r.get("rule_faults", "").split())) for r in rows]
    out = {}
    for fault in sorted(set().union(*(a | b for a, b in said))):
        both = sum(fault in a and fault in b for a, b in said)
        person, rules = sum(fault in a for a, _ in said), sum(fault in b for _, b in said)
        out[fault] = {"labelled": person, "found_by_rules": rules, "both": both,
                      "recall": round(both / person, 3) if person else None, "precision": round(both / rules, 3) if rules else None}
    return out


def evaluate(rows: list[dict]) -> dict:
    report = {}
    for ex in sorted({r["exercise"] for r in rows}):
        sub = [r for r in rows if r["exercise"] == ex and r["rule_score"] not in ("", None)]
        y = np.array([int(r["clean"]) for r in sub])
        people = np.array([r["person"] for r in sub])
        counts = {"reps": len(sub), "clean": int(y.sum()), "faulty": int(len(y) - y.sum()), "people": len(set(people))}
        if counts["people"] < MIN_PEOPLE or min(counts["clean"], counts["faulty"]) < MIN_PER_CLASS:
            report[ex] = counts | {"result": f"not enough data: needs {MIN_PEOPLE} people and {MIN_PER_CLASS} reps each of clean and faulty"}
            continue
        num = lambda v: np.nan if v in ("", None) else float(v)  # noqa: E731
        X = np.array([[num(r[c]) if not np.isnan(num(r[c])) else NEUTRAL[c] for c in EXERCISE_FEATURES.get(ex, FEATURES)] for r in sub])
        own = np.full(len(y), np.nan)
        for tr, te in LeaveOneGroupOut().split(X, y, people):
            if len(set(y[tr])) == 2:
                own[te] = make_pipeline(StandardScaler(), LogisticRegression(class_weight="balanced")).fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
        report[ex] = counts | {
            "per_fault": per_fault(sub),
            "rules": judge(y, np.array([num(r["rule_score"]) for r in sub]) / 100, people, 0.999),   # clean = no fault found
            "served_model": judge(y, np.array([num(r["model_score"]) for r in sub]) / 100, people, 0.5),
            "retrained_leave_one_person_out": judge(y, own, people, 0.5)}
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=ROOT / "data" / "labelled_reps")
    args = ap.parse_args()
    path = args.data / "reps.csv"
    if not path.exists():
        raise SystemExit(f"{path} does not exist. Run `python -m scripts.export_labels` in backend/ first.")
    with open(path) as f:
        report = evaluate(list(csv.DictReader(f)))
    print(json.dumps(report, indent=1))
    if not any("rules" in r for r in report.values()):
        raise SystemExit("No exercise has enough labelled reps yet, so no result was saved.")
    out = ROOT / "experiments" / "results" / f"{time.strftime('%Y%m%d-%H%M%S')}-labelled_reps"
    out.mkdir(parents=True)
    about = json.loads((args.data / "about.json").read_text())
    (out / "metrics.json").write_text(json.dumps({"dataset": about, "per_exercise": report}, indent=1))
    print("saved", out)


if __name__ == "__main__":
    main()
