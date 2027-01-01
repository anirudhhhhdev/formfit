"""B3: users label their own reps; export and evaluation keep people apart and never leak identities."""
import sys
import uuid
from pathlib import Path

import numpy as np
import pymongo
import pytest
from app.config import get_settings
from ml.features import FEATURES
from scripts.export_labels import rows_from

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from experiments.evaluate_labelled import evaluate  # noqa: E402


@pytest.fixture()
def session(client):
    email = f"lab{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"name": "Label", "email": email, "password": "secret123"})
    h = {"Authorization": f"Bearer {r.json()['token']}"}
    sid = client.post("/api/sessions", json={"exercise": "squat"}, headers=h).json()["id"]
    feats = {"min_angle": 80, "max_angle": 172, "rom": 92, "ecc_s": 1.2, "con_s": 0.9, "depth": 0.1}
    reps = [{"set": 1, "score": 100, "faults": [], "ecc_s": 1.2, "con_s": 0.9, "rom": 92, "t": 3.0 * (k + 1), "features": feats} for k in range(3)]
    client.post(f"/api/sessions/{sid}/finish", json={"reps": reps, "duration_s": 12}, headers=h)
    return sid, h


def put(client, session, labels, consent=True, **kw):
    return client.put(f"/api/sessions/{session[0]}/labels", json={"labels": labels, "consent": consent, **kw}, headers=session[1])


def test_labels_need_consent_and_can_be_withdrawn(client, session):
    labels = [{"i": 1, "faults": []}, {"i": 2, "faults": ["shallow_depth"]}]
    assert put(client, session, labels, consent=False).status_code == 422
    assert put(client, session, labels, view="diagonal", person=2).status_code == 200
    got = client.get(f"/api/sessions/{session[0]}", headers=session[1]).json()["labels"]
    assert got["reps"] == {"1": [], "2": ["shallow_depth"]} and got["view"] == "diagonal" and got["person"] == 2
    assert put(client, session, [], consent=False).status_code == 200
    assert "labels" not in client.get(f"/api/sessions/{session[0]}", headers=session[1]).json()


@pytest.mark.parametrize("label", [{"i": 9, "faults": []}, {"i": 1, "faults": ["hip_sag"]}, {"i": 1, "faults": ["nonsense"]}])
def test_wrong_labels_are_refused(client, session, label):
    assert put(client, session, [label]).status_code == 422   # unknown rep, fault of another exercise, unknown fault


def test_other_people_cannot_label(client, session, auth_headers):
    r = client.put(f"/api/sessions/{session[0]}/labels", json={"labels": [{"i": 1}], "consent": True}, headers=auth_headers)
    assert r.status_code == 404


def test_export_has_no_identity_and_only_labelled_reps(client, session):
    put(client, session, [{"i": 1, "faults": []}, {"i": 3, "faults": ["knee_valgus"]}])
    s = get_settings()
    with pymongo.MongoClient(s.mongo_uri) as c:
        doc = next(d for d in c[s.mongo_db].sessions.find({"labels": {"$exists": True}}) if str(d["_id"]) == session[0])
    rows = rows_from([doc, {**doc, "labels": {**doc["labels"], "person": 2}}])
    assert [(r["person"], r["rep"], r["clean"]) for r in rows] == [("p01", 1, 1), ("p01", 3, 0), ("p02", 1, 1), ("p02", 3, 0)]
    assert not any(str(doc["user_id"]) in str(v) for r in rows for v in r.values())


def _rows(people, per_class):
    """Made-up reps, only to test the calculation."""
    rng = np.random.default_rng(0)
    return [{"exercise": "curl", "person": f"p{p}", "clean": c, "rule_score": 100 if c else 70, "model_score": "",
             "min_angle": 50 + 30 * (1 - c) + rng.normal(0, 3), "max_angle": 170, "rom": 110, "ecc_s": 1.2, "con_s": 1,
             "torso_lean_max": 5, "torso_sway": 3, "elbow_drift_max": 10} for p in range(people) for c in (0, 1) for _ in range(per_class)]


def test_evaluation_refuses_small_data_and_splits_by_person():
    assert "not enough data" in evaluate(_rows(2, 30))["curl"]["result"]
    assert "not enough data" in evaluate(_rows(3, 3))["curl"]["result"]
    r = evaluate(_rows(4, 10))["curl"]
    assert r["rules"]["roc_auc"] == 1.0 and r["retrained_leave_one_person_out"]["roc_auc"] > 0.95
    assert r["served_model"] == {"answered": 0.0, "n": 0}


def test_evaluation_compares_single_faults_also_without_a_classifier():
    every_feature = dict.fromkeys(FEATURES, 1.0)
    rows = [{**every_feature, **r, "exercise": "lateral", "label_faults": "" if r["clean"] else "low_raise", "rule_faults": "low_raise" if k % 2 else ""}
            for k, r in enumerate(_rows(3, 10))]
    r = evaluate(rows)["lateral"]
    assert r["per_fault"] == {"low_raise": {"labelled": 30, "found_by_rules": 30, "both": 15, "recall": 0.5, "precision": 0.5}}
    assert r["served_model"]["n"] == 0 and "roc_auc" in r["rules"]


def test_a_page_on_another_domain_may_send_put(client):
    """Regression: the allowed methods had no PUT, so saving rep labels failed without the Vercel proxy."""
    from app.config import get_settings
    origin = get_settings().cors_origins.split(",")[0].strip()
    r = client.options("/api/sessions/x/labels", headers={"Origin": origin, "Access-Control-Request-Method": "PUT"})
    assert r.status_code == 200 and "PUT" in r.headers["access-control-allow-methods"]
