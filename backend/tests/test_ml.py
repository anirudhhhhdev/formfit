import re
from pathlib import Path

import numpy as np
from app.services.analytics import change_point, detect_fatigue, fatigue_index, trend_per_week
from app.services.form_model import get_model
from ml import rules
from ml.features import FEATURES, NEUTRAL, vector
from ml.simulate import generate, simulate_rep


def test_vector_fills_missing_and_nan():
    v = vector({"min_angle": 80, "rom": float("nan"), "depth": "x"})
    assert len(v) == len(FEATURES)
    assert v[0] == 80 and v[FEATURES.index("rom")] == NEUTRAL["rom"] and v[FEATURES.index("depth")] == NEUTRAL["depth"]


def test_simulator_is_deterministic_and_balanced():
    X1, y1 = generate("squat", 300, seed=5)
    X2, y2 = generate("squat", 300, seed=5)
    assert np.array_equal(X1, X2) and np.array_equal(y1, y2)
    for ex in ["squat", "pushup", "curl", "press", "lunge"]:
        _, y = generate(ex, 400, seed=1)
        assert 0.1 < y.mean() < 0.8, ex


def test_simulated_shallow_squat_is_labelled_faulty():
    rng = np.random.default_rng(0)
    bad = [simulate_rep("squat", rng, fault_rate=0.9)[1] for _ in range(200)]
    good = [simulate_rep("squat", rng, fault_rate=0.0)[1] for _ in range(200)]
    assert np.mean(good) > np.mean(bad) + 0.3


def test_model_separates_good_and_faulty():
    m = get_model()
    assert m.ready
    rng = np.random.default_rng(99)
    for ex in ["squat", "curl", "pushup"]:
        feats, labels = [], []
        for _ in range(300):
            f, lab, _ = simulate_rep(ex, rng)
            feats.append(f)
            labels.append(lab)
        s = np.array([np.nan if v is None else v for v in m.score(ex, feats)], float)
        labels = np.array(labels)
        assert np.nanmean(s[labels == 1]) > np.nanmean(s[labels == 0]) + 30, ex
        assert np.isnan(s).mean() < 0.1, "too many synthetic reps flagged out-of-distribution"
    assert m.score("unknown", [{}]) == [None]


def test_fatigue_detected_on_clear_slowdown():
    reps = [{"con_s": 0.8, "rom": 110, "score": 95} for _ in range(6)]
    reps += [{"con_s": 1.6 + 0.05 * i, "rom": 85, "score": 65} for i in range(6)]
    for i, r in enumerate(reps):  # small jitter so variance is non-zero
        r["con_s"] += 0.02 * ((i % 3) - 1)
    out = detect_fatigue(reps)
    assert out["detected"] and out["onset_rep"] == 7
    assert out["slopes"]["con_s"] > 0 and out["slopes"]["rom"] < 0


def test_no_fatigue_on_steady_set_or_short_set():
    rng = np.random.default_rng(1)
    steady = [{"con_s": 0.9 + rng.normal(0, 0.05), "rom": 100 + rng.normal(0, 2), "score": 90} for _ in range(12)]
    assert not detect_fatigue(steady)["detected"]
    short = [{"con_s": 0.8, "rom": 100, "score": 90}, {"con_s": 3, "rom": 40, "score": 20}]
    out = detect_fatigue(short)
    assert not out["detected"] and len(out["index"]) == 2
    assert detect_fatigue([])["index"] == []


def test_fatigue_index_and_change_point():
    idx = fatigue_index([1, 1, 1, 2, 2, 2], [100] * 6, [90] * 6)
    assert np.allclose(idx[:3], 0) and np.all(idx[3:] > 0.3)
    k, shift, t = change_point(np.array([0, 0.01, 0, 0.5, 0.51, 0.5]))
    assert k == 3 and shift > 0.4 and t > 3


def test_trend_per_week():
    assert trend_per_week([0, 7, 14], [70, 75, 80]) == 5.0
    assert trend_per_week([0, 1], [1, 2]) is None


# rules.ts measures some values under another name or in percent
TS_FEATURE = {"minAngle": "min_angle", "maxAngle": "max_angle", "rom": "rom", "eccS": "ecc_s", "torsoLeanMax": "torso_lean_max",
              "torsoSway": "torso_sway", "hipLineMin": "hip_line_min", "valgusMin": "valgus_min", "elbowDriftMax": "elbow_drift_max",
              "depth": "depth", "heelRise": "heel_rise", "shinMax": "shin_max", "trunkWobble": "trunk_wobble"}


def _ts_checks() -> list[tuple[str, str, str, str, float]]:
    """(exercise, fault, expression, "min" or "max", limit) for every check listed in rules.ts."""
    ts = (Path(__file__).resolve().parents[2] / "frontend/src/pose/rules.ts").read_text()
    out, ex = [], None
    for line in ts.split("export const EXERCISES:")[1].splitlines():
        if m := re.match(r'\s+id: "(\w+)"', line):
            ex = m[1]
        if m := re.search(r'code: "(\w+)", part.*of: \(f\) => (.+?), (min|max): (-?[\d.]+)', line):
            out.append((ex, m[1], m[2], m[3], float(m[4])))
    return out


def test_python_rules_match_frontend_thresholds():
    checks = _ts_checks()
    assert {(ex, code) for ex, code, *_ in checks} == {(ex, c) for ex, f in rules.EXERCISE_FAULTS.items() if ex != "plank" for c in f}
    base = {**NEUTRAL, "min_angle": 0.0, "max_angle": 175.0, "ecc_s": 2.0, "torso_lean_max": 0.0, "torso_sway": 0.0, "hip_line_min": 180.0}
    for ex, code, expr, kind, limit in checks:
        python_code = "hip_sag" if code == "hip_pike" else code   # Python can't tell the direction
        if expr.startswith("90 - (f.torsoLeanMax"):                # crunch: height = 90 - (lean - sway)
            key, at = "torso_lean_max", lambda v: 90 - v
        else:
            key = TS_FEATURE[re.search(r"f\.(\w+)", expr)[1]]
            at = (lambda v: v / 100) if expr.startswith("100 *") else (lambda v: v)
        step = 0.01 * (1 if kind == "max" else -1)
        ok, bad = ({**base, key: at(limit - step)}, {**base, key: at(limit + step)})
        assert python_code not in rules.evaluate(ex, ok)[1], (ex, code)
        assert python_code in rules.evaluate(ex, bad)[1], (ex, code)


def test_penalties_match_frontend():
    from ml.features import FAULT_LABEL, FAULT_PENALTY
    ts = (Path(__file__).resolve().parents[2] / "frontend/src/pose/rules.ts").read_text()
    pairs = re.findall(r"(\w+): (\d+),", ts.split("PENALTY: Record")[1].split("};")[0])
    assert {k: int(v) for k, v in pairs} == FAULT_PENALTY
    assert set(FAULT_LABEL) == set(FAULT_PENALTY)
    score, faults = rules.evaluate("squat", {**NEUTRAL, "depth": -0.5, "torso_lean_max": 60})
    assert faults == ["shallow_depth", "forward_lean"] and score == 50