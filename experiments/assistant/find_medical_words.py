"""Finds medical words for the assistant's safety check (frontend/src/assistant/medical-words.ts).

The words closest in meaning to a few medical seeds are looked up in the public GloVe vectors
(glove-wiki-gigaword-50, PDDL licence, https://github.com/piskvorky/gensim-data). The output was then
read by hand and words that also have an everyday or training meaning were taken out.

    python -m experiments.assistant.find_medical_words glove-wiki-gigaword-50.gz > candidates.txt
"""
import gzip
import re
import sys

import numpy as np

SEEDS = {
    "illness": "disease illness diabetes asthma arthritis cancer parkinson epilepsy hypertension infection pneumonia hepatitis",
    "symptom": "dizzy dizziness nausea vomiting fainting fever numbness headache cramps swelling seizures lightheaded",
    "injury": "injury sprain fracture tendon ligament hamstring dislocated ruptured concussion herniated torn",
    "treatment": "surgery medication antibiotics painkillers insulin chemotherapy transplant antidepressants steroids",
    "other": "pregnant pregnancy miscarriage anorexia bulimia overdose hangover appendix pacemaker",
}
READ, PER_GROUP, MIN_SIMILARITY = 100_000, 170, 0.62


def main(src: str) -> None:
    words, rows = [], []
    with gzip.open(src, "rt", encoding="utf-8") as f:
        next(f)
        for _, line in zip(range(READ), f):
            w, _, rest = line.partition(" ")
            if re.fullmatch(r"[a-z]{4,}", w):
                words.append(w)
                rows.append(np.array(rest.split(), dtype=np.float32))
    x = np.stack(rows)
    x /= np.linalg.norm(x, axis=1, keepdims=True)
    found: set[str] = set()
    for group, seeds in SEEDS.items():
        s = x[[words.index(w) for w in seeds.split() if w in words]]
        sim = np.sort(x @ s.T, axis=1)[:, -3:].mean(axis=1)     # close to at least three seeds, not just one
        top = [words[i] for i in np.argsort(-sim)[:PER_GROUP] if sim[i] > MIN_SIMILARITY]
        found |= set(top)
        print(f"# {group}: {len(top)}", file=sys.stderr)
    print(" ".join(sorted(found)))


if __name__ == "__main__":
    main(sys.argv[1])
