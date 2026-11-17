'use client';

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Field, I, inputCls, LinkRow, PageHeader, Shell, Sheet } from "../components/ds";
import { User, useSession } from "../components/useSession";
import { changePinApi, getAccessToken, logoutApi, setAuthTokens } from "../core/authApi";
import {
  getPushPublicKey,
  sendPushTestApi,
  subscribePushApi,
  unsubscribePushApi,
} from "../core/pushApi";

type ProfileSheet = "datos" | "pin" | null;

async function fileToCompressedDataUrl(file: File): Promise<string> {
  const img = document.createElement("img");
  const url = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    img.onload = () => {
      const max = 256;
      const { width, height } = img;
      const scale = Math.min(1, max / Math.max(width, height));
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("No canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
      URL.revokeObjectURL(url);
      resolve(dataUrl);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No image"));
    };

    img.src = url;
  });
}

function Avatar({ user }: { user: User }) {
  const initials = useMemo(() => {
    const parts = (user.name ?? "").split(/[^\p{L}]+/u).filter(Boolean);
    return ((parts[0]?.[0] ?? "U") + (parts[1]?.[0] ?? "")).toUpperCase();
  }, [user.name]);

  if (user.avatarDataUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={user.avatarDataUrl} alt="" className="h-24 w-24 rounded-full object-cover" />;
  }
  return (
    <div className="flex h-24 w-24 items-center justify-center rounded-full bg-slate-100 text-[32px] font-extrabold text-[#0f2a44]">
      {initials}
    </div>
  );
}

function base64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export default function PerfilPage() {
  const router = useRouter();
  const { users, activeUser, saveUsers } = useSession();
  const me = activeUser;
  const [saving, setSaving] = useState(false);
  const [pushReady, setPushReady] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [sheet, setSheet] = useState<ProfileSheet>(null);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPin2, setNewPin2] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinMessage, setPinMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    async function detectPush() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      setPushReady(true);
      setPushEnabled(Boolean(existing));
    }
    void detectPush();
  }, []);

  if (!me) {
    return (
      <Shell>
        <PageHeader title="Mi perfil" />
        <p className="text-[17px] text-slate-600">No has entrado. <Link className="font-bold text-[#0f2a44] underline" href="/login">Entrar</Link></p>
      </Shell>
    );
  }

  function updateMe(patch: Partial<User>) {
    const next = users.map((u) => (u.id === me.id ? { ...u, ...patch } : u));
    saveUsers(next);
  }

  async function onPickAvatar(file: File | null) {
    if (!file) return;
    try {
      setSaving(true);
      const dataUrl = await fileToCompressedDataUrl(file);
      updateMe({ avatarDataUrl: dataUrl });
    } catch {
      alert("No pude procesar la foto. Prueba con otra más pequeña.");
    } finally {
      setSaving(false);
    }
  }

  async function changeMyPin() {
    setPinMessage(null);
    const next = newPin.trim();
    if (!currentPin.trim()) return setPinMessage({ ok: false, text: "Escribe tu PIN actual." });
    if (!/^\d{6,8}$/.test(next)) return setPinMessage({ ok: false, text: "El PIN nuevo debe tener entre 6 y 8 números." });
    if (next !== newPin2.trim()) return setPinMessage({ ok: false, text: "Los dos PIN nuevos no son iguales." });
    setPinBusy(true);
    try {
      const result = await changePinApi({ token: getAccessToken(), currentPin: currentPin.trim(), newPin: next });
      setAuthTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
      setCurrentPin("");
      setNewPin("");
      setNewPin2("");
      setPinMessage({ ok: true, text: "PIN cambiado. Úsalo la próxima vez que entres." });
    } catch (e) {
      setPinMessage({ ok: false, text: e instanceof Error ? e.message : "No se pudo cambiar el PIN." });
    } finally {
      setPinBusy(false);
    }
  }

  async function onLogout() {
    await logoutApi();
    router.push("/login");
  }

  async function enablePush() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      alert("Este navegador no permite notificaciones. Prueba con Chrome o con la app instalada.");
      return;
    }
    try {
      setPushBusy(true);
      const reg = await navigator.serviceWorker.ready;
      setPushReady(true);
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await subscribePushApi(existing);
        setPushEnabled(true);
        return;
      }
      const publicKey = await getPushPublicKey();
      const applicationServerKey = base64ToUint8Array(publicKey) as unknown as BufferSource;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
      await subscribePushApi(sub);
      setPushEnabled(true);
    } catch {
      alert("No se pudo activar notificaciones. Revisa los permisos del navegador.");
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    try {
      setPushBusy(true);
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushApi(sub.endpoint);
        await sub.unsubscribe();
      }
      setPushEnabled(false);
    } catch {
      alert("No se pudo desactivar notificaciones.");
    } finally {
      setPushBusy(false);
    }
  }

  async function sendTestPush() {
    try {
      setPushBusy(true);
      await sendPushTestApi();
      alert("Enviado. Si no llega, revisa permisos de notificación.");
    } catch {
      alert("No se pudo enviar la prueba.");
    } finally {
      setPushBusy(false);
    }
  }

  const roleText = (me.roles ?? []).join(", ");

  return (
    <Shell>
      <PageHeader title="Mi perfil" />

      <div className="flex flex-col items-center pb-6 pt-2 text-center">
        <Avatar user={me} />
        <p className="mt-3 text-[24px] font-extrabold tracking-tight text-[#0f2a44]">{me.name}</p>
        <p className="text-[17px] text-slate-600">{roleText}{me.login ? ` · usuario «${me.login}»` : ""}</p>
        <label className="mt-2 cursor-pointer text-[16px] text-slate-600 underline underline-offset-4">
          {saving ? "Guardando foto…" : "Cambiar foto"}
          <input type="file" accept="image/*" className="hidden" disabled={saving} onChange={(e) => void onPickAvatar(e.target.files?.[0] ?? null)} />
        </label>
      </div>

      <div className="border-t border-slate-200">
        <LinkRow icon="phone" label="Mis datos" onClick={() => setSheet("datos")} />
        <LinkRow icon="settings" label="Cambiar PIN" onClick={() => { setPinMessage(null); setSheet("pin"); }} />
        <div className="flex items-center gap-4 border-b border-slate-200 py-4 text-[18px] text-[#0f2a44]">
          <I name="bell" className="h-7 w-7 shrink-0" />
          <span className="flex-1">
            Notificaciones
            {!pushReady && <span className="block text-[14px] text-slate-500">Este navegador no las permite. Instala la app o usa Chrome.</span>}
            {pushEnabled && (
              <button type="button" onClick={() => void sendTestPush()} disabled={pushBusy} className="block text-[14px] text-slate-500 underline underline-offset-2">
                Enviar una de prueba
              </button>
            )}
          </span>
          <button type="button" role="switch" aria-checked={pushEnabled} aria-label="Notificaciones"
            disabled={pushBusy} onClick={() => void (pushEnabled ? disablePush() : enablePush())}
            style={{ minHeight: 32 }}
            className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-50 ${pushEnabled ? "bg-green-600" : "bg-slate-300"}`}>
            <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${pushEnabled ? "left-7" : "left-1"}`} />
          </button>
        </div>
        <LinkRow icon="logout" label="Cerrar sesión" onClick={() => void onLogout()} />
      </div>

      <Sheet open={sheet === "datos"} title="Mis datos" onClose={() => setSheet(null)}>
        <div className="space-y-4">
          <Field label="Teléfono">
            <input className={inputCls} value={me.phone ?? ""} onChange={(e) => updateMe({ phone: e.target.value })} inputMode="tel" />
          </Field>
          <Field label="Email">
            <input className={inputCls} value={me.email ?? ""} onChange={(e) => updateMe({ email: e.target.value })} inputMode="email" />
          </Field>
          <Field label="Notas">
            <textarea className={inputCls} rows={3} value={me.extra ?? ""} onChange={(e) => updateMe({ extra: e.target.value })} placeholder="Algo útil sobre ti o tu puesto" />
          </Field>
          <p className="text-[15px] text-slate-500">Se guarda en este dispositivo. Para cambiar tu nombre o tu puesto, pídeselo a Administración.</p>
          <Button full onClick={() => setSheet(null)}>Hecho</Button>
        </div>
      </Sheet>

      <Sheet open={sheet === "pin"} title="Cambiar PIN" onClose={() => setSheet(null)}>
        <div className="space-y-4">
          <p className="text-[16px] text-slate-600">Entre 6 y 8 números. Nada de 123456 ni 111111.</p>
          <Field label="PIN actual">
            <input type="password" inputMode="numeric" autoComplete="current-password" className={inputCls} value={currentPin} onChange={(e) => setCurrentPin(e.target.value)} />
          </Field>
          <Field label="PIN nuevo">
            <input type="password" inputMode="numeric" autoComplete="new-password" className={inputCls} value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
          </Field>
          <Field label="Repite el PIN nuevo">
            <input type="password" inputMode="numeric" autoComplete="new-password" className={inputCls} value={newPin2} onChange={(e) => setNewPin2(e.target.value.replace(/\D/g, "").slice(0, 8))} />
          </Field>
          {pinMessage && (
            <p className={`rounded-xl px-4 py-3 text-[16px] font-semibold ${pinMessage.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"}`}>{pinMessage.text}</p>
          )}
          <Button full onClick={() => void changeMyPin()} disabled={pinBusy}>{pinBusy ? "Guardando…" : "Guardar PIN nuevo"}</Button>
        </div>
      </Sheet>
    </Shell>
  );
}
