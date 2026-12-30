import math
from datetime import datetime
from typing import Literal

from ml.features import EXTRA_FEATURES, FAULT_PENALTY, FEATURES
from ml.rules import EXERCISE_FAULTS, HOLD_FAULTS
from pydantic import BaseModel, Field, field_validator, model_validator

Exercise = Literal["squat", "pushup", "curl", "press", "lunge", "bridge", "crunch", "situp", "plank"]
HOLDS = frozenset(HOLD_FAULTS)   # exercises that are timed instead of counted


class SessionCreate(BaseModel):
    exercise: Exercise
    source: Literal["live", "upload"] = "live"
    # random id made by the browser: creating the same session twice (a retry) returns the first one
    client_id: str | None = Field(default=None, min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class RepIn(BaseModel):
    set: int = Field(ge=1, le=50)
    # None = the browser counted the rep but abstained from scoring it (low tracking confidence)
    score: int | None = Field(default=None, ge=0, le=100)
    confidence: float | None = Field(default=None, ge=0, le=1, description="rep tracking confidence")
    scored: bool | None = None
    abstain_reason: str | None = Field(default=None, max_length=120)
    faults: list[str] = Field(default_factory=list, max_length=12)
    ecc_s: float = Field(ge=0, le=30)
    con_s: float = Field(ge=0, le=30)
    rom: float = Field(ge=0, le=180)
    t: float = Field(ge=0, le=6 * 3600, description="seconds since session start")
    features: dict[str, float] = Field(default_factory=dict)
    # held exercises (plank) only: seconds in position, and how many of them with the hips in line
    hold_s: float | None = Field(default=None, gt=0, le=3600)
    good_s: float | None = Field(default=None, ge=0, le=3600)

    @field_validator("faults")
    @classmethod
    def known_faults(cls, v: list[str]) -> list[str]:
        bad = [f for f in v if f not in FAULT_PENALTY]
        if bad:
            raise ValueError(f"unknown fault codes: {bad[:3]}")
        return list(dict.fromkeys(v))

    @model_validator(mode="after")
    def consistent(self):
        if self.scored is None:
            self.scored = self.score is not None
        if not self.scored:
            self.score, self.faults = None, []
        elif self.score is None:
            raise ValueError("a scored rep needs a score")
        if self.good_s is not None and (self.hold_s is None or self.good_s > self.hold_s + 0.1):
            raise ValueError("good_s can't be longer than the hold")
        return self

    @field_validator("features")
    @classmethod
    def known_features(cls, v: dict[str, float]) -> dict[str, float]:
        return {k: round(float(x), 4) for k, x in v.items() if k in FEATURES + EXTRA_FEATURES and math.isfinite(x) and abs(x) < 1e4}


MAX_REPS = 500


class RepAt(RepIn):
    index: int = Field(ge=0, lt=MAX_REPS, description="0-based position of the rep in the session")


class RepBatch(BaseModel):
    reps: list[RepAt] = Field(min_length=1, max_length=50)


# Faults a user may report per exercise
LABEL_FAULTS = EXERCISE_FAULTS


class RepLabel(BaseModel):
    i: int = Field(ge=1, le=MAX_REPS, description="rep number as shown to the user, from 1")
    faults: list[str] = Field(default_factory=list, max_length=6, description="empty = a clean rep")


class LabelsIn(BaseModel):
    """What the user says about their own reps (B3). An empty list withdraws the labels and the consent."""
    labels: list[RepLabel] = Field(max_length=MAX_REPS)
    consent: bool = Field(description="the user agreed that these reps may be used to test and improve FormFit")
    view: Literal["side", "diagonal", "front"] = "side"
    person: int = Field(default=1, ge=1, le=50, description="who was filmed: 1 = the account owner, 2 = a friend, ...")


class SessionFinish(BaseModel):
    # None or empty: use the reps already sent through POST /api/sessions/{id}/reps
    reps: list[RepIn] | None = Field(default=None, max_length=MAX_REPS)
    duration_s: float = Field(ge=0, le=6 * 3600)


class SessionSummary(BaseModel):
    id: str
    exercise: Exercise
    source: str
    status: str
    started_at: datetime
    finished_at: datetime | None = None
    duration_s: float | None = None
    summary: dict | None = None
    fatigue: dict | None = None
