import type { Role } from "../components/useSession";

export type RouteKey =
  | "inicio"
  | "ordenes"
  | "ordenes_nueva"
  | "tecnico_simple"
  | "citas_nueva"
  | "citas_asistente"
  | "calendario"
  | "taller"
  | "inventario"
  | "avisos"
  | "perfil"
  | "usuarios"
  | "clientes"
  | "exportar";

const ALL_ROLES: Role[] = [
  "Administración",
  "Oficina",
  "Jefe de Taller",
  "Técnico",
  "Contabilidad",
  "Inventario",
];

const OFFICE: Role[] = ["Administración", "Oficina", "Jefe de Taller", "Contabilidad"];
const NOBODY: Role[] = []; // pantallas retiradas

const ROUTE_PERMISSIONS: Record<RouteKey, Role[]> = {
  inicio: OFFICE,
  ordenes: ALL_ROLES,
  ordenes_nueva: ["Administración", "Oficina", "Jefe de Taller"],
  tecnico_simple: ["Técnico", "Jefe de Taller", "Administración"],
  inventario: ALL_ROLES,
  clientes: OFFICE,
  perfil: ALL_ROLES,
  usuarios: ["Administración"],
  exportar: ["Administración", "Oficina"],
  avisos: NOBODY,
  taller: ALL_ROLES,
  calendario: ["Administración", "Oficina", "Jefe de Taller"],
  citas_nueva: ["Administración", "Oficina"],
  citas_asistente: ["Administración", "Oficina"],
};

export function canAccessRoute(userRoles: Role[], route: RouteKey): boolean {
  if (!Array.isArray(userRoles) || userRoles.length === 0) return false;
  const allowed = ROUTE_PERMISSIONS[route] ?? [];
  return userRoles.some((role) => allowed.includes(role));
}
