// @vitest-environment jsdom
import "./setup";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";

const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Opens a page of the app with a fake server, and records what is sent to it. */
function open(path: string, server: Record<string, () => Response>) {
  const sent: { path: string; body: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const p = String(url);
    if (init?.body) sent.push({ path: p, body: JSON.parse(String(init.body)) });
    return (server[p] ?? (() => json(404, {})))();
  });
  window.history.replaceState(null, "", path);
  render(<App />);
  return sent;
}

afterEach(() => vi.restoreAllMocks());

describe("forgotten password", () => {
  it("is offered only when the server can send emails", async () => {
    open("/login", { "/api/auth/options": () => json(200, { password_reset: true }) });
    expect(await screen.findByRole("link", { name: "Forgot your password?" })).toHaveAttribute("href", "/forgot-password");
  });

  it("is hidden otherwise", async () => {
    open("/login", { "/api/auth/options": () => json(200, { password_reset: false }) });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Forgot your password?")).toBeNull();
  });

  it("asks for a link without saying whether the account exists", async () => {
    const sent = open("/forgot-password", { "/api/auth/forgot-password": () => json(202, {}) });
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "asha@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send the link" }));
    expect(await screen.findByText(/If there is an account for/)).toHaveTextContent("asha@example.com");
    expect(sent).toEqual([{ path: "/api/auth/forgot-password", body: { email: "asha@example.com" } }]);
  });

  it("sets the new password and takes the token out of the address bar", async () => {
    const sent = open("/reset-password#the-secret-token", { "/api/auth/reset-password": () => json(204, null) });
    const field = await screen.findByLabelText("New password");
    expect(window.location.href).not.toContain("the-secret-token");
    fireEvent.change(field, { target: { value: "brandnew1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(await screen.findByText(/Your password is changed/)).toBeInTheDocument();
    expect(sent).toEqual([{ path: "/api/auth/reset-password", body: { token: "the-secret-token", new_password: "brandnew1" } }]);
  });

  it("explains an expired link and an incomplete one", async () => {
    open("/reset-password#old", { "/api/auth/reset-password": () => json(400, { detail: "This link has expired or was already used." }) });
    fireEvent.change(await screen.findByLabelText("New password"), { target: { value: "brandnew1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("expired");
  });

  it("explains a link without its token", async () => {
    open("/reset-password", {});
    expect(await screen.findByRole("alert")).toHaveTextContent("This link is incomplete");
  });
});
