"""Runs frontend/scripts/eval-assistant.ts (the assistant's real code) on the question sets of a config."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def run(cfg: dict, out: Path) -> dict:
    report = {"note": cfg["note"], "sets": {}}
    for name in cfg["question_sets"]:
        path = ROOT / "experiments" / "assistant" / f"questions_{name}.json"
        p = subprocess.run(["npx", "tsx", "scripts/eval-assistant.ts", str(path)], cwd=ROOT / "frontend",
                           capture_output=True, text=True, check=True, timeout=60)
        r = json.loads(p.stdout.strip().splitlines()[-1])
        (out / f"misses_{name}.json").write_text(json.dumps(r.pop("misses"), indent=1))
        report["sets"][name] = {"about": json.loads(path.read_text())["note"], **r}
        print(name, {k: r[k] for k in ("n", "correct", "wrong_answer", "medical_questions_referred", "medical_questions")})
    return report
