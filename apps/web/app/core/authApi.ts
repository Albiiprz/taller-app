const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api";

export const ACCESS_TOKEN_KEY = "taller_access_token_v1";
export const REFRESH_TOKEN_KEY = "taller_refresh_token_v1";

export type AuthUser = {
  id: string;
  name: string;
  role: string;
  roles?: string[];
  login: string;
};

export type AuthTokensResult = {
  mustChangePin: false;
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
};

export type AuthPinChangeResult = {
  mustChangePin: true;
  pinChangeToken: string;
  user: AuthUser;
};

export type AuthLoginResult = AuthTokensResult | AuthPinChangeResult;

type AuthRefreshResult = {
  accessToken: string;
  refreshToken: string;
};

const CONNECTION_ERROR = "No se pudo hablar con el sistema. Revisa internet o que el servidor esté encendido.";

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    if (Array.isArray(body?.message)) return body.message.join(", ");
    if (typeof body?.message === "string") return body.message;
  } catch {
    // ignore
  }
  return fallback;
}

export async function loginApi(input: {
  login: string;
  pin: string;
}): Promise<AuthLoginResult> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        login: input.login,
        pin: input.pin,
      }),
    });
  } catch {
    throw new Error(CONNECTION_ERROR);
  }

  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "No se pudo entrar ahora mismo."));
  }

  return (await res.json()) as AuthLoginResult;
}

/** Cambia el PIN. Sirve con el token temporal del login o con la sesión normal (Perfil). */
export async function changePinApi(input: {
  token: string;
  currentPin: string;
  newPin: string;
}): Promise<AuthTokensResult> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/change-pin`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.token}`,
      },
      body: JSON.stringify({ currentPin: input.currentPin, newPin: input.newPin }),
    });
  } catch {
    throw new Error(CONNECTION_ERROR);
  }
  if (res.status === 401) {
    throw new Error("Ha pasado demasiado tiempo. Vuelve a entrar.");
  }
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "No se pudo cambiar el PIN."));
  }
  return (await res.json()) as AuthTokensResult;
}

// Usuarios que ya entraron en este dispositivo (solo nombre y usuario, nunca el PIN).
const REMEMBERED_KEY = "taller_remembered_logins_v1";

export type RememberedLogin = { name: string; login: string };

/** Lista de usuarios para elegir al entrar. Si falla, la pantalla deja escribir el usuario. */
export async function listLoginOptionsApi(): Promise<RememberedLogin[]> {
  try {
    const res = await fetch(`${API_BASE}/users/login-options`, { cache: "no-store" });
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: unknown };
    return Array.isArray(body?.data)
      ? body.data.filter((r): r is RememberedLogin => typeof r?.name === "string" && typeof r?.login === "string")
      : [];
  } catch {
    return [];
  }
}

export function getRememberedLogins(): RememberedLogin[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(REMEMBERED_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r): r is RememberedLogin => typeof r?.name === "string" && typeof r?.login === "string")
      .map((r) => ({ name: r.name, login: r.login }));
  } catch {
    return [];
  }
}

export function rememberLogin(entry: RememberedLogin) {
  const rest = getRememberedLogins().filter((r) => r.login !== entry.login);
  localStorage.setItem(REMEMBERED_KEY, JSON.stringify([{ name: entry.name, login: entry.login }, ...rest].slice(0, 12)));
}

export function forgetLogin(login: string) {
  const rest = getRememberedLogins().filter((r) => r.login !== login);
  localStorage.setItem(REMEMBERED_KEY, JSON.stringify(rest));
}

/** 401 que el refresh no arregla: borra la sesión y manda al login. */
export function handleSessionExpired(hadSession: boolean): never {
  clearAuthTokens();
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.assign(hadSession ? "/login?motivo=caducada" : "/login");
  }
  throw new Error("Tu sesión ha caducado. Vuelve a entrar.");
}

export function setAccessToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(ACCESS_TOKEN_KEY, token);
}

export function setRefreshToken(token: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(REFRESH_TOKEN_KEY, token);
}

export function setAuthTokens(input: { accessToken: string; refreshToken: string }) {
  setAccessToken(input.accessToken);
  setRefreshToken(input.refreshToken);
}

export function getAccessToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(ACCESS_TOKEN_KEY) ?? "";
}

export function getRefreshToken(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(REFRESH_TOKEN_KEY) ?? "";
}

export function clearAccessToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
}

export function clearAuthTokens() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

let refreshPromise: Promise<boolean> | null = null;

export async function refreshAccessToken(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return false;

    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) {
      clearAuthTokens();
      return false;
    }

    const data = (await res.json()) as AuthRefreshResult;
    setAuthTokens({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    });
    return true;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function logoutApi(): Promise<void> {
  const refreshToken = getRefreshToken();
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    // ignore
  } finally {
    clearAuthTokens();
  }
}
