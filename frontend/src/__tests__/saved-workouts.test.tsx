// @vitest-environment jsdom
// On the live site the Routines page was opened 0.3 s before the last workout had been saved, and kept saying "Not done yet".
import "./setup";
import "fake-indexeddb/auto";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { AuthProvider } from "../lib/auth";
import { workouts } from "../lib/workout-store";
import { syncWorkout } from "../lib/workout-sync";
import History from "../pages/History";
import Progress from "../pages/Progress";
import Routines from "../pages/Routines";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const routine = (done: boolean) => ({ id: "a", name: "Legs", days: [], created_at: "", items: [{ exercise: "squat", sets: 1, target: 2, rest_s: 0 }],
  last_run: done ? { at: "2026-12-01T10:00:00Z", items_done: 1, runs: 1 } : null });

/** A server on which the workout is only visible after /finish. */
function slowServer() {
  let finished = false;
  const loads: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/finish")) { finished = true; return json({ id: "s1" }); }
    if (init?.method === "POST") return json({ id: "s1" });
    loads.push(url);
    if (url.startsWith("/api/routines")) return json({ items: [routine(finished)] });
    return new Promise(() => undefined);   // the other pages: only count how often they ask
  });
  return loads;
}

async function saveWorkout() {
  const w = { ...workouts.create("u1", "squat"), finishedAt: Date.now() };
  await workouts.save(w);
  await act(async () => { await syncWorkout(w.localId); });
}

afterEach(() => { vi.restoreAllMocks(); });

it("Routines shows a workout that was saved after the page was opened", async () => {
  slowServer();
  render(<AuthProvider><MemoryRouter><Routines /></MemoryRouter></AuthProvider>);
  expect(await screen.findByTestId("last-run")).toHaveTextContent("Not done yet.");
  await saveWorkout();
  await waitFor(() => expect(screen.getByTestId("last-run")).toHaveTextContent("1 of 1 exercises"));
});

it.each([["History", History, "/api/sessions?"], ["Progress", Progress, "/api/stats/overview"]])(
  "%s loads again after a workout was saved", async (_, Page, url) => {
    const loads = slowServer();
    render(<MemoryRouter><Page /></MemoryRouter>);
    const asked = () => loads.filter((u) => u.startsWith(url)).length;
    await waitFor(() => expect(asked()).toBe(1));
    await saveWorkout();
    await waitFor(() => expect(asked()).toBe(2));
  });
