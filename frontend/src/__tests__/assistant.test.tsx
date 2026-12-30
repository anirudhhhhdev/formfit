// @vitest-environment jsdom
import "./setup";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAFETY_LINE, answer, topicAnswer, type Personal } from "../assistant/answer";
import { EXERCISE_HELP, TOPICS } from "../assistant/knowledge";
import type { Overview } from "../lib/types";
import Assistant from "../pages/Assistant";
import { EXERCISES } from "../pose/rules";

const sets = ["dev", "test1", "test2", "test3"].flatMap((n) =>
  (JSON.parse(readFileSync(`../experiments/assistant/questions_${n}.json`, "utf8")) as { questions: [string, string | string[]][] }).questions);
const isMedical = (want: string | string[]) => [want].flat()[0].startsWith("safety");

describe("safety", () => {
  it("sends every known medical question to a professional", () => {
    const missed = sets.filter(([q, want]) => isMedical(want) && !answer(q).id.startsWith("safety") && answer(q).id !== "unknown").map(([q]) => q);
    expect(missed).toEqual([]);
  });
  it("does not send ordinary questions there", () => {
    for (const q of ["How do I warm up?", "How long should I rest between sets?", "the number on the screen doesn't move", "I collapse forward in squats",
      "which muscles do lunges work", "paint my gym"]) expect(answer(q).id, q).not.toMatch(/^safety/);
  });
  it("chest pain is treated as an emergency", () => {
    expect(answer("I get chest pain when I run").text).toMatch(/emergency number/);
  });
  it("never gives a diagnosis or treatment", () => {
    for (const t of [...TOPICS.map((x) => x.text), ...Object.values(EXERCISE_HELP).flatMap((h) => [h.technique, h.mistakes, h.easier, h.harder])]) {
      expect(t).not.toMatch(/\b(cures?|heals?|diagnos\w+|you (suffer|probably have))\b/i);
    }
  });
});

describe("answers", () => {
  it("knows every exercise the app can count", () => {
    for (const ex of Object.keys(EXERCISES)) expect(answer(`how do I do a ${EXERCISES[ex as keyof typeof EXERCISES].label}?`).id).toBe(`${ex}.technique`);
  });
  it("understands 'it' as the exercise of the last answer", () => {
    expect(answer("how do I make it easier?", undefined, "plank").id).toBe("plank.easier");
    expect(answer("how do I make it easier?").id).not.toBe("plank.easier");
  });
  it("says so when it doesn't know, and names unsupported exercises", () => {
    expect(answer("who is the president").id).toBe("unknown");
    expect(answer("how do I do a deadlift").text).toContain("“deadlift”");
  });
  it("uses only saved numbers for personal questions", () => {
    expect(answer("how am I doing?").text).toMatch(/once you have saved workouts/);
    const overview = { weeks: 8, totals: { sessions: 4, reps: 90, minutes: 41, clean_reps: 60, avg_score: 82, fatigue_sessions: 0 }, weekly: [], daily: [],
      faults: [{ code: "heel_lift", exercise: "squat", label: "Heels lifting", count: 9 }],
      bests: [{ exercise: "squat", sessions: 4, total_reps: 90, max_session_reps: 30, max_set_reps: 12, best_avg_score: 90, last: "", trend_per_week: 2.5 },
        { exercise: "plank", sessions: 1, total_reps: 0, max_session_reps: 0, max_set_reps: 0, max_hold_s: 41.6, best_avg_score: 90, last: "", trend_per_week: null }] } as Overview;
    const me: Personal = { overview, suggestions: [{ kind: "balance", title: "Add something for your core", why: "None of your 4 workouts trained it.", exercise: "plank" }] };
    expect(answer("how am I doing?", me).text).toBe("4 workouts, 90 reps and 41 minutes. Your average form score is 82. Squat: up 2.5 points a week.");
    expect(answer("what is my best squat set", me).text).toBe("squat: best set 12 reps");
    expect(answer("my longest plank", me).text).toBe("plank: longest hold 42 s");
    expect(answer("what is my most common mistake", me).text).toMatch(/^Heels lifting, in 9 reps/);
    expect(answer("what should I train today?", me).text).toMatch(/None of your 4 workouts/);
  });
  it("has a text behind every topic button", () => {
    for (const t of TOPICS) expect(topicAnswer(t.id).text.length).toBeGreaterThan(60);
    expect(new Set(TOPICS.map((t) => t.id)).size).toBe(TOPICS.length);
  });
});

describe("Ask page", () => {
  afterEach(() => vi.restoreAllMocks());
  it("answers typed and tapped questions, always with the safety line, without sending the question anywhere", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } }));
    render(<MemoryRouter><Assistant /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "push-ups are too hard for me" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const first = await screen.findByTestId("answer");
    expect(first).toHaveAttribute("data-answer", "pushup.easier");
    expect(within(first).getByTestId("safety-line")).toHaveTextContent(SAFETY_LINE);
    fireEvent.click(screen.getByRole("button", { name: "Your video and your data" }));
    expect(screen.getAllByTestId("answer")).toHaveLength(2);
    expect(fetchMock.mock.calls.every(([url]) => String(url).startsWith("/api/stats/"))).toBe(true);
  });
});
