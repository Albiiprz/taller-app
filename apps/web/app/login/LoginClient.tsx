'use client';

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, I, inputCls } from "../components/ds";
import { Role, User, useSession } from "../components/useSession";
import {
  AuthTokensResult,
  changePinApi,
  clearAuthTokens,
  forgetLogin,
  getRememberedLogins,
  listLoginOptionsApi,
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

const labelClass = "mb-1.5 block text-[16px] font-semibold text-slate-700";
const pinCls = `${inputCls} text-center text-[26px] font-extrabold tracking-[0.4em]`;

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

  const [options, setOptions] = useState<RememberedLogin[]>([]);

  useEffect(() => {
    const list = getRememberedLogins();
    setRemembered(list);
    if (list[0]) setLogin(list[0].login);
    void listLoginOptionsApi().then((opts) => {
      setOptions(opts);
      if (opts.length > 0) setLogin((cur) => (opts.some((o) => o.login === cur) ? cur : ""));
    });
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

  const errorBox = error ? (
    <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-600" role="alert">{error}</p>
  ) : null;

  return (
    <div className="ds min-h-screen bg-white text-slate-900 lg:flex lg:items-center lg:justify-center lg:bg-slate-100 lg:py-10">
      <div className="w-full lg:max-w-md lg:overflow-hidden lg:rounded-2xl lg:bg-white lg:shadow-xl">
        {/* Cabecera azul con la marca */}
        <div className="flex flex-col items-center bg-[#0f2a44] px-6 pb-9 pt-12 text-white" style={{ paddingTop: "max(3rem, env(safe-area-inset-top))" }}>
          <I name="wrench" className="h-14 w-14" strokeWidth={1.6} />
          <p className="mt-4 text-[30px] leading-none tracking-tight">Talleres <b className="font-extrabold">MALU</b></p>
        </div>

        <div className="px-5 pb-10 pt-7 lg:px-8">
          {pinChange ? (
            <>
              <h1 className="text-[28px] font-extrabold tracking-tight text-[#0f2a44]">Elige tu PIN nuevo</h1>
              <p className="mt-2 text-[17px] text-slate-600">
                Hola, {pinChange.name}. Por seguridad tienes que cambiar tu PIN antes de seguir.
                Usa entre 6 y 8 números. Nada de 123456 ni 111111.
              </p>

              <label className={`mt-6 ${labelClass}`} htmlFor="pin-nuevo">PIN nuevo</label>
              <input id="pin-nuevo" className={pinCls} style={{ fontSize: 26 }} value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
                inputMode="numeric" type="password" autoComplete="new-password" autoFocus />

              <label className={`mt-4 ${labelClass}`} htmlFor="pin-nuevo-2">Repite el PIN nuevo</label>
              <input id="pin-nuevo-2" className={pinCls} style={{ fontSize: 26 }} value={newPin2}
                onChange={(e) => setNewPin2(e.target.value.replace(/\D/g, "").slice(0, 8))}
                onKeyDown={(e) => e.key === "Enter" && void submitNewPin()}
                inputMode="numeric" type="password" autoComplete="new-password" />

              {errorBox}

              <Button full size="lg" className="mt-6" disabled={busy} onClick={() => void submitNewPin()}>
                {busy ? "Guardando…" : "Guardar PIN y entrar"}
              </Button>
              <button type="button" className="mt-3 w-full py-3 text-[17px] text-slate-600" onClick={cancelPinChange} disabled={busy}>
                Cancelar
              </button>
            </>
          ) : (
            <>
              {motivo === "caducada" && (
                <p className="mb-5 rounded-xl bg-amber-50 px-4 py-3 text-[16px] font-semibold text-amber-700">
                  Tu sesión ha caducado. Vuelve a entrar.
                </p>
              )}

              {options.length > 0 ? (
                <>
                  <label className={labelClass} htmlFor="login-usuario">¿Quién eres?</label>
                  <select id="login-usuario" className={`${inputCls} text-[19px] font-semibold text-[#0f2a44]`} value={login}
                    onChange={(e) => { setLogin(e.target.value); setError(""); if (e.target.value) pinRef.current?.focus(); }}>
                    <option value="">Elige tu nombre</option>
                    {options.map((o) => <option key={o.login} value={o.login}>{o.name}</option>)}
                  </select>
                </>
              ) : (
              <>
              {remembered.length > 0 && (
                <div className="mb-6">
                  <p className="text-[22px] font-extrabold tracking-tight text-[#0f2a44]">¿Quién eres?</p>
                  <div className="mt-2 border-t border-slate-200">
                    {remembered.map((r) => {
                      const on = login === r.login;
                      return (
                        <div key={r.login} className={`flex items-center border-b border-slate-200 ${on ? "bg-slate-50" : ""}`}>
                          <button type="button" onClick={() => pickRemembered(r)}
                            className="flex flex-1 items-center gap-4 px-2 py-4 text-left">
                            <I name="user" className="h-7 w-7 shrink-0 text-[#0f2a44]" />
                            <span className={`flex-1 text-[19px] text-[#0f2a44] ${on ? "font-extrabold" : "font-semibold"}`}>{r.name}</span>
                            {on ? <I name="check" className="h-6 w-6 text-[#0f2a44]" strokeWidth={2.4} /> : <I name="chevron" className="h-6 w-6 text-slate-500" />}
                          </button>
                          <button type="button" onClick={() => forget(r)}
                            className="px-3 py-4 text-[22px] leading-none text-slate-400 hover:text-slate-700"
                            aria-label={`Olvidar a ${r.name} en este dispositivo`} title="Olvidar en este dispositivo">
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className={labelClass} htmlFor="login-usuario">Usuario</label>
              <div className="relative">
                <I name="user" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input id="login-usuario" className={`${inputCls} pl-11`} value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && pinRef.current?.focus()}
                  autoCapitalize="none" autoCorrect="off" autoComplete="username" spellCheck={false} />
              </div>
              </>
              )}

              <label className={`mt-4 ${labelClass}`} htmlFor="login-pin">PIN</label>
              <input id="login-pin" ref={pinRef} className={pinCls} style={{ fontSize: 26 }} placeholder="· · · · · ·" value={pin}
                onChange={(e) => setPin(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void submit()}
                inputMode="numeric" type="password" autoComplete="current-password" />

              {errorBox}

              <Button full size="lg" className="mt-6" disabled={busy} onClick={() => void submit()}>
                {busy ? "Entrando…" : "Entrar"}
              </Button>
              <p className="mt-5 text-center text-[15px] text-slate-500">¿Has olvidado tu PIN? Pide uno temporal a Administración.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
