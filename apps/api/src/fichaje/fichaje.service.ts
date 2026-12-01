import { BadRequestException, Injectable, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/**
 * Fichajes a través de Tolday (registro oficial de jornada).
 *
 * La app del taller no guarda fichajes: llama por dentro del servidor a la
 * conexión privada de Tolday con su clave (TOLDAY_INTEGRATION_KEY). Cada
 * usuario del taller se enlaza con su ficha de Tolday (users.tolday_employee_id);
 * si aún no lo está, se enlaza solo cuando el correo de Tolday es
 * «<usuario>@talleres-malu.local» o coincide el nombre.
 */
type LiveState = 'out' | 'working' | 'break';
type ToldayState = { employeeId: string; fullName: string; state: LiveState; since: string | null; shiftStartedAt: string | null };
type ToldayEmployee = { id: string; fullName: string; email: string; status: string };

const ACCIONES = { entrada: 'clock_in', pausa: 'break_start', vuelta: 'break_end', salida: 'clock_out' } as const;
export type Accion = keyof typeof ACCIONES;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

@Injectable()
export class FichajeService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {}

  private readonly baseUrl = (process.env.TOLDAY_INTERNAL_URL ?? '').replace(/\/+$/, '');
  private readonly key = process.env.TOLDAY_INTEGRATION_KEY ?? '';

  async onModuleInit() {
    await this.db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS tolday_employee_id TEXT');
  }

  get configured() {
    return Boolean(this.baseUrl && this.key);
  }

  private async tolday<T>(path: string, init?: RequestInit): Promise<T> {
    if (!this.configured) throw new ServiceUnavailableException('El fichaje con Tolday no está configurado.');
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/integrations/v1${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException('Tolday no responde ahora. Inténtalo en un momento.');
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      if (res.status >= 500 || res.status === 401) throw new ServiceUnavailableException('Tolday no responde ahora. Inténtalo en un momento.');
      throw new BadRequestException(body.error || 'Ese fichaje no es posible ahora.');
    }
    return body;
  }

  /** Enlaza los usuarios del taller que aún no tienen ficha de Tolday. */
  private async autoLink() {
    const pending = await this.db.query<{ id: number; name: string; login_name: string | null }>(
      `SELECT id, name, login_name FROM users WHERE is_active = TRUE AND tolday_employee_id IS NULL`,
    );
    if (!pending.rows.length) return;
    const { employees } = await this.tolday<{ employees: ToldayEmployee[] }>('/employees');
    const active = employees.filter((e) => e.status === 'active');
    for (const u of pending.rows) {
      const byEmail = u.login_name ? active.find((e) => norm(e.email.split('@')[0] ?? '') === norm(u.login_name!)) : undefined;
      const byName = active.filter((e) => norm(e.fullName) === norm(u.name));
      const match = byEmail ?? (byName.length === 1 ? byName[0] : undefined);
      if (match) await this.db.query('UPDATE users SET tolday_employee_id = $2 WHERE id = $1 AND tolday_employee_id IS NULL', [u.id, match.id]);
    }
  }

  private async employeeIdOf(userId: number): Promise<string | null> {
    const res = await this.db.query<{ tolday_employee_id: string | null }>('SELECT tolday_employee_id FROM users WHERE id = $1', [userId]);
    if (res.rows[0]?.tolday_employee_id) return res.rows[0].tolday_employee_id;
    await this.autoLink();
    const again = await this.db.query<{ tolday_employee_id: string | null }>('SELECT tolday_employee_id FROM users WHERE id = $1', [userId]);
    return again.rows[0]?.tolday_employee_id ?? null;
  }

  private view(s: ToldayState | undefined) {
    return { estado: s?.state ?? 'out', desde: s?.since ?? null, entrada: s?.shiftStartedAt ?? null };
  }

  async mine(userId: number) {
    if (!this.configured) return { activo: false, enlazado: false, estado: 'out' as LiveState, desde: null, entrada: null };
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId) return { activo: true, enlazado: false, estado: 'out' as LiveState, desde: null, entrada: null };
    const { states } = await this.tolday<{ states: ToldayState[] }>(`/status?employeeIds=${employeeId}`);
    return { activo: true, enlazado: true, ...this.view(states[0]) };
  }

  async clock(userId: number, accion: Accion) {
    if (!(accion in ACCIONES)) throw new BadRequestException('Acción no válida.');
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId) throw new BadRequestException('Tu usuario no está enlazado con Tolday. Avisa a Administración.');
    const { state } = await this.tolday<{ state: ToldayState }>('/clock', {
      method: 'POST',
      body: JSON.stringify({ employeeId, action: ACCIONES[accion] }),
    });
    return { activo: true, enlazado: true, ...this.view(state) };
  }

  /** Quién está dentro, en pausa o fuera (para oficina). */
  async team() {
    if (!this.configured) return { activo: false, personas: [] };
    await this.autoLink();
    const users = await this.db.query<{ id: number; name: string; tolday_employee_id: string }>(
      `SELECT id, name, tolday_employee_id FROM users WHERE is_active = TRUE AND tolday_employee_id IS NOT NULL ORDER BY name`,
    );
    if (!users.rows.length) return { activo: true, personas: [] };
    const { states } = await this.tolday<{ states: ToldayState[] }>(
      `/status?employeeIds=${users.rows.map((u) => u.tolday_employee_id).join(',')}`,
    );
    return {
      activo: true,
      personas: users.rows.map((u) => ({ id: String(u.id), nombre: u.name, ...this.view(states.find((s) => s.employeeId === u.tolday_employee_id)) })),
    };
  }
}
