import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AvisosService } from '../avisos/avisos.service';

/**
 * Fichajes a través de Tolday (registro oficial de jornada).
 *
 * La app del taller no guarda fichajes: llama por dentro del servidor a la
 * conexión privada de Tolday con su clave (TOLDAY_INTEGRATION_KEY). Cada
 * usuario del taller se enlaza con su ficha de Tolday (users.tolday_employee_id);
 * si aún no lo está, se enlaza solo cuando el correo de Tolday es
 * «<usuario>@talleres-malu.local» (nunca por el nombre). Las cuentas compartidas
 * (Admin, Técnico…) no fichan: cada persona ficha con su propio usuario.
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
const TEXTO_ACCION: Record<Accion, string> = {
  entrada: 'Entrada',
  pausa: 'Inicio de pausa',
  vuelta: 'Vuelta de la pausa',
  salida: 'Salida',
};

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Cuentas que usa más de una persona: nunca se enlazan con Tolday ni pueden fichar. */
const CUENTAS_COMPARTIDAS = () =>
  [
    'admin',
    process.env.GOOGLE_IMPORT_TECHNICIAN_LOGIN ?? 'tecnico',
    ...(process.env.FICHAJE_CUENTAS_COMPARTIDAS ?? '').split(','),
  ]
    .map(norm)
    .filter(Boolean);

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
  constructor(
    private readonly db: DatabaseService,
    private readonly avisos: AvisosService,
  ) {}
  private readonly logger = new Logger('Fichaje');
  private timer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;

  private readonly baseUrl = (process.env.TOLDAY_INTERNAL_URL ?? '').replace(
    /\/+$/,
    '',
  );
  private readonly key = process.env.TOLDAY_INTEGRATION_KEY ?? '';

  async onModuleInit() {
    await this.db.query(
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS tolday_employee_id TEXT',
    );
    // Ausencia de Tolday que corresponde a cada bloqueo (vacaciones, médico, baja, formación).
    await this.db.query(
      'ALTER TABLE time_blocks ADD COLUMN IF NOT EXISTS tolday_absence_id TEXT',
    );
    if (this.configured) {
      const sync = () =>
        void this.syncAusencias().catch((e) =>
          this.logger.warn(`Ausencias a Tolday: ${String(e?.message ?? e)}`),
        );
      setTimeout(sync, 20_000);
      this.syncTimer = setInterval(sync, 120_000);
    }
    // Recordar la salida al acabar el horario y, como último recurso, cierre provisional (cada 2 minutos).
    if (
      this.configured &&
      (process.env.FICHAJE_SALIDA_AUTOMATICA ?? 'true') !== 'false'
    ) {
      this.timer = setInterval(
        () =>
          void this.revisarSalidas().catch((e) =>
            this.logger.warn(`Salidas: ${String(e?.message ?? e)}`),
          ),
        120_000,
      );
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.syncTimer) clearInterval(this.syncTimer);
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

  /** Ya se hizo esto hoy con esta persona (recordatorio o cierre), según el registro. */
  private async yaHecho(userId: number, action: string, clave: string) {
    const r = await this.db.query(
      `SELECT 1 FROM audit_logs WHERE entity_type = 'FICHAJE' AND entity_id = $1 AND action = $2 AND payload_json->>'clave' = $3 LIMIT 1`,
      [String(userId), action, clave],
    );
    return r.rows.length > 0;
  }

  /**
   * La hora del horario nunca se apunta como hora real. Al acabar cada tramo del horario
   * (también el de la mañana en jornada partida, semana A/B incluida) se le recuerda
   * fichar a quien sigue dentro. Si pasado el margen (FICHAJE_CIERRE_MARGEN_MIN, 120 min)
   * del último tramo sigue dentro, la jornada se cierra sola como «provisional, pendiente
   * de revisión»: queda marcada como automática en Tolday y en el registro del taller, y se
   * avisa a la persona y a Administración para que anoten la hora real con una corrección.
   * No toca a quien no tiene horario hoy ni a quien entró después de su hora (horas extra).
   */
  async revisarSalidas() {
    const ahora = madridAhora();
    const margen = Math.max(
      30,
      Number(process.env.FICHAJE_CIERRE_MARGEN_MIN ?? 120) || 120,
    );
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
      const entrada = st.shiftStartedAt
        ? madridAhora(new Date(st.shiftStartedAt))
        : null;
      const entroAntesDe = (min: number) =>
        !entrada || entrada.ymd !== ahora.ymd || entrada.minutos < min;
      const ultimo = tramos[tramos.length - 1]!;
      const finUltimo = toMin(ultimo.fin);

      // 1) Recordatorio al acabar cada tramo (durante la hora siguiente, una sola vez).
      for (const t of tramos) {
        const fin = toMin(t.fin);
        if (ahora.minutos < fin || ahora.minutos >= fin + 60) continue;
        if (!entroAntesDe(fin)) continue;
        const esUltimo = t === ultimo;
        if (!esUltimo && st.state === 'break') continue; // en pausa al mediodía: correcto
        const clave = `${ahora.ymd} ${t.fin}`;
        if (await this.yaHecho(u.id, 'RECORDATORIO_SALIDA', clave)) continue;
        await this.db.query(
          `INSERT INTO audit_logs (entity_type, entity_id, action, actor_role, actor_name, payload_json) VALUES ('FICHAJE', $1, 'RECORDATORIO_SALIDA', 'Sistema', 'Fichaje', $2)`,
          [String(u.id), JSON.stringify({ clave, persona: u.name, fin: t.fin })],
        );
        await this.avisos.notify({
          tipo: 'FICHAJE_SALIDA',
          userIds: [u.id],
          title: esUltimo
            ? `Tu horario de hoy acabó a las ${t.fin}`
            : `Tu horario de mañana acabó a las ${t.fin}`,
          body: esUltimo
            ? 'Sigues fichado dentro. Si ya has terminado, ficha la salida ahora.'
            : 'Sigues fichado dentro. Si paras para comer, ficha la pausa o la salida.',
          url: '/fichaje',
          urgente: true,
        });
      }

      // 2) Último recurso: cierre provisional, pendiente de revisión.
      if (ahora.minutos < finUltimo + margen) continue;
      if (!entroAntesDe(finUltimo)) continue;
      const clave = `${ahora.ymd} ${ultimo.fin}`;
      if (await this.yaHecho(u.id, 'SALIDA_PROVISIONAL', clave)) continue;
      const nota = `Salida no fichada: cierre automático PROVISIONAL, pendiente de revisión (su horario acababa a las ${ultimo.fin}). La hora real se anota con una corrección.`;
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
      } catch (e) {
        this.logger.warn(
          `No se pudo cerrar la jornada de ${u.name}: ${String((e as Error)?.message ?? e)}`,
        );
        continue;
      }
      const hora = `${String(Math.floor(ahora.minutos / 60)).padStart(2, '0')}:${String(ahora.minutos % 60).padStart(2, '0')}`;
      await this.db.query(
        `INSERT INTO audit_logs (entity_type, entity_id, action, actor_role, actor_name, payload_json) VALUES ('FICHAJE', $1, 'SALIDA_PROVISIONAL', 'Sistema', 'Fichaje', $2)`,
        [
          String(u.id),
          JSON.stringify({
            clave,
            persona: u.name,
            finHorario: ultimo.fin,
            cerradaA: hora,
            estadoAntes: st.state,
          }),
        ],
      );
      await this.avisos.notify({
        tipo: 'FICHAJE_SALIDA',
        userIds: [u.id],
        title: 'Tu jornada se ha cerrado sola (provisional)',
        body: `No fichaste la salida. Se ha cerrado a las ${hora}, pendiente de revisión. Indica tu hora real en «Mis horas» → corregir.`,
        url: '/fichaje/horas',
        urgente: true,
      });
      await this.avisos.notify({
        tipo: 'FICHAJE_PROVISIONAL',
        roles: ['Administración'],
        exceptName: u.name,
        title: `Jornada de ${u.name} cerrada sola, pendiente de revisión`,
        body: `No fichó la salida (horario hasta las ${ultimo.fin}). Se cerró a las ${hora} como provisional. Revisa la hora real con una corrección.`,
        url: '/fichaje/equipo',
      });
      this.logger.log(
        `Cierre provisional de ${u.name} a las ${hora} (horario hasta ${ultimo.fin})`,
      );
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
      // Solo por usuario («<usuario>@talleres-malu.local»), nunca por el nombre, y nunca
      // las cuentas compartidas.
      if (!u.login_name || CUENTAS_COMPARTIDAS().includes(norm(u.login_name))) continue;
      const match = active.find(
        (e) => norm(e.email) === `${norm(u.login_name!)}@talleres-malu.local`,
      );
      if (match)
        await this.db.query(
          'UPDATE users SET tolday_employee_id = $2 WHERE id = $1 AND tolday_employee_id IS NULL',
          [u.id, match.id],
        );
    }
  }

  private async employeeIdOf(userId: number): Promise<string | null> {
    const res = await this.db.query<{ tolday_employee_id: string | null; login_name: string | null }>(
      'SELECT tolday_employee_id, login_name FROM users WHERE id = $1',
      [userId],
    );
    if (CUENTAS_COMPARTIDAS().includes(norm(res.rows[0]?.login_name ?? ''))) return null;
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
    const v = this.view(states[0]);
    // Jornada ya cerrada hoy: su entrada y su salida, para «Jornada finalizada».
    // Jornada de hoy (para «Jornada finalizada» y para el contador: pausas ya hechas).
    let jornadaHoy: { entrada: string | null; salida: string | null; salidaProvisional: boolean; pausa: number } | null = null;
    if (v.hoyFichado) {
      const hoy = madridAhora().ymd;
      type Ses = { date: string; startedAt: string | null; endedAt: string | null; automaticExit?: boolean; breakMinutes?: number };
      const { sessions } = await this.tolday<{ sessions: Ses[] }>(
        `/sessions?employeeId=${employeeId}&from=${hoy}&to=${hoy}`,
      ).catch(() => ({ sessions: [] as Ses[] }));
      const s = sessions.find((x) => x.date === hoy);
      // salidaProvisional: la cerró la app sola; pendiente de revisión hasta que se corrija.
      if (s) jornadaHoy = { entrada: s.startedAt, salida: s.endedAt, salidaProvisional: Boolean(s.automaticExit), pausa: Number(s.breakMinutes) || 0 };
    }
    return { activo: true, enlazado: true, ...v, horario, zonaRadio: z?.radio ?? null, ausencia: await this.ausenciaHoy(userId), jornadaHoy };
  }

  /** «Avisar a administración»: el móvil no da la ubicación y la persona no puede fichar. */
  async avisarProblema(userId: number) {
    const quien = (await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId])).rows[0]?.name ?? 'Alguien';
    await this.avisos.notify({
      tipo: 'FICHAJE_PROBLEMA',
      roles: ['Administración'],
      exceptName: quien,
      title: `${quien} no puede fichar`,
      body: 'Su móvil no da la ubicación. Revisa con esa persona el GPS o anota su hora a mano con una corrección.',
      url: '/fichaje/equipo',
      urgente: true,
    });
    return { ok: true };
  }

  async clock(userId: number, accion: Accion, ubicacion: Ubicacion = {}) {
    if (!(accion in ACCIONES))
      throw new BadRequestException('Acción no válida.');
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId) {
      const login = (await this.db.query<{ login_name: string | null }>('SELECT login_name FROM users WHERE id = $1', [userId])).rows[0]?.login_name ?? '';
      throw new BadRequestException(
        CUENTAS_COMPARTIDAS().includes(norm(login))
          ? 'Con la cuenta compartida no se puede fichar. Entra con tu propio usuario y ficha tú.'
          : 'Tu usuario no está enlazado con Tolday. Avisa a Administración.',
      );
    }
    // Solo se puede fichar dentro del radio del taller (si Administración lo ha marcado).
    const z = await this.zona();
    if (z) {
      if (typeof ubicacion.lat !== 'number' || typeof ubicacion.lon !== 'number') {
        throw new BadRequestException('No llega la ubicación del móvil. Activa la ubicación del teléfono y vuelve a pulsar.');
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
    // «Fichar salida» o «Finalizar jornada» estando en pausa: primero se cierra la pausa.
    if (accion === 'salida') {
      const { states } = await this.tolday<{ states: ToldayState[] }>(`/status?employeeIds=${employeeId}`);
      if (states[0]?.state === 'break') {
        await this.tolday('/clock', { method: 'POST', body: JSON.stringify({ employeeId, action: 'break_end' }) });
      }
    }
    await this.tolday<{ state: ToldayState }>('/clock', {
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
    return this.mine(userId);
  }

  /** Quién está dentro, en pausa o fuera (para oficina). */
  async team() {
    if (!this.configured) return { activo: false, personas: [] };
    await this.autoLink();
    const users = await this.db.query<{
      id: number;
      name: string;
      tolday_employee_id: string;
      foto: string | null;
    }>(
      // La foto de perfil (ya comprimida al subirla); las enormes no se mandan.
      `SELECT id, name, tolday_employee_id,
              CASE WHEN length(coalesce(avatar_data_url, '')) BETWEEN 1 AND 300000 THEN avatar_data_url END AS foto
       FROM users WHERE is_active = TRUE AND tolday_employee_id IS NOT NULL ORDER BY name`,
    );
    if (!users.rows.length) return { activo: true, personas: [] };
    const { states } = await this.tolday<{ states: ToldayState[] }>(
      `/status?employeeIds=${users.rows.map((u) => u.tolday_employee_id).join(',')}`,
    );
    const ausencias = await Promise.all(users.rows.map((u) => this.ausenciaHoy(u.id).catch(() => null)));
    return {
      activo: true,
      personas: users.rows.map((u, i) => ({
        id: String(u.id),
        nombre: u.name,
        foto: u.foto ?? null,
        ...this.view(states.find((s) => s.employeeId === u.tolday_employee_id)),
        ausencia: ausencias[i] ?? null,
      })),
    };
  }

  // ─── Ausencias: los bloqueos del calendario van a Tolday ───────────────────

  /** Bloqueo del taller → tipo de ausencia en Tolday. «Bloqueo interno» no es una ausencia. */
  private static readonly AUSENCIA_TOLDAY: Record<string, string> = {
    VACATION: 'vacaciones',
    MEDICAL: 'medico',
    SICK_LEAVE: 'baja_medica',
    TRAINING: 'formacion',
  };
  private static readonly AUSENCIA_TEXTO: Record<string, string> = {
    VACATION: 'Vacaciones',
    MEDICAL: 'Médico',
    SICK_LEAVE: 'Baja médica',
    TRAINING: 'Formación',
  };

  /**
   * Manda a Tolday los bloqueos nuevos y anula los que se han quitado. Se repite cada
   * 2 minutos, así que si Tolday no responde se reintenta solo. Un bloqueo que Tolday
   * rechaza se marca con «-» para no insistir (queda en el registro de la API).
   */
  async syncAusencias() {
    await this.autoLink();
    const tipos = Object.keys(FichajeService.AUSENCIA_TOLDAY);
    const nuevos = await this.db.query<{
      id: number;
      type: string;
      start_at: Date;
      end_at: Date;
      note: string | null;
      tolday_employee_id: string;
      name: string;
    }>(
      `SELECT tb.id, tb.type, tb.start_at, tb.end_at, tb.note, u.tolday_employee_id, u.name
       FROM time_blocks tb JOIN users u ON u.id = tb.technician_id
       WHERE tb.is_active = TRUE AND tb.tolday_absence_id IS NULL AND tb.type = ANY($1)
         AND u.tolday_employee_id IS NOT NULL AND tb.end_at >= '2026-11-01'
       ORDER BY tb.start_at LIMIT 50`,
      [tipos],
    );
    for (const b of nuevos.rows) {
      const ini = madridAhora(new Date(b.start_at));
      const fin = madridAhora(new Date(new Date(b.end_at).getTime() - 60_000));
      const horas = (new Date(b.end_at).getTime() - new Date(b.start_at).getTime()) / 3_600_000;
      const medio = ini.ymd === fin.ymd && horas <= 5;
      try {
        const { id } = await this.tolday<{ id: string }>('/absences', {
          method: 'POST',
          body: JSON.stringify({
            employeeId: b.tolday_employee_id,
            code: FichajeService.AUSENCIA_TOLDAY[b.type],
            startDate: ini.ymd,
            endDate: fin.ymd < ini.ymd ? ini.ymd : fin.ymd,
            halfDay: medio,
            halfDayPeriod: medio ? (ini.minutos < 13 * 60 ? 'morning' : 'afternoon') : undefined,
            reason: (b.note ?? '').trim() || undefined,
          }),
        });
        await this.db.query(
          'UPDATE time_blocks SET tolday_absence_id = $2 WHERE id = $1',
          [b.id, id],
        );
      } catch (e) {
        if (e instanceof ServiceUnavailableException) throw e;
        this.logger.warn(
          `Tolday no acepta el bloqueo ${b.id} de ${b.name}: ${String((e as Error)?.message ?? e)}`,
        );
        await this.db.query(
          `UPDATE time_blocks SET tolday_absence_id = '-' WHERE id = $1`,
          [b.id],
        );
      }
    }
    const quitados = await this.db.query<{ id: number; tolday_absence_id: string }>(
      `SELECT id, tolday_absence_id FROM time_blocks
       WHERE is_active = FALSE AND tolday_absence_id IS NOT NULL AND tolday_absence_id <> '-' LIMIT 50`,
    );
    for (const b of quitados.rows) {
      try {
        await this.tolday(`/absences?id=${encodeURIComponent(b.tolday_absence_id)}`, {
          method: 'DELETE',
        });
      } catch (e) {
        if (e instanceof ServiceUnavailableException) throw e;
      }
      await this.db.query(
        'UPDATE time_blocks SET tolday_absence_id = NULL WHERE id = $1',
        [b.id],
      );
    }
  }

  /** Bloqueos-ausencia de una persona entre dos instantes. */
  private async ausenciasDe(userId: number, desde: Date, hasta: Date) {
    const res = await this.db.query<{ type: string; start_at: Date; end_at: Date }>(
      `SELECT type, start_at, end_at FROM time_blocks
       WHERE technician_id = $1 AND is_active = TRUE AND type = ANY($2)
         AND start_at < $4 AND end_at > $3 ORDER BY start_at`,
      [userId, Object.keys(FichajeService.AUSENCIA_TOLDAY), desde.toISOString(), hasta.toISOString()],
    );
    return res.rows;
  }

  /** «Vacaciones», «Baja médica»… si hoy la persona tiene una ausencia que cubre ahora mismo. */
  async ausenciaHoy(userId: number): Promise<string | null> {
    const now = new Date();
    const [a] = await this.ausenciasDe(userId, now, new Date(now.getTime() + 1000));
    return a ? FichajeService.AUSENCIA_TEXTO[a.type] ?? null : null;
  }

  // ─── Mis horas ─────────────────────────────────────────────────────────────

  /**
   * Horas de un mes: lo fichado en Tolday frente a lo previsto por el horario del taller
   * (semana A/B), restando las ausencias. Los totales cuentan hasta ayer.
   */
  async horas(userId: number, mes?: string) {
    const hoy = madridAhora();
    const m = /^\d{4}-\d{2}$/.test(mes ?? '') ? mes! : hoy.ymd.slice(0, 7);
    const [y, mo] = m.split('-').map(Number) as [number, number];
    const ultimo = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const desde = `${m}-01`;
    const hasta = `${m}-${String(ultimo).padStart(2, '0')}`;
    const employeeId = this.configured ? await this.employeeIdOf(userId) : null;
    if (!employeeId) return { activo: this.configured, enlazado: false, mes: m, dias: [], totales: null, semana: null, correcciones: [] };

    // Lunes de esta semana (para el resumen semanal, aunque empiece el mes anterior).
    const lunes = new Date(`${hoy.ymd}T12:00:00Z`);
    lunes.setUTCDate(lunes.getUTCDate() - ((lunes.getUTCDay() + 6) % 7));
    const lunesYmd = lunes.toISOString().slice(0, 10);
    const pedirDesde = m === hoy.ymd.slice(0, 7) && lunesYmd < desde ? lunesYmd : desde;
    const hastaPedido = hasta > hoy.ymd ? hoy.ymd : hasta;
    // Antes de empezar a fichar con la app no hay nada que comparar.
    const inicio =
      (await this.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'fichaje_desde'`)).rows[0]?.value ??
      '2026-12-01';

    const [{ sessions }, { corrections }] = await Promise.all([
      pedirDesde <= hastaPedido
        ? this.tolday<{ sessions: Array<{ date: string; startedAt: string | null; endedAt: string | null; workedMinutes: number; breakMinutes: number; status: string; automaticExit: boolean }> }>(
            `/sessions?employeeId=${employeeId}&from=${pedirDesde}&to=${hastaPedido}`,
          )
        : Promise.resolve({ sessions: [] }),
      this.tolday<{ corrections: Array<Record<string, unknown>> }>(`/corrections?employeeId=${employeeId}`),
    ]);
    const ausencias = await this.ausenciasDe(
      userId,
      new Date(`${pedirDesde}T00:00:00Z`),
      new Date(new Date(`${hasta}T23:59:59Z`).getTime() + 86_400_000),
    );

    const dias: Array<{
      fecha: string; entrada: string | null; salida: string | null; trabajado: number; pausa: number;
      previsto: number; ausencia: string | null; salidaAutomatica: boolean; abierta: boolean;
    }> = [];
    for (let d = new Date(`${pedirDesde}T12:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) {
      const ymd = d.toISOString().slice(0, 10);
      if (ymd < inicio) continue;
      const dia = madridAhora(d);
      const tramos = await this.horarioHoy(userId, dia);
      let previsto = 0;
      let ausencia: string | null = null;
      for (const t of tramos) {
        let min = toMin(t.fin) - toMin(t.inicio);
        for (const a of ausencias) {
          const ai = madridAhora(new Date(a.start_at));
          const af = madridAhora(new Date(a.end_at));
          const ini = ai.ymd < ymd ? 0 : ai.ymd > ymd ? 1440 : ai.minutos;
          const fin = af.ymd > ymd ? 1440 : af.ymd < ymd ? 0 : af.minutos;
          const solape = Math.max(0, Math.min(fin, toMin(t.fin)) - Math.max(ini, toMin(t.inicio)));
          if (solape > 0) ausencia = FichajeService.AUSENCIA_TEXTO[a.type] ?? 'Ausencia';
          min -= solape;
        }
        previsto += Math.max(0, min);
      }
      const s = sessions.find((x) => x.date === ymd);
      dias.push({
        fecha: ymd,
        entrada: s?.startedAt ?? null,
        salida: s?.endedAt ?? null,
        trabajado: s?.workedMinutes ?? 0,
        pausa: s?.breakMinutes ?? 0,
        previsto,
        ausencia,
        salidaAutomatica: Boolean(s?.automaticExit),
        abierta: Boolean(s && !s.endedAt),
      });
    }
    const suma = (lista: typeof dias) => {
      const pasados = lista.filter((x) => x.fecha < hoy.ymd);
      const trabajado = pasados.reduce((n, x) => n + x.trabajado, 0);
      const previsto = pasados.reduce((n, x) => n + x.previsto, 0);
      return { trabajado, previsto, diferencia: trabajado - previsto };
    };
    const delMes = dias.filter((x) => x.fecha >= desde);
    const semana = m === hoy.ymd.slice(0, 7) ? suma(dias.filter((x) => x.fecha >= lunesYmd && x.fecha <= hoy.ymd)) : null;
    return {
      activo: true,
      enlazado: true,
      mes: m,
      hoy: hoy.ymd,
      desde: inicio,
      // Mes actual: también los días de esta semana que caen en el mes anterior (vista «Esta semana»).
      dias: (m === hoy.ymd.slice(0, 7) ? dias : delMes).filter((x) => x.fecha <= hoy.ymd).reverse(),
      lunes: lunesYmd,
      totales: suma(delMes),
      semana,
      correcciones: corrections.slice(0, 20).map((c) => this.vistaCorreccion(c)),
    };
  }

  // ─── Correcciones ──────────────────────────────────────────────────────────

  private vistaCorreccion(c: Record<string, unknown>) {
    const cambios = ((c.changes as Array<Record<string, unknown>> | undefined) ?? []).map((x) => ({
      tipo: (Object.entries(ACCIONES).find(([, v]) => v === x.eventType)?.[0] ?? null) as Accion | null,
      antes: (x.originalValue as string | null) ?? null,
      propuesta: (x.proposedValue as string | null) ?? null,
    }));
    return {
      id: String(c.id),
      persona: String(c.employeeName ?? ''),
      fecha: String(c.date ?? ''),
      cambios,
      motivo: (c.reason as string | null) ?? '',
      estado: String(c.status ?? 'pending') as 'pending' | 'approved' | 'rejected' | 'cancelled',
      // Tolday guarda «… (taller-malu)»: aquí no hace falta el nombre de la conexión.
      respuesta: ((c.reviewComment as string | null) ?? '').replace(/\s\([a-z0-9-]+\)/g, '') || null,
      pedida: String(c.createdAt ?? ''),
    };
  }

  /** Pedir que se corrijan uno o varios fichajes de un día: { fecha, cambios: [{ tipo, hora }], motivo }. */
  async pedirCorreccion(
    userId: number,
    input: { fecha?: string; cambios?: Array<{ tipo?: string; hora?: string }>; motivo?: string },
  ) {
    const fecha = String(input.fecha ?? '');
    const motivo = String(input.motivo ?? '').trim();
    const cambios = Array.isArray(input.cambios) ? input.cambios : [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > madridAhora().ymd)
      throw new BadRequestException('Elige un día que ya haya pasado o el de hoy.');
    if (!cambios.length || cambios.length > 4) throw new BadRequestException('Pon al menos una hora que haya que corregir.');
    for (const c of cambios) {
      if (!(String(c?.tipo) in ACCIONES)) throw new BadRequestException('Elige qué fichaje quieres corregir.');
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(c?.hora ?? ''))) throw new BadRequestException('Pon una hora válida (por ejemplo 08:00).');
    }
    if (new Set(cambios.map((c) => c.tipo)).size !== cambios.length) throw new BadRequestException('Cada fichaje solo una vez.');
    if (motivo.length < 3) throw new BadRequestException('Explica brevemente el motivo.');
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId)
      throw new BadRequestException('Tu usuario no está enlazado con Tolday. Avisa a Administración.');
    await this.tolday('/corrections', {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        sessionDate: fecha,
        changes: cambios.map((c) => ({ eventType: ACCIONES[c.tipo as Accion], proposedTime: c.hora })),
        reason: motivo,
      }),
    });
    const quien = (await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId])).rows[0]?.name ?? '';
    const [yy, mm, dd] = fecha.split('-');
    void this.avisos.notify({
      tipo: 'CORRECCION_FICHAJE',
      roles: ['Administración'],
      exceptName: quien,
      title: `${quien} pide corregir un fichaje`,
      body: `Día ${dd}/${mm}/${yy}: ${cambios.map((c) => `${TEXTO_ACCION[c.tipo as Accion].toLowerCase()} ${c.hora}`).join(', ')}. Motivo: ${motivo.slice(0, 120)}`,
      url: '/fichaje/correcciones',
    });
    return { ok: true };
  }

  /**
   * Oficina anota un fichaje de otra persona (se olvidó, no tenía móvil…). Queda en Tolday
   * como una corrección hecha y aprobada por quien la anota, con su nombre y el motivo:
   * el registro original nunca se borra. Nadie puede anotarse fichajes a sí mismo.
   */
  async anadirFichaje(
    adminId: number,
    userId: number,
    input: { tipo?: string; fecha?: string; hora?: string; observaciones?: string },
  ) {
    if (adminId === userId) throw new BadRequestException('Tus propios fichajes los corriges desde «Mis registros».');
    const tipo = String(input.tipo ?? '');
    const fecha = String(input.fecha ?? '');
    const hora = String(input.hora ?? '');
    if (!(tipo in ACCIONES)) throw new BadRequestException('Elige el tipo de fichaje.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > madridAhora().ymd) throw new BadRequestException('Elige un día que ya haya pasado o el de hoy.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) throw new BadRequestException('Pon una hora válida (por ejemplo 08:00).');
    const persona = (await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1 AND is_active = TRUE', [userId])).rows[0]?.name;
    if (!persona) throw new BadRequestException('Esa persona no existe.');
    const employeeId = await this.employeeIdOf(userId);
    if (!employeeId) throw new BadRequestException(`${persona} no está enlazado con Tolday.`);
    const admin = (await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [adminId])).rows[0]?.name ?? 'Oficina';
    const obs = String(input.observaciones ?? '').trim().slice(0, 200);
    const { id } = await this.tolday<{ id: string }>('/corrections', {
      method: 'POST',
      body: JSON.stringify({
        employeeId,
        sessionDate: fecha,
        changes: [{ eventType: ACCIONES[tipo as Accion], proposedTime: hora }],
        reason: `Anotado por ${admin} desde la app del taller${obs ? `: ${obs}` : '.'}`,
      }),
    });
    await this.tolday('/corrections', {
      method: 'POST',
      body: JSON.stringify({ id, decision: 'approved', reviewerName: admin, comment: obs || undefined }),
    });
    await this.db.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, actor_role, actor_name, payload_json) VALUES ('FICHAJE', $1, 'FICHAJE_ANOTADO', 'Oficina', $2, $3)`,
      [String(userId), admin, JSON.stringify({ persona, tipo, fecha, hora, observaciones: obs, correccion: id })],
    );
    const [yy, mm, dd] = fecha.split('-');
    void this.avisos.notify({
      tipo: 'CORRECCION_RESPUESTA',
      userIds: [userId],
      title: `${admin} ha anotado un fichaje tuyo`,
      body: `${TEXTO_ACCION[tipo as Accion]} el ${dd}/${mm}/${yy} a las ${hora}${obs ? `. ${obs}` : '.'}`,
      url: '/fichaje/horas',
    });
    return { ok: true };
  }

  /** Todos los fichajes de Tolday entre dos días, tal cual (para el historial de Administración). */
  async eventos(desde: string, hasta: string, employeeId?: string) {
    return this.tolday<{
      truncated: boolean;
      events: Array<{
        id: string;
        employeeId: string;
        employeeName: string;
        type: string;
        adjustedType: string | null;
        at: string;
        recordedAt: string;
        source: string;
        automatic: boolean;
        latitude: number | null;
        longitude: number | null;
        accuracy: number | null;
        notes: string | null;
        correction: {
          reason: string | null;
          status: string;
          reviewComment: string | null;
          changes: Array<{ eventType: string; originalValue: string | null; proposedValue: string }>;
        } | null;
      }>;
    }>(`/events?from=${desde}&to=${hasta}${employeeId ? `&employeeId=${employeeId}` : ''}`);
  }

  async correcciones(estado?: string) {
    if (!this.configured) return { activo: false, correcciones: [] };
    const q = estado === 'todas' ? '' : '?status=pending';
    const { corrections } = await this.tolday<{ corrections: Array<Record<string, unknown>> }>(`/corrections${q}`);
    return { activo: true, correcciones: corrections.map((c) => this.vistaCorreccion(c)) };
  }

  async decidirCorreccion(
    adminId: number,
    id: string,
    input: { decision?: string; comentario?: string },
  ) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestException('Corrección no válida.');
    if (input.decision !== 'aprobar' && input.decision !== 'rechazar')
      throw new BadRequestException('Elige aprobar o rechazar.');
    const admin = (await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [adminId])).rows[0]?.name ?? 'Administración';
    const { corrections } = await this.tolday<{ corrections: Array<Record<string, unknown>> }>('/corrections?status=pending');
    const c = corrections.find((x) => x.id === id);
    const propio = (await this.db.query<{ tolday_employee_id: string | null }>('SELECT tolday_employee_id FROM users WHERE id = $1', [adminId])).rows[0]?.tolday_employee_id;
    if (propio && c?.employeeId === propio)
      throw new BadRequestException('No puedes revisar tu propia corrección. Que la revise otra persona de Administración.');
    await this.tolday('/corrections', {
      method: 'POST',
      body: JSON.stringify({
        id,
        decision: input.decision === 'aprobar' ? 'approved' : 'rejected',
        reviewerName: admin,
        comment: String(input.comentario ?? '').trim() || undefined,
      }),
    });
    if (c?.employeeId) {
      const u = await this.db.query<{ id: number }>('SELECT id FROM users WHERE tolday_employee_id = $1', [c.employeeId]);
      const fecha = String(c.date ?? '').split('-').reverse().join('/');
      void this.avisos.notify({
        tipo: 'CORRECCION_RESPUESTA',
        userIds: u.rows.map((r) => r.id),
        title: input.decision === 'aprobar' ? 'Corrección de fichaje aprobada' : 'Corrección de fichaje rechazada',
        body: `Tu corrección del ${fecha}${String(input.comentario ?? '').trim() ? `: ${String(input.comentario).trim().slice(0, 120)}` : '.'}`,
        url: '/fichaje/horas',
      });
    }
    return { ok: true };
  }
}
