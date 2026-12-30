// @vitest-environment jsdom
import "./setup";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { tokenStore } from "../lib/api";
import { AuthProvider, useAuth } from "../lib/auth";
import { loadRun, weekday, type Routine } from "../lib/plan";
import RoutinesPage from "../pages/Routines";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const today: Routine = { id: "b".repeat(24), name: "Core", days: [weekday()], created_at: "", last_run: { at: "2026-12-01T10:00:00Z", items_done: 1, runs: 3 },
  items: [{ exercise: "plank", sets: 2, target: 30, rest_s: 45 }, { exercise: "crunch", sets: 3, target: 12, rest_s: 45 }] };

function show(routines: Routine[], user: Record<string, unknown> = {}) {
  tokenStore.set("t");
  const sent: { method: string; url: string; body: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const method = init?.method ?? "GET";
    if (String(url).includes("/auth/me")) return json(200, { id: "u1", name: "A", email: "a@x", is_demo: false, ...user });
    if (method === "GET") return json(200, { items: routines });
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    sent.push({ method, url: String(url), body });
    return method === "DELETE" ? new Response(null, { status: 204 }) : json(201, { ...today, ...body, id: "c".repeat(24), last_run: null });
  });
  render(<AuthProvider><MemoryRouter initialEntries={["/routines"]}><Routes>
    <Route path="/routines" element={<LoggedIn />} /><Route path="/train" element={<p>train page</p>} />
  </Routes></MemoryRouter></AuthProvider>);
  return sent;
}
const LoggedIn = () => (useAuth().user ? <RoutinesPage /> : null);

afterEach(() => { vi.restoreAllMocks(); tokenStore.set(null); localStorage.clear(); });

it("marks today's routine and starts it on the Train page", async () => {
  show([{ ...today, id: "d".repeat(24), name: "Other", days: [] }, today]);
  const cards = await screen.findAllByTestId("routine");
  expect(cards[0]).toHaveAccessibleName("Core");                       // planned today comes first
  expect(within(cards[0]).getByTestId("today")).toBeInTheDocument();
  expect(within(cards[0]).getByText("2 × 30 s")).toBeInTheDocument();
  expect(within(cards[0]).getByTestId("last-run")).toHaveTextContent("1 of 2 exercises. Done 3 times.");
  fireEvent.click(within(cards[0]).getByTestId("start-routine"));
  expect(await screen.findByText("train page")).toBeInTheDocument();
  expect(loadRun("u1")).toMatchObject({ name: "Core", index: 0 });
});

it("creates a routine; switching to a timed exercise changes reps to seconds", async () => {
  const sent = show([]);
  fireEvent.click(await screen.findByTestId("new-routine"));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mine" } });
  fireEvent.click(screen.getByRole("button", { name: "Tue" }));
  fireEvent.click(screen.getByRole("button", { name: /Add exercise/ }));
  fireEvent.change(screen.getAllByLabelText("Exercise")[1], { target: { value: "plank" } });
  expect(screen.getByLabelText("Seconds")).toHaveValue(30);
  fireEvent.click(screen.getByRole("button", { name: "Save routine" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({ method: "POST", url: "/api/routines", body: { name: "Mine", days: [1], items: [
    { exercise: "squat", sets: 3, target: 10, rest_s: 60 }, { exercise: "plank", sets: 3, target: 30, rest_s: 60 }] } });
  expect(await screen.findByRole("article", { name: "Mine" })).toBeInTheDocument();
});

it("asks before deleting", async () => {
  const sent = show([today]);
  fireEvent.click(await screen.findByRole("button", { name: "Delete Core" }));
  expect(sent).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByTestId("routine")).toBeNull());
  expect(sent[0].method).toBe("DELETE");
});

it("the shared demo account can start but not change routines", async () => {
  show([today], { is_demo: true });
  expect(await screen.findByTestId("start-routine")).toBeEnabled();
  expect(screen.queryByTestId("new-routine")).toBeNull();
  expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
});
