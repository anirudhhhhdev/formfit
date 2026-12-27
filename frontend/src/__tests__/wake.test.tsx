// @vitest-environment jsdom
import "./setup";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WakeBanner from "../components/WakeBanner";
import { ApiError, api } from "../lib/api";

const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const gateway = () => new Response("<html>timeout</html>", { status: 504, headers: { "Content-Type": "text/html" } });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("cold start", () => {
  it("shows the banner after 3 s and removes it when the API answers", async () => {
    let answer!: (r: Response) => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise((r) => { answer = r; }));
    render(<WakeBanner />);
    const p = api("/api/x");
    await act(() => vi.advanceTimersByTimeAsync(2900));
    expect(screen.queryByTestId("wake-banner")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByTestId("wake-banner")).toHaveTextContent("Waking up the free server");
    await act(async () => { answer(ok({ a: 1 })); await p; });
    expect(screen.queryByTestId("wake-banner")).toBeNull();
  });

  it("retries a GET when the proxy times out", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(gateway()).mockResolvedValueOnce(ok({ a: 1 }));
    const p = api("/api/x");
    await vi.advanceTimersByTimeAsync(3100);
    expect(await p).toEqual({ a: 1 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("does not repeat a POST unless it is marked safe to repeat", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async () => gateway());
    await expect(api("/api/auth/register", { method: "POST", json: {} })).rejects.toBeInstanceOf(ApiError);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("reports Retry-After on 429", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ detail: "slow down" }),
      { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "42" } }));
    await expect(api("/api/x")).rejects.toMatchObject({ status: 429, retryAfterS: 42, message: "slow down" });
  });
});
