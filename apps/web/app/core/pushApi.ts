import { getAccessToken, handleSessionExpired, refreshAccessToken } from "./authApi";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api";

type Wrapped<T> = { statusCode: number; data: T; error?: string | null };

function unwrap<T>(payload: T | Wrapped<T>): T {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "statusCode" in (payload as Record<string, unknown>) &&
    "data" in (payload as Record<string, unknown>)
  ) {
    return (payload as Wrapped<T>).data;
  }
  return payload as T;
}

export async function apiFetch<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 401) {
      if (!retried && (await refreshAccessToken())) return apiFetch<T>(path, init, true);
      handleSessionExpired(Boolean(token));
    }
    throw new Error(`Error API ${res.status}`);
  }
  const payload = (await res.json()) as T | Wrapped<T>;
  return unwrap(payload);
}

export async function getPushPublicKey(): Promise<string> {
  const data = await apiFetch<{ publicKey: string }>("/notifications/push/public-key");
  return data.publicKey;
}

export async function subscribePushApi(sub: PushSubscription): Promise<void> {
  const json = sub.toJSON();
  await apiFetch("/notifications/push/subscribe", {
    method: "POST",
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      },
    }),
  });
}

export async function unsubscribePushApi(endpoint: string): Promise<void> {
  await apiFetch("/notifications/push/subscribe", {
    method: "DELETE",
    body: JSON.stringify({ endpoint }),
  });
}

export async function sendPushTestApi(): Promise<void> {
  await apiFetch("/notifications/push/test", { method: "POST", body: "{}" });
}


function base64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

let boundToken = "";

export type EstadoAvisos = "activos" | "pendiente" | "bloqueados" | "iphone-sin-instalar" | "no-soportado";

/** En qué punto están los avisos en este móvil u ordenador. */
export async function estadoAvisos(): Promise<EstadoAvisos> {
  if (typeof window === "undefined") return "no-soportado";
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !standalone ? "iphone-sin-instalar" : "no-soportado";
  }
  if (Notification.permission === "denied") return "bloqueados";
  if (Notification.permission !== "granted") return "pendiente";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return "pendiente";
  // El móvil puede estar compartido: los avisos van a quien ha entrado ahora (una vez por sesión).
  const token = getAccessToken();
  if (token && token !== boundToken) {
    boundToken = token;
    await subscribePushApi(sub).catch(() => undefined);
  }
  return "activos";
}

/** Pide permiso y apunta este dispositivo para recibir avisos. */
export async function activarAvisos(): Promise<EstadoAvisos> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return estadoAvisos();
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") return permiso === "denied" ? "bloqueados" : "pendiente";
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const key = await getPushPublicKey();
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64ToUint8Array(key) as unknown as BufferSource,
    });
  }
  await subscribePushApi(sub);
  return "activos";
}
