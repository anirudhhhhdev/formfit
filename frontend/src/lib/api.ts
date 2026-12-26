import { trackRequest } from "./wake";

const TOKEN_KEY = "formfit.token";
const RETRY_EVERY_MS = 3000;
const RETRY_FOR_MS = 90_000;

export class ApiError extends Error {
  status: number;
  /** seconds from the Retry-After header (429, 503), if the server sent one */
  retryAfterS: number | null;
  constructor(status: number, message: string, retryAfterS: number | null = null) {
    super(message);
    this.status = status;
    this.retryAfterS = retryAfterS;
  }
}

export const tokenStore = {
  get: () => {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set: (t: string | null) => {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch { /* ignore */ }
  },
};

type ApiOptions = RequestInit & {
  json?: unknown;
  /** Keep trying while the sleeping server wakes up. Default: only for GET. Set it to true for a
   *  POST only when repeating that POST is harmless (signing in is; creating an account is not). */
  retry?: boolean;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The proxy gave up on a sleeping server, as opposed to our API answering with an error. */
const isProxyFailure = (res: Response) =>
  [502, 503, 504].includes(res.status) && !(res.headers.get("Content-Type") ?? "").includes("json");

async function fetchAwake(path: string, init: RequestInit, retry: boolean): Promise<Response> {
  const giveUpAt = Date.now() + RETRY_FOR_MS;
  for (;;) {
    let failure: unknown = null;
    try {
      const res = await fetch(path, init);
      if (!isProxyFailure(res)) return res;
      failure = new ApiError(res.status, "The server is not responding yet. Please try again in a minute.");
    } catch (e) {
      failure = navigator.onLine === false ? new Error("You are offline. Check your connection and try again.")
        : new Error("Could not reach the server. Please try again in a minute.", { cause: e });
      if (navigator.onLine === false) throw failure;
    }
    if (!retry || Date.now() + RETRY_EVERY_MS > giveUpAt) throw failure;
    await sleep(RETRY_EVERY_MS);
  }
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const answered = trackRequest();
  try {
    return await request<T>(path, opts);
  } finally {
    answered();
  }
}

async function request<T>(path: string, { json, retry, ...opts }: ApiOptions): Promise<T> {
  const headers = new Headers(opts.headers);
  const token = tokenStore.get();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body = opts.body;
  if (json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(json);
  }
  const res = await fetchAwake(path, { ...opts, headers, body }, retry ?? (opts.method ?? "GET") === "GET");
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = (data as { detail?: unknown }).detail;
    const msg = typeof detail === "string" ? detail
      : Array.isArray(detail) ? detail.map((d: { msg?: string }) => d.msg).join(", ")
      : `Request failed (${res.status})`;
    if (res.status === 401 && token) tokenStore.set(null);
    const after = Number(res.headers.get("Retry-After"));
    throw new ApiError(res.status, msg, Number.isFinite(after) && after > 0 ? after : null);
  }
  return data as T;
}
