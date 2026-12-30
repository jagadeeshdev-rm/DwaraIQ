const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const TOKEN_KEY = "dwaraiq.tokens";

export type Tokens = { access: string; refresh: string };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const tokenStore = {
  get(): Tokens | null {
    try {
      const raw = localStorage.getItem(TOKEN_KEY);
      return raw ? (JSON.parse(raw) as Tokens) : null;
    } catch {
      return null;
    }
  },
  set(t: Tokens) {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
  },
};

async function raw(path: string, init: RequestInit, access?: string) {
  return fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(access ? { Authorization: `Bearer ${access}` } : {}),
    },
  });
}

async function refreshAccess(): Promise<string | null> {
  const t = tokenStore.get();
  if (!t) return null;
  const r = await raw("/auth/token/refresh", { method: "POST", body: JSON.stringify({ refresh: t.refresh }) });
  if (!r.ok) {
    tokenStore.clear();
    return null;
  }
  const data = (await r.json()) as { access: string };
  tokenStore.set({ ...t, access: data.access });
  return data.access;
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.detail === "string") return d.detail;
    const first = Object.entries(d)[0];
    if (first) return `${first[0]}: ${Array.isArray(first[1]) ? first[1][0] : String(first[1])}`;
  }
  return `Request failed (${status})`;
}

export async function api<T = unknown>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  let access = auth ? tokenStore.get()?.access : undefined;
  let res: Response;
  try {
    res = await raw(path, init, access);
    if (res.status === 401 && auth) {
      access = (await refreshAccess()) ?? undefined;
      if (access) res = await raw(path, init, access);
    }
  } catch {
    throw new ApiError(0, "Cannot reach the server. Is the API running on port 8000?");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) window.dispatchEvent(new Event("dwaraiq:expired"));
    throw new ApiError(res.status, errorMessage(data, res.status));
  }
  return data as T;
}

export const post = <T,>(path: string, body?: unknown, auth = true) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }, auth);
