'use client';

import { useEffect, useMemo, useState } from "react";
import { Button, Empty, Field, I, inputCls, PageHeader, Shell, Sheet, Toast } from "../../components/ds";
import { Role, User, useSession } from "../../components/useSession";
import { createUser, listUsers, updateUser as updateUserApi } from "../../core/ordersApi";

const ALL_ROLES: Role[] = ["Administración", "Oficina", "Jefe de Taller", "Técnico", "Inventario", "Contabilidad"];

async function fileToCompressedDataUrl(file: File): Promise<string> {
  const img = document.createElement("img");
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    img.onload = () => {
      const max = 256;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("No canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No image"));
    };
    img.src = url;
  });
}

function normalizeLogin(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, "");
}

function roleFromApi(value: string): Role {
  return (ALL_ROLES as string[]).includes(value) ? (value as Role) : "Técnico";
}

function rolesFromApi(values?: string[], fallback?: string): Role[] {
  const source = Array.isArray(values) && values.length > 0 ? values : (fallback ? [fallback] : []);
  return [...new Set(source.map(roleFromApi))];
}

// Solo 3 perfiles: Oficina, Taller (internamente «Técnico») y Administración.
const ROLE_CHOICES: Array<{ value: Role; label: string; hint: string }> = [
  { value: "Oficina", label: "Oficina", hint: "Citas, presupuestos, firmas, inventario" },
  { value: "Técnico", label: "Taller", hint: "Mis trabajos: Empiezo y Terminado" },
  { value: "Administración", label: "Administración", hint: "Todo, más usuarios y exportar" },
];

function roleLabel(r: string): string {
  return r === "Técnico" ? "Taller" : r;
}

function RolePicker({ value, onChange }: { value: Role[]; onChange: (v: Role[]) => void }) {
  return (
    <div className="space-y-2">
      {ROLE_CHOICES.map((r) => {
        const on = value.includes(r.value);
        return (
          <button key={r.value} type="button"
            onClick={() => {
              const next = on ? value.filter((x) => x !== r.value) : [...value, r.value];
              onChange(next.length ? next : ["Técnico"]);
            }}
            className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left ${on ? "border-[#0f2a44] bg-[#0f2a44] text-white" : "border-slate-300 bg-white text-slate-700"}`}>
            <span>
              <span className="block text-[17px] font-semibold">{r.label}</span>
              <span className={`block text-[14px] ${on ? "text-white/80" : "text-slate-500"}`}>{r.hint}</span>
            </span>
            {on && <span className="text-[18px]">✓</span>}
          </button>
        );
      })}
    </div>
  );
}

function Initials({ user }: { user: User }) {
  if (user.avatarDataUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={user.avatarDataUrl} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />;
  }
  const parts = user.name.split(/[^\p{L}]+/u).filter(Boolean);
  const ini = ((parts[0]?.[0] ?? "U") + (parts[1]?.[0] ?? "")).toUpperCase();
  return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[16px] font-bold text-[#0f2a44]">{ini}</span>;
}

type Form = { name: string; login: string; roles: Role[]; phone: string; email: string; birthDate: string; extra: string; avatarDataUrl: string };
const EMPTY: Form = { name: "", login: "", roles: ["Técnico"], phone: "", email: "", birthDate: "", extra: "", avatarDataUrl: "" };

export default function UsuariosAdminPage() {
  const { users, saveUsers, hasRole } = useSession();
  const isAdmin = hasRole("Administración");
  const [loading, setLoading] = useState(false);
  const [mustChange, setMustChange] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState("");

  // Ventana de alta / edición
  const [editId, setEditId] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  // PIN temporal que escribe administración (nunca se ve el PIN actual de nadie)
  const [tempPin, setTempPin] = useState("");
  const [busy, setBusy] = useState(false);

  function flash(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  async function loadRemoteUsers() {
    setLoading(true);
    try {
      const rows = await listUsers({ includeInactive: true });
      const mapped: User[] = rows.map((u) => ({
        id: u.id,
        name: u.name,
        roles: rolesFromApi(u.roles, u.role),
        login: u.login,
        pin: "",
        avatarDataUrl: u.avatarDataUrl ?? "",
        phone: u.phone ?? "",
        email: u.email ?? "",
        birthDate: u.birthDate ?? "",
        extra: u.extra ?? "",
        isActive: u.isActive,
        createdAt: u.createdAt,
      }));
      saveUsers(mapped);
      setMustChange(Object.fromEntries(rows.map((u) => [u.id, Boolean(u.mustChangePin)])));
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudieron cargar los usuarios.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isAdmin) return;
    void loadRemoteUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const sorted = useMemo(() => [...users].sort((a, b) => a.name.localeCompare(b.name, "es")), [users]);
  // «tecnico» es la cuenta interna a la que llegan las citas de Google: no es una persona.
  const isInternal = (u: User) => u.login === "tecnico";
  const personas = sorted.filter((u) => u.isActive && !isInternal(u));
  const internas = sorted.filter((u) => u.isActive && isInternal(u));
  const desactivados = sorted.filter((u) => !u.isActive);
  const sinPin = personas.filter((u) => mustChange[u.id]).length;
  const editing = editId && editId !== "new" ? users.find((u) => u.id === editId) ?? null : null;

  function openNew() {
    setForm(EMPTY);
    setTempPin("");
    setEditId("new");
  }

  function openEdit(u: User) {
    setForm({
      name: u.name, login: u.login ?? "", roles: u.roles?.length ? u.roles : ["Técnico"],
      phone: u.phone ?? "", email: u.email ?? "", birthDate: u.birthDate ?? "", extra: u.extra ?? "", avatarDataUrl: u.avatarDataUrl ?? "",
    });
    setTempPin("");
    setEditId(u.id);
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function addUser() {
    const nm = form.name.trim();
    if (!nm) return alert("Falta el nombre.");
    if (!/^\d{4,8}$/.test(tempPin.trim())) return alert("El PIN temporal debe tener entre 4 y 8 números.");
    setBusy(true);
    try {
      await createUser({
        name: nm,
        role: form.roles[0] ?? "Técnico",
        roles: form.roles,
        login: normalizeLogin(form.login || nm),
        pin: tempPin.trim(),
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        birthDate: form.birthDate || undefined,
        extra: form.extra.trim() || undefined,
      });
      setEditId(null);
      flash(`${nm} creado. Tendrá que elegir su PIN al entrar.`);
      await loadRemoteUsers();
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo crear el usuario.");
    } finally {
      setBusy(false);
    }
  }

  async function saveUser(u: User, patch: Partial<Form> & { isActive?: boolean } = {}) {
    const next = { ...form, ...patch };
    const isActive = patch.isActive ?? u.isActive;
    setBusy(true);
    try {
      await updateUserApi({
        id: u.id,
        name: next.name.trim() || u.name,
        role: next.roles[0] ?? "Técnico",
        roles: next.roles,
        login: normalizeLogin(next.login || next.name),
        phone: next.phone || undefined,
        email: next.email || undefined,
        birthDate: next.birthDate || undefined,
        extra: next.extra || undefined,
        avatarDataUrl: next.avatarDataUrl || undefined,
        isActive,
      });
      saveUsers(users.map((x) => (x.id === u.id ? { ...x, ...next, isActive } : x)));
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function setTemporaryPin(u: User) {
    const value = tempPin.trim();
    if (!/^\d{4,8}$/.test(value)) return alert("El PIN temporal debe tener entre 4 y 8 números.");
    setBusy(true);
    try {
      await updateUserApi({ id: u.id, pin: value });
      setTempPin("");
      setMustChange((prev) => ({ ...prev, [u.id]: true }));
      flash(`PIN temporal puesto. ${u.name} tendrá que elegir uno nuevo al entrar.`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "No se pudo poner el PIN temporal.");
    } finally {
      setBusy(false);
    }
  }

  async function onPickAvatar(file: File | null) {
    if (!file) return;
    try {
      set("avatarDataUrl", await fileToCompressedDataUrl(file));
    } catch {
      alert("No pude usar esa foto. Prueba con otra más pequeña.");
    }
  }

  if (!isAdmin) {
    return (
      <Shell back="/inicio">
        <PageHeader title="Usuarios" />
        <Empty>Solo Administración puede gestionar usuarios.</Empty>
      </Shell>
    );
  }

  const sectionTitle = (t: string) => <p className="border-b border-slate-200 pb-1.5 pt-2 text-[17px] font-extrabold text-[#0f2a44]">{t}</p>;
  const basicFields = (
    <>
      <Field label="Nombre">
        <input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} />
      </Field>
      <Field label="Usuario para entrar" hint="Sin espacios ni tildes. Ej.: paco">
        <input className={inputCls} value={form.login} onChange={(e) => set("login", normalizeLogin(e.target.value))} autoCapitalize="none" autoComplete="off" />
      </Field>
    </>
  );
  const permisos = (
    <>
      {sectionTitle("Permisos")}
      <RolePicker value={form.roles} onChange={(v) => set("roles", v)} />
    </>
  );
  // Datos que casi no se usan: plegados para que la ficha sea corta.
  const otherFields = (withExtras: boolean) => (
    <details className="rounded-xl border border-slate-200 px-4 py-3">
      <summary className="cursor-pointer text-[17px] font-extrabold text-[#0f2a44]">Otros datos{" "}<span className="text-[15px] font-normal text-slate-500">· teléfono, email{withExtras ? ", foto y más" : ""}</span></summary>
      <div className="mt-4 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Teléfono">
          <input className={inputCls} value={form.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" />
        </Field>
        <Field label="Email">
          <input className={inputCls} value={form.email} onChange={(e) => set("email", e.target.value)} inputMode="email" />
        </Field>
      </div>
      {withExtras && editing && (
        <>
          <div className="flex items-center gap-4">
            <Initials user={{ ...editing, avatarDataUrl: form.avatarDataUrl }} />
            <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-[16px] font-semibold text-[#0f2a44]">
              Cambiar foto
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void onPickAvatar(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          <Field label="Fecha de nacimiento">
            <input type="date" className={inputCls} value={form.birthDate} onChange={(e) => set("birthDate", e.target.value)} />
          </Field>
          <Field label="Notas">
            <textarea className={inputCls} rows={2} value={form.extra} onChange={(e) => set("extra", e.target.value)} />
          </Field>
        </>
      )}
      </div>
    </details>
  );
  const userRow = (u: User) => (
    <button key={u.id} type="button" onClick={() => openEdit(u)} className="flex w-full items-center gap-4 border-b border-slate-200 py-4 text-left">
      <Initials user={u} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[19px] font-extrabold tracking-tight text-[#0f2a44]">{u.name}</span>
        <span className="block text-[16px] text-slate-600">
          <span className="block truncate">{isInternal(u) ? "Recibe las citas de Google Calendar" : [...new Set((u.roles ?? []).map(roleLabel))].join(", ")}</span>
          {u.isActive && !isInternal(u) && mustChange[u.id] && <span className="block text-amber-700">Tiene que elegir PIN</span>}
        </span>
      </span>
      <I name="chevron" className="h-6 w-6 shrink-0 text-slate-500" />
    </button>
  );

  return (
    <Shell back="/administracion">
      <PageHeader title="Usuarios"
        right={<Button icon="plus" onClick={openNew} className="hidden lg:inline-flex">Nuevo usuario</Button>} />

      {loading && users.length === 0 && <Empty>Cargando…</Empty>}

      {sinPin > 0 && (
        <p className="mb-2 rounded-xl bg-amber-50 px-4 py-3 text-[16px] text-amber-800">
          <b>{sinPin} de {personas.length}</b> todavía no han entrado con su nombre (tienen que elegir PIN). Cada persona debe entrar con su usuario para que se sepa quién hace cada cosa.
        </p>
      )}
      <p className="pt-3 text-[15px] font-bold uppercase tracking-wide text-slate-500">Personas · {personas.length}</p>
      <div>{personas.map(userRow)}</div>
      {internas.length > 0 && (
        <>
          <p className="pt-6 text-[15px] font-bold uppercase tracking-wide text-slate-500">Cuenta interna</p>
          <div>{internas.map(userRow)}</div>
        </>
      )}
      {desactivados.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-[15px] font-bold uppercase tracking-wide text-slate-500">Desactivados · {desactivados.length}</summary>
          <div className="opacity-70">{desactivados.map(userRow)}</div>
        </details>
      )}

      <Button icon="plus" full onClick={openNew} className="mt-6 lg:hidden">Nuevo usuario</Button>

      <Sheet open={editId === "new"} title="Nuevo usuario" onClose={() => setEditId(null)}>
        <div className="space-y-4">
          {sectionTitle("Datos básicos")}
          {basicFields}
          {permisos}
          {sectionTitle("Acceso")}
          <Field label="PIN temporal" hint="De 4 a 8 números. Al entrar la primera vez elegirá su propio PIN.">
            <input className={inputCls} value={tempPin} onChange={(e) => setTempPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
              inputMode="numeric" autoComplete="off" />
          </Field>
          {otherFields(false)}
          <Button full onClick={() => void addUser()} disabled={busy || !form.name.trim() || !tempPin.trim()}>
            {busy ? "Creando…" : "Crear usuario"}
          </Button>
        </div>
      </Sheet>

      <Sheet open={Boolean(editing)} title={editing?.name ?? ""} onClose={() => setEditId(null)}>
        {editing && (
          <div className="space-y-4">
            {isInternal(editing) && (
              <p className="rounded-xl bg-sky-50 px-4 py-3 text-[16px] text-sky-900">
                Cuenta interna: aquí llegan las citas de Google Calendar que no tienen técnico. No la desactives; reparte sus citas desde el calendario.
              </p>
            )}
            {sectionTitle("Datos básicos")}
            {basicFields}
            {permisos}
            {otherFields(true)}
            <Button full disabled={busy} onClick={async () => { if (await saveUser(editing)) { setEditId(null); flash("Guardado."); } }}>
              Guardar cambios
            </Button>

            {sectionTitle("Acceso y seguridad")}
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-[17px] font-bold text-[#0f2a44]">¿Ha olvidado su PIN?</p>
              <p className="mt-1 text-[15px] text-slate-600">Pon un PIN temporal. Al entrar tendrá que elegir uno nuevo. Nadie puede ver los PIN.</p>
              {mustChange[editing.id] && <p className="mt-1 text-[15px] font-semibold text-amber-700">Ahora mismo tiene que elegir PIN nuevo al entrar.</p>}
              <div className="mt-3 flex gap-2">
                <input className={`${inputCls} min-w-0 flex-1`} placeholder="4 a 8 números" value={tempPin}
                  onChange={(e) => setTempPin(e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" autoComplete="off" />
                <Button kind="outline" disabled={busy || !tempPin.trim()} onClick={() => void setTemporaryPin(editing)}>Poner</Button>
              </div>
            </div>

            {/* Borrar en la API solo desactiva: un único botón para no liar. */}
            <Button kind={editing.isActive ? "danger" : "outline"} full disabled={busy}
              onClick={() => void saveUser(editing, { isActive: !editing.isActive })}>
              {editing.isActive ? "Desactivar (ya no podrá entrar)" : "Activar otra vez"}
            </Button>
          </div>
        )}
      </Sheet>

      <Toast message={toast} />
    </Shell>
  );
}
