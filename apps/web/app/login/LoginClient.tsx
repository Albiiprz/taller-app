'use client';

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Role, User, useSession } from "../components/useSession";
import {
  AuthTokensResult,
  changePinApi,
  clearAuthTokens,
  forgetLogin,
  getRememberedLogins,
  loginApi,
  rememberLogin,
  RememberedLogin,
  setAuthTokens,
} from "../core/authApi";

const roleMap: Record<string, Role> = {
  "Administración": "Administración",
  "Oficina": "Oficina",
  "Jefe de Taller": "Jefe de Taller",
  "Técnico": "Técnico",
  "Contabilidad": "Contabilidad",
  "Inventario": "Inventario",
};

function mapRole(raw: string): Role | null {
  return roleMap[raw] ?? null;
}

function resolvePostLoginPath(roles: Role[]): string {
  const hasTech = roles.includes("Técnico");
  const hasOfficeFlow = roles.includes("Administración") || roles.includes("Oficina");
  if (hasTech && !hasOfficeFlow) return "/tecnico/simple";
  return "/inicio";
}

const inputClass =
  "mt-2 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 text-base font-semibold text-slate-900 outline-none focus:border-[color:var(--brand-navy)] focus:bg-white";
const pinInputClass =
  "mt-2 w-full rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 text-2xl font-extrabold tracking-[0.5em] text-slate-900 outline-none focus:border-[color:var(--brand-navy)] focus:bg-white";
const labelClass = "block text-sm font-extrabold uppercase tracking-widest text-slate-500";
const buttonClass =
  "mt-6 w-full rounded-2xl p-4 text-lg font-extrabold text-white shadow-lg active:scale-[0.98] transition-transform disabled:opacity-60";
const buttonStyle = { background: "linear-gradient(135deg, #0b2a4a 0%, #1a3a5c 100%)" };

type PinChangeStep = { token: string; currentPin: string; name: string };

export default function LoginClient({ motivo }: { motivo?: string }) {
  const router = useRouter();
  const { users, setActive, saveUsers } = useSession();

  const [remembered, setRemembered] = useState<RememberedLogin[]>([]);
  const [login, setLogin] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pinChange, setPinChange] = useState<PinChangeStep | null>(null);
  const [newPin, setNewPin] = useState("");
  const [newPin2, setNewPin2] = useState("");
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const list = getRememberedLogins();
    setRemembered(list);
    if (list[0]) setLogin(list[0].login);
  }, []);

  function pickRemembered(entry: RememberedLogin) {
    setLogin(entry.login);
    setError("");
    pinRef.current?.focus();
  }

  function forget(entry: RememberedLogin) {
    forgetLogin(entry.login);
    setRemembered(getRememberedLogins());
    if (login === entry.login) setLogin("");
  }

  function finishLogin(result: AuthTokensResult) {
    setAuthTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
    rememberLogin({ name: result.user.name, login: result.user.login });
    const mappedRoles: Role[] = [
      ...new Set(
        (Array.isArray(result.user.roles) && result.user.roles.length > 0
          ? result.user.roles
          : [result.user.role])
          .map((raw) => mapRole(raw))
          .filter((role): role is Role => Boolean(role)),
      ),
    ];
    const roles: Role[] = mappedRoles.length > 0 ? mappedRoles : ["Técnico"];
    const merged: User[] = [
      {
        id: result.user.id,
        name: result.user.name,
        roles,
        login: result.user.login,
        pin: "",
        isActive: true,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
      ...users.filter((u) => u.id !== result.user.id),
    ];
    saveUsers(merged);
    setActive(result.user.id);
    router.push(resolvePostLoginPath(roles));
  }

  async function submit() {
    setError("");
    const loginToSend = login.trim();
    const pinToSend = pin.trim();
    if (!loginToSend) {
      setError("Escribe tu usuario.");
      return;
    }
    if (!pinToSend) {
      setError("Escribe el PIN para entrar.");
      return;
    }

    setBusy(true);
    try {
      clearAuthTokens();
      const result = await loginApi({ login: loginToSend, pin: pinToSend });
      if (result.mustChangePin) {
        setPinChange({ token: result.pinChangeToken, currentPin: pinToSend, name: result.user.name });
        setPin("");
        return;
      }
      finishLogin(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo entrar ahora.");
    } finally {
      setBusy(false);
    }
  }

  async function submitNewPin() {
    if (!pinChange) return;
    setError("");
    const next = newPin.trim();
    if (!/^\d{6,8}$/.test(next)) {
      setError("El PIN nuevo debe tener entre 6 y 8 números.");
      return;
    }
    if (next !== newPin2.trim()) {
      setError("Los dos PIN no son iguales.");
      return;
    }
    setBusy(true);
    try {
      const result = await changePinApi({ token: pinChange.token, currentPin: pinChange.currentPin, newPin: next });
      finishLogin(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar el PIN.");
    } finally {
      setBusy(false);
    }
  }

  function cancelPinChange() {
    setPinChange(null);
    setNewPin("");
    setNewPin2("");
    setError("");
  }

  return (
    <main className="min-h-screen app-bg flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        {/* Logo + nombre del taller */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-3xl shadow-2xl"
            style={{ background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)" }}>
            <svg viewBox="0 0 24 24" className="h-10 w-10 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="3" width="15" height="13" rx="2"/>
              <path d="M16 8h4l3 5v3h-7V8Z"/>
              <circle cx="5.5" cy="18.5" r="2.5"/>
              <circle cx="18.5" cy="18.5" r="2.5"/>
            </svg>
          </div>
          <h1 className="text-3xl font-black text-white tracking-tight">Talleres MALU</h1>
          <p className="mt-2 text-sm font-semibold text-slate-400">
            {pinChange ? "Elige tu PIN nuevo" : "Escribe tu usuario y tu PIN"}
          </p>
        </div>

        {pinChange ? (
          <div className="rounded-3xl border border-white/10 bg-white/95 p-6 shadow-2xl backdrop-blur">
            <h2 className="text-xl font-black text-slate-900">Elige tu PIN nuevo</h2>
            <p className="mt-2 text-sm font-semibold text-slate-600">
              Hola, {pinChange.name}. Por seguridad tienes que cambiar tu PIN antes de seguir.
              Usa entre 6 y 8 números. Nada de 123456 ni 111111.
            </p>

            <label className={`mt-5 ${labelClass}`}>PIN nuevo</label>
            <input
              className={pinInputClass}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              inputMode="numeric"
              type="password"
              autoComplete="new-password"
              autoFocus
            />

            <label className={`mt-5 ${labelClass}`}>Repite el PIN nuevo</label>
            <input
              className={pinInputClass}
              value={newPin2}
              onChange={(e) => setNewPin2(e.target.value.replace(/\D/g, "").slice(0, 8))}
              onKeyDown={(e) => e.key === "Enter" && void submitNewPin()}
              inputMode="numeric"
              type="password"
              autoComplete="new-password"
            />

            {error && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            )}

            <button className={buttonClass} style={buttonStyle} disabled={busy} onClick={() => void submitNewPin()}>
              Guardar PIN y entrar
            </button>
            <button
              className="mt-3 w-full rounded-2xl p-3 text-sm font-extrabold text-slate-500"
              onClick={cancelPinChange}
              disabled={busy}
            >
              Cancelar
            </button>
          </div>
        ) : (
          <div className="rounded-3xl border border-white/10 bg-white/95 p-6 shadow-2xl backdrop-blur">
            {motivo === "caducada" && (
              <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800">
                Tu sesión ha caducado. Vuelve a entrar.
              </div>
            )}

            {remembered.length > 0 && (
              <div className="mb-5">
                <p className={labelClass}>Han entrado aquí</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {remembered.map((r) => (
                    <div
                      key={r.login}
                      className={`flex items-center rounded-2xl border-2 ${login === r.login ? "border-[color:var(--brand-navy)] bg-white" : "border-slate-200 bg-slate-50"}`}
                    >
                      <button
                        type="button"
                        className="py-2 pl-3 pr-2 text-sm font-extrabold text-slate-900"
                        onClick={() => pickRemembered(r)}
                      >
                        {r.name}
                      </button>
                      <button
                        type="button"
                        className="py-2 pl-1 pr-3 text-base font-extrabold text-slate-400"
                        aria-label={`Olvidar a ${r.name} en este dispositivo`}
                        title="Olvidar en este dispositivo"
                        onClick={() => forget(r)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <label className={labelClass} htmlFor="login-usuario">Usuario</label>
            <input
              id="login-usuario"
              className={inputClass}
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && pinRef.current?.focus()}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              spellCheck={false}
            />

            <label className={`mt-5 ${labelClass}`} htmlFor="login-pin">PIN</label>
            <input
              id="login-pin"
              ref={pinRef}
              className={pinInputClass}
              placeholder="· · · ·"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void submit()}
              inputMode="numeric"
              type="password"
              autoComplete="current-password"
            />

            {error && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            )}

            <button className={buttonClass} style={buttonStyle} disabled={busy} onClick={() => void submit()}>
              Entrar al taller
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
