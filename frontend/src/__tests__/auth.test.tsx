// @vitest-environment jsdom
import "./setup";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../lib/auth";
import { tokenStore } from "../lib/api";

function Who() {
  const { user, loading } = useAuth();
  return <p>{loading ? "loading" : user ? user.name : "signed out"}</p>;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("AuthProvider session restore", () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); tokenStore.set("t"); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); tokenStore.set(null); });

  it("keeps the token and retries when the server answers 503", async () => {
    const f = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(503, { detail: "The database is unavailable" }))
      .mockResolvedValueOnce(json(200, { id: "1", name: "Asha", email: "a@x" }));
    render(<AuthProvider><Who /></AuthProvider>);
    await vi.advanceTimersByTimeAsync(3500);
    await waitFor(() => expect(screen.getByText("Asha")).toBeInTheDocument());
    expect(f).toHaveBeenCalledTimes(2);
    expect(tokenStore.get()).toBe("t");
  });

  it("drops the token on 401", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(401, { detail: "Invalid or expired session" }));
    render(<AuthProvider><Who /></AuthProvider>);
    await waitFor(() => expect(screen.getByText("signed out")).toBeInTheDocument());
    expect(tokenStore.get()).toBeNull();
  });
});
