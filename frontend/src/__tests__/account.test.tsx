// @vitest-environment jsdom
import "./setup";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tokenStore } from "../lib/api";
import { AuthProvider } from "../lib/auth";
import Account from "../pages/Account";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function renderAs(user: Record<string, unknown>) {
  tokenStore.set("t");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(json(200, user));
  return render(<AuthProvider><MemoryRouter><Account /></MemoryRouter></AuthProvider>);
}

afterEach(() => { vi.restoreAllMocks(); tokenStore.set(null); });

describe("Account page", () => {
  it("only enables deletion after typing DELETE", async () => {
    renderAs({ id: "1", name: "Asha", email: "a@x", is_demo: false });
    const btn = await screen.findByRole("button", { name: "Delete my account" });
    expect(btn).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "delete" } });
    expect(btn).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Type DELETE to confirm"), { target: { value: "DELETE" } });
    await waitFor(() => expect(btn).toBeEnabled());
  });

  it("locks every account action for the shared demo account", async () => {
    renderAs({ id: "1", name: "Demo Athlete", email: "demo@formfit.app", is_demo: true });
    expect(await screen.findByText(/shared demo account/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change password" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sign out everywhere" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download JSON" })).toBeEnabled();
  });
});
