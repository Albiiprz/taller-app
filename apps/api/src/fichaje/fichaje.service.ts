import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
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
type ToldayState = {
  employeeId: string;
  fullName: string;
  state: LiveState;
  since: string | null;
  shiftStartedAt: string | null;
  startedToday?: boolean;
};
export type Ubicacion = { lat?: number; lon?: number; precision?: number };
type Tramo = { inicio: string; fin: string };
type ToldayEmployee = {
  id: string;
  fullName: string;
  email: string;
  status: string;
};

const ACCIONES = {
  entrada: 'clock_in',
  pausa: 'break_start',
  vuelta: 'break_end',
  salida: 'clock_out',
} as const;
export type Accion = keyof typeof ACCIONES;

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

const hm = (t: string) => String(t).slice(0, 5);
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Fecha y hora de ahora en Madrid (los horarios del taller son de reloj de pared). */
function madridAhora(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const ymd = `${parts.year}-${parts.month}-${parts.day}`;
  const d = new Date(`${ymd}T12:00:00Z`);
  // Semana ISO (el jueves decide el año), igual que el calendario del taller.
  const day = (d.getUTCDay() + 6) % 7;
  const thu = new Date(d);
  thu.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(thu.getUTCFullYear(), 0, 4));
  firstThu.setUTCDate(
    firstThu.getUTCDate() - ((firstThu.getUTCDay() + 6) % 7) + 3,
  );
  const isoWeek =
    1 + Math.round((thu.getTime() - firstThu.getTime()) / (7 * 86_400_000));
  return {
    ymd,
    dow: d.getUTCDay(),
    minutos: Number(parts.hour) * 60 + Number(parts.minute),
    isoWeek,
  };
}

@Injectable()
export class FichajeService implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly db: DatabaseService) {}
  private readonly logger = new Logger('Fichaje');
  private timer: NodeJS.Timeout | null = null;

  private readonly baseUrl = (process.env.TOLDAY_INTERNAL_URL ?? '').replace(
    /\/+$/,
    '',
  );
  private readonly key = process.env.TOLDAY_INTEGRATION_KEY ?? '';

  async onModuleInit() {
    await this.db.query(
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS tolday_employee_id TEXT',
    );
    // Salida automática al acabar el horario (cada 2 minutos).
    if (
      this.configured &&
      (process.env.FICHAJE_SALIDA_AUTOMATICA ?? 'true') !== 'false'
    ) {
      this.timer = setInterval(
        () =>
          void this.salidaAutomatica().catch((e) =>
            this.logger.warn(`Salida automática: ${String(e?.message ?? e)}`),
          ),
        120_000,
      );
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Tramos del horario de hoy de una persona (semana A/B incluida), ordenados. */
  async horarioHoy(userId: number, ahora = madridAhora()): Promise<Tramo[]> {
    const parity = (
      await this.db.query<{ value: string }>(
        `SELECT value FROM app_settings WHERE key = 'schedule_week_a_parity'`,
      )
    ).rows[0]?.value;
    const weekParity = ahora.isoWeek % 2 === 0 ? 'EVEN' : 'ODD';
    const pattern = !parity || parity === weekParity ? 'A' : 'B';
    const rules = await this.db.query<{ start_time: string; end_time: string }>(
      `SELECT start_time, end_time FROM technician_schedule_rules
       WHERE technician_id = $1 AND is_active = TRUE AND day_of_week = $2 AND (week_pattern = 'ALL' OR week_pattern = $3)
       ORDER BY start_time`,
      [userId, ahora.dow, pattern],
    );
    return rules.rows.map((r) => ({
      inicio: hm(r.start_time),
      fin: hm(r.end_time),
    }));
  }

  /**
   * Quien sigue dentro (o en pausa) cuando ya ha pasado el final de su horario de hoy
   * queda fichado de salida, marcado como automático. No toca a quien no tiene horario
   * hoy ni a quien entró después de su hora de salida (horas extra).
   */
  async salidaAutomatica() {
    const ahora = madridAhora();
    const users = await this.db.query<{
      id: number;
      name: string;
      tolday_employee_id: string;
    }>(
      `SELECT id, name, tolday_employee_id FROM users WHERE is_active = TRUE AND tolday_employee_id IS NOT NULL`,
    );
    if (!users.rows.length) return;
    const { states } = await this.tolday<{ states: ToldayState[] }>(
      `/status?employeeIds=${users.rows.map((u) => u.tolday_employee_id).join(',')}`,
    );
    for (const u of users.rows) {
      const st = states.find((s) => s.employeeId === u.tolday_employee_id);
      if (!st || st.state === 'out') continue;
      const tramos = await this.horarioHoy(u.id, ahora);
      if (!tramos.length) continue;
      const fin = toMin(tramos[tramos.length - 1]!.fin);
      if (ahora.minutos < fin) continue;
      const entrada = st.shiftStartedAt
        ? madridAhora(new Date(st.shiftStartedAt))
        : null;
      if (entrada && entrada.ymd === ahora.ymd && entrada.minutos >= fin)
        continue;
      const nota = `Salida automática al acabar su horario (${tramos[tramos.length - 1]!.fin})`;
      try {
        if (st.state === 'break') {
          await this.tolday('/clock', {
            method: 'POST',
            body: JSON.stringify({
              employeeId: st.employeeId,
              action: 'break_end',
              automatic: true,
              notes: nota,
            }),
          });
        }
        await this.tolday('/clock', {
          method: 'POST',
          body: JSON.stringify({
            employeeId: st.employeeId,
            action: 'clock_out',
            automatic: true,
            notes: nota,
          }),
        });
        await this.db.query(
          `INSERT INTO audit_logs (entity_type, entity_id, action, actor_role, actor_name, payload_json) VALUES ('FICHAJE', $1, 'SALIDA_AUTOMATICA', 'Sistema', 'Fichaje', $2)`,
          [
            u.id,
            JSON.stringify({
              persona: u.name,
              fin: tramos[tramos.length - 1]!.fin,
            }),
          ],
        );
        this.logger.log(
          `Salida automática de ${u.name} (horario hasta ${tramos[tramos.length - 1]!.fin})`,
        );
      } catch (e) {
        this.logger.warn(
          `No se pudo fichar la salida automática de ${u.name}: ${String((e as Error)?.message ?? e)}`,
        );
      }
    }
  }

  get configured() {
    return Boolean(this.baseUrl && this.key);
  }

  private async tolday<T>(path: string, init?: RequestInit): Promise<T> {
    if (!this.configured)
      throw new ServiceUnavailableException(
        'El fichaje con Tolday no está configurado.',
      );
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/integrations/v1${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.key}`,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Tolday no responde ahora. Inténtalo en un momento.',
      );
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      if (res.status >= 500 || res.status === 401)
        throw new ServiceUnavailableException(
          'Tolday no responde ahora. Inténtalo en un momento.',
        );
      throw new BadRequestException(
        body.error || 'Ese fichaje no es posible ahora.',
      );
    }
    return body;
  }

  /** Enlaza los usuarios del taller que aún no tienen ficha de Tolday. */
  private async autoLink() {
    const pending = await this.db.query<{
      id: number;
      name: string;
      login_name: string | null;
    }>(
      `SELECT id, name, login_name FROM users WHERE is_active = TRUE AND tolday_employee_id IS NULL`,
    );
    if (!pending.rows.length) return;
    const { employees } = await this.tolday<{ employees: ToldayEmployee[] }>(
      '/employees',
    );
    const active = employees.filter((e) => e.status === 'active');
    for (const u of pending.rows) {
      const byEmail = u.login_name
        ? active.find(
            (e) => norm(e.email.split('@')[0] ?? '') === norm(u.login_name!),
          )
        : undefined;
      const byName = active.filter((e) => norm(e.fullName) === norm(u.name));
      const match = byEmail ?? (byName.length === 1 ? byName[0] : undefined);
      if (match)
        await this.db.query(
          'UPDATE users SET tolday_employee_id = $2 WHERE id = $1 AND tolday_employee_id IS NULL',
          [u.id, match.id],
        );
    }
  }

  private async employeeIdOf(userId: number): Promise<string | null> {
    const res = await this.db.query<{ tolday_employee_id: string | null }>(
      'SELECT tolday_employee_id FROM users WHERE id = $1',
      [userId],
    );
    if (res.rows[0]?.tolday_employee_id) return res.rows[0].tolday_employee_id;
    await this.autoLink();
    const again = await this.db.query<{ tolday_employee_id: string | null }>(
      'SELECT tolday_employee_id FROM users WHERE id = $1',
      [userId],
    );
    return again.rows[0]?.tolday_employee_id ?? null;
  }

  private view(s: ToldayState | undefined) {
    return {
      estado: s?.state ?? 'out',
      desde: s?.since ?? null,
      entrada: s?.shiftStartedAt ?? null,
      hoyFichado: Boolean(s?.startedToday),
    };
  }

  /** Zona donde se puede fichar: centro (lat/lon) y radio en metros. null = sin límite. */
  async zona(): Promise<{ lat: number; lon: number; radio: number } | null> {
    const res = await this.db.query<{ key: string; value: string }>(
      `SELECT key, value FROM app_settings WHERE key IN ('fichaje_lat', 'fichaje_lon', 'fichaje_radio_m')`,
    );
    const v = Object.fromEntries(res.rows.map((r) => [r.key, Number(r.value)]));
    if (!Number.isFinite(v.fichaje_lat) || !Number.isFinite(v.fichaje_lon)) return null;
    return { lat: v.fichaje_lat, lon: v.fichaje_lon, radio: Number.isFinite(v.fichaje_radio_m) && v.fichaje_radio_m > 0 ? v.fichaje_radio_m : 200 };
  }

  async guardarZona(input: { lat?: number; lon?: number; radio?: number } | null) {
    if (!input) {
      await this.db.query(`DELETE FROM app_settings WHERE key IN ('fichaje_lat', 'fichaje_lon', 'fichaje_radio_m')`);
      return { zona: null };
    }
    const { lat, lon } = input;
    const radio = Math.round(Number(input.radio ?? 200));
    if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new BadRequestException('Ubicación no válida.');
    }
    if (!(radio >= 50 && radio <= 5000)) throw new BadRequestException('El radio debe estar entre 50 y 5000 metros.');
    for (const [key, value] of [['fichaje_lat', lat], ['fichaje_lon', lon], ['fichaje_radio_m', radio]] as const) {
      await this.db.query(
        `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, String(value)],
      );
    }
    return { zona: await this.zona() };
  }

  async mine(userId: number) {
    const vacio = {
      estado: 'out' as LiveState,
      desde: null,
      entrada: null,
      hoyFichado: false,
      horario: [] as Tramo[],
    };
    if (!this.configured) return { activo: false, enlazado: false, ...vacio };
    const horario = await this.horarioHoy(userId);
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId)
      return { activo: true, enlazado: false, ...vacio, horario };
    const { states } = await this.tolday<{ states: ToldayState[] }>(
      `/status?employeeIds=${employeeId}`,
    );
    const z = await this.zona();
    return { activo: true, enlazado: true, ...this.view(states[0]), horario, zonaRadio: z?.radio ?? null };
  }

  async clock(userId: number, accion: Accion, ubicacion: Ubicacion = {}) {
    if (!(accion in ACCIONES))
      throw new BadRequestException('Acción no válida.');
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId)
      throw new BadRequestException(
        'Tu usuario no está enlazado con Tolday. Avisa a Administración.',
      );
    // Solo se puede fichar dentro del radio del taller (si Administración lo ha marcado).
    const z = await this.zona();
    if (z) {
      if (typeof ubicacion.lat !== 'number' || typeof ubicacion.lon !== 'number') {
        throw new BadRequestException('Para fichar hace falta tu ubicación. Activa el permiso de ubicación del navegador e inténtalo otra vez.');
      }
      const R = 6371000;
      const rad = (d: number) => (d * Math.PI) / 180;
      const dLat = rad(ubicacion.lat - z.lat);
      const dLon = rad(ubicacion.lon - z.lon);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(z.lat)) * Math.cos(rad(ubicacion.lat)) * Math.sin(dLon / 2) ** 2;
      const distancia = 2 * R * Math.asin(Math.sqrt(a));
      // Margen por la precisión del GPS, como mucho 100 m.
      const margen = Math.min(Math.max(Number(ubicacion.precision) || 0, 0), 100);
      if (distancia - margen > z.radio) {
        const texto = distancia >= 1000 ? `${(distancia / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(distancia)} m`;
        throw new BadRequestException(`Estás a ${texto} del taller. Solo se puede fichar en el taller (a menos de ${z.radio} m).`);
      }
    }
    const { state } = await this.tolday<{ state: ToldayState }>('/clock', {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        action: ACCIONES[accion],
        latitude: typeof ubicacion.lat === 'number' ? ubicacion.lat : undefined,
        longitude:
          typeof ubicacion.lon === 'number' ? ubicacion.lon : undefined,
        locationAccuracy:
          typeof ubicacion.precision === 'number'
            ? ubicacion.precision
            : undefined,
      }),
    });
    return {
      activo: true,
      enlazado: true,
      ...this.view(state),
      horario: await this.horarioHoy(userId),
      zonaRadio: z?.radio ?? null,
    };
  }

  /** Quién está dentro, en pausa o fuera (para oficina). */
  async team() {
    if (!this.configured) return { activo: false, personas: [] };
    await this.autoLink();
    const users = await this.db.query<{
      id: number;
      name: string;
      tolday_employee_id: string;
    }>(
      `SELECT id, name, tolday_employee_id FROM users WHERE is_active = TRUE AND tolday_employee_id IS NOT NULL ORDER BY name`,
    );
    if (!users.rows.length) return { activo: true, personas: [] };
    const { states } = await this.tolday<{ states: ToldayState[] }>(
      `/status?employeeIds=${users.rows.map((u) => u.tolday_employee_id).join(',')}`,
    );
    return {
      activo: true,
      personas: users.rows.map((u) => ({
        id: String(u.id),
        nombre: u.name,
        ...this.view(states.find((s) => s.employeeId === u.tolday_employee_id)),
      })),
    };
  }
}
