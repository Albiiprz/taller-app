import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as webpush from 'web-push';
import { DatabaseService } from '../database/database.service';
import {
  isPlaceholderClient,
  isPlaceholderPlate,
} from '../datos/datos.helpers';

/** Quién lleva la oficina: recibe lo que hay que hacer con el cliente. */
export const OFICINA_AVISOS = ['Oficina', 'Administración'];

/** Tipos de aviso: el texto es lo que ve cada persona para apagarlo o encenderlo. */
export const TIPOS_AVISO = {
  EXTRA_PEDIDO: { label: 'Un técnico pide un trabajo extra', para: 'oficina' },
  TRABAJO_TERMINADO: { label: 'Un trabajo está terminado', para: 'oficina' },
  CITAS_MANANA: {
    label: 'Citas de mañana para recordar al cliente (17:00)',
    para: 'oficina',
  },
  GOOGLE_SIN_DATOS: {
    label: 'Citas de Google sin matrícula o cliente',
    para: 'oficina',
  },
  TACOGRAFO: { label: 'Revisiones de tacógrafo por avisar', para: 'oficina' },
  CORRECCION_FICHAJE: { label: 'Alguien pide corregir un fichaje', para: 'oficina' },
  FICHAJE_PROBLEMA: { label: 'Alguien no puede fichar (sin ubicación)', para: 'oficina' },
  FICHAJE_PROVISIONAL: { label: 'Una jornada se cerró sola y hay que revisarla', para: 'oficina' },
  FICHAJE_SALIDA: { label: 'Recordatorio de fichar la salida al acabar tu horario', para: 'taller' },
  FICHAJE_FIRMA_MES: { label: 'Firmar tus fichajes del mes anterior', para: 'taller' },
  FICHAJE_FIRMAS_PENDIENTES: { label: 'Quién no ha firmado sus fichajes del mes', para: 'oficina' },
  CITA_TUYA: { label: 'Te dan, cambian o quitan una cita', para: 'taller' },
  CORRECCION_RESPUESTA: { label: 'Te aprueban o rechazan una corrección de fichaje', para: 'taller' },
  PEDIDO_LLEGAR: { label: 'Pedidos de material por llegar', para: 'almacen' },
  EXTRA_RESPUESTA: {
    label: 'El cliente responde a un extra que pediste',
    para: 'taller',
  },
} as const;
export type TipoAviso = keyof typeof TIPOS_AVISO;

type NotifyInput = {
  tipo: TipoAviso;
  title: string;
  body: string;
  url?: string;
  userIds?: Array<number | null | undefined>;
  userNames?: Array<string | null | undefined>;
  roles?: string[];
  /** Quien lo provoca no recibe su propio aviso. */
  exceptName?: string | null;
  /** Urgente: suena también fuera de horas. */
  urgente?: boolean;
};

const TZ = 'Europe/Madrid';

/** «hoy 8:30», «mañana 10:00» o «lun 7 dic, 8:30». */
export function cuando(d: Date | string | null | undefined): string {
  if (!d) return '';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return '';
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: TZ });
  const hora = date.toLocaleTimeString('es-ES', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: TZ,
  });
  const now = new Date();
  if (day(date) === day(now)) return `hoy ${hora}`;
  if (day(date) === day(new Date(now.getTime() + 86_400_000)))
    return `mañana ${hora}`;
  const f = date.toLocaleDateString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: TZ,
  });
  return `${f.replace(/\./g, '')}, ${hora}`;
}

@Injectable()
export class AvisosService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private readonly pushOn: boolean;

  constructor(private readonly db: DatabaseService) {
    const pub = process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? '';
    const priv = process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? '';
    this.pushOn = Boolean(pub && priv);
    if (this.pushOn) {
      webpush.setVapidDetails(
        process.env.WEB_PUSH_VAPID_SUBJECT ?? 'mailto:admin@taller-app.local',
        pub,
        priv,
      );
    }
  }

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS user_notifications (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        url TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        read_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_user_notifications_user ON user_notifications(user_id, id DESC);
      CREATE TABLE IF NOT EXISTS user_notification_prefs (
        user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        muted_json JSONB NOT NULL DEFAULT '[]'::jsonb
      );
      ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
    `);
    // Los 3 avisos por cita de Google (a todos) se sustituyen por avisos a quien le toca.
    await this.db.query(
      `UPDATE notification_jobs SET status = 'SKIPPED', last_error = 'Sustituido por avisos por persona'
       WHERE status = 'PENDING' AND type LIKE 'GCAL_%'`,
    );
    const enabled =
      (process.env.NOTIFICATION_WORKER_ENABLED ?? 'true').toLowerCase() !==
      'false';
    if (!enabled) return;
    this.timer = setInterval(
      () => void this.tick().catch(() => undefined),
      5 * 60_000,
    );
    void this.tick().catch(() => undefined);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Guarda el aviso en la bandeja de cada destinatario y lo manda al móvil. Nunca falla hacia fuera. */
  async notify(input: NotifyInput): Promise<number> {
    try {
      const generic = (
        process.env.GOOGLE_IMPORT_TECHNICIAN_LOGIN ?? 'tecnico'
      ).trim();
      const ids = (input.userIds ?? [])
        .filter((x): x is number => Number.isFinite(Number(x)) && Number(x) > 0)
        .map(Number);
      const names = (input.userNames ?? []).filter((x): x is string =>
        Boolean(x && x.trim()),
      );
      const res = await this.db.query<{ id: number }>(
        `SELECT u.id FROM users u
         LEFT JOIN user_notification_prefs p ON p.user_id = u.id
         WHERE u.is_active = TRUE AND COALESCE(u.login_name, '') <> $1
           AND (u.id = ANY($2::bigint[]) OR u.name = ANY($3::text[])
                OR u.role = ANY($4::text[]) OR u.roles_json ?| $4::text[])
           AND ($5::text IS NULL OR u.name <> $5)
           AND NOT COALESCE(p.muted_json ? $6, FALSE)`,
        [
          generic,
          ids,
          names,
          input.roles ?? [],
          input.exceptName?.trim() || null,
          input.tipo,
        ],
      );
      const to = res.rows.map((r) => Number(r.id));
      if (!to.length) return 0;
      const title = input.title.slice(0, 120);
      const body = input.body.slice(0, 300);
      const url = input.url ?? '/avisos';
      await this.db.query(
        `INSERT INTO user_notifications (user_id, type, title, body, url)
         SELECT unnest($1::bigint[]), $2, $3, $4, $5`,
        [to, input.tipo, title, body, url],
      );
      if (input.urgente || !this.horasDeSilencio()) {
        void this.push(to, {
          title,
          body,
          url,
          tag: `${input.tipo}-${Date.now()}`,
        }).catch(() => undefined);
      }
      return to.length;
    } catch {
      return 0;
    }
  }

  /** Quién lleva el Almacén (ajuste «almacen_usuarios»; la primera vez, Víctor y Marisa). */
  async almacen(): Promise<number[]> {
    const r = await this.db.query<{ value: string }>(
      `SELECT value FROM app_settings WHERE key = 'almacen_usuarios'`,
    );
    if (r.rows[0])
      return r.rows[0].value
        .split(',')
        .map(Number)
        .filter((n) => n > 0);
    const u = await this.db.query<{ id: number }>(
      `SELECT id FROM users WHERE is_active AND name IN ('Victor', 'Víctor', 'Marisa') ORDER BY id`,
    );
    const ids = u.rows.map((x) => Number(x.id));
    if (ids.length)
      await this.db.query(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('almacen_usuarios', $1, NOW()) ON CONFLICT (key) DO NOTHING`,
        [ids.join(',')],
      );
    return ids;
  }

  /** Los de Almacén y Administración, que lo ve todo. */
  async almacenYAdmin(): Promise<number[]> {
    const u = await this.db.query<{ id: number }>(
      `SELECT id FROM users WHERE is_active AND (role = 'Administración' OR roles_json ? 'Administración')`,
    );
    return [
      ...new Set([...(await this.almacen()), ...u.rows.map((x) => Number(x.id))]),
    ];
  }

  // ── Bandeja ──────────────────────────────────────────────

  /** Los de hoy. Los de días anteriores desaparecen en cuanto se han visto. */
  async list(userId: number) {
    const rows = await this.db.query<{
      id: number;
      type: string;
      title: string;
      body: string;
      url: string | null;
      created_at: string;
      read_at: string | null;
    }>(
      `SELECT id, type, title, body, url, created_at, read_at FROM user_notifications
       WHERE user_id = $1
         AND (read_at IS NULL OR (created_at AT TIME ZONE '${TZ}')::date = (NOW() AT TIME ZONE '${TZ}')::date)
       ORDER BY id DESC LIMIT 60`,
      [userId],
    );
    return {
      unread: rows.rows.filter((r) => !r.read_at).length,
      items: rows.rows.map((r) => ({
        id: String(r.id),
        type: r.type,
        title: r.title,
        body: r.body,
        url: r.url,
        createdAt: r.created_at,
        read: Boolean(r.read_at),
      })),
    };
  }

  async unread(userId: number) {
    const r = await this.db.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM user_notifications WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    );
    return { unread: r.rows[0]?.n ?? 0 };
  }

  async markAllRead(userId: number) {
    await this.db.query(
      `UPDATE user_notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    );
    return { unread: 0 };
  }

  async prefs(userId: number, roles: string[]) {
    const r = await this.db.query<{ muted_json: unknown }>(
      `SELECT muted_json FROM user_notification_prefs WHERE user_id = $1`,
      [userId],
    );
    const muted = Array.isArray(r.rows[0]?.muted_json)
      ? (r.rows[0].muted_json as string[])
      : [];
    const oficina = roles.some((x) => OFICINA_AVISOS.includes(x));
    const taller = roles.includes('Técnico');
    const almacen = (await this.almacenYAdmin()).includes(userId);
    return (Object.keys(TIPOS_AVISO) as TipoAviso[])
      .filter((t) => 
        ({ oficina, taller, almacen })[TIPOS_AVISO[t].para],
      )
      .map((t) => ({
        tipo: t,
        label: TIPOS_AVISO[t].label,
        on: !muted.includes(t),
      }));
  }

  async setPref(userId: number, roles: string[], tipo: string, on: boolean) {
    if (!(tipo in TIPOS_AVISO)) return this.prefs(userId, roles);
    await this.db.query(
      `INSERT INTO user_notification_prefs (user_id, muted_json) VALUES ($1, '[]'::jsonb)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    await this.db.query(
      on
        ? `UPDATE user_notification_prefs SET muted_json = muted_json - $2 WHERE user_id = $1`
        : `UPDATE user_notification_prefs SET muted_json = CASE WHEN muted_json ? $2 THEN muted_json ELSE muted_json || to_jsonb($2::text) END WHERE user_id = $1`,
      [userId, tipo],
    );
    return this.prefs(userId, roles);
  }

  // ── Citas del próximo día laborable (recordatorio al cliente por WhatsApp) ──

  /** Mañana; el viernes, sábado y domingo miran al lunes. */
  proximoDia(now = new Date()): { day: string; label: string } {
    const today = new Date(
      `${now.toLocaleDateString('en-CA', { timeZone: TZ })}T12:00:00Z`,
    );
    const dow = today.getUTCDay();
    const add = dow === 5 ? 3 : dow === 6 ? 2 : 1;
    const next = new Date(today.getTime() + add * 86_400_000);
    const day = next.toISOString().slice(0, 10);
    const label = add === 1 ? 'mañana' : 'el lunes';
    return { day, label };
  }

  async citasProximoDia() {
    const { day, label } = this.proximoDia();
    const rows = await this.db.query<{
      id: number;
      start_at: string;
      work_type: string | null;
      notes: string;
      reminder_sent_at: string | null;
      client_name: string | null;
      client_phone: string | null;
      plate: string | null;
      tech_name: string | null;
      work_order_id: number | null;
    }>(
      `SELECT a.id, a.start_at, a.work_type, a.notes, a.reminder_sent_at, a.work_order_id,
              c.name AS client_name, c.phone AS client_phone, v.plate, u.name AS tech_name
       FROM appointments a
       LEFT JOIN clients c ON c.id = a.client_id
       LEFT JOIN vehicles v ON v.id = a.vehicle_id
       LEFT JOIN users u ON u.id = a.technician_id
       WHERE a.status = 'ACTIVE' AND a.start_at IS NOT NULL
         AND (a.start_at AT TIME ZONE '${TZ}')::date = $1::date
       ORDER BY a.start_at ASC`,
      [day],
    );
    const fecha = new Date(`${day}T12:00:00Z`).toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
    return {
      day,
      label,
      fecha,
      items: rows.rows.map((r) => {
        const cliente = isPlaceholderClient(r.client_name)
          ? null
          : r.client_name;
        const matricula = isPlaceholderPlate(r.plate) ? null : r.plate;
        const digits = (r.client_phone ?? '').replace(/[^\d]/g, '');
        const hora = new Date(r.start_at).toLocaleTimeString('es-ES', {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: TZ,
        });
        const trabajo = (r.work_type || '').trim();
        // Mismo mensaje que se usaba desde «Hoy».
        const texto = `Hola${cliente ? ` ${cliente}` : ''}, le recordamos su cita en Talleres MALU ${label === 'mañana' ? `mañana, ${fecha}` : `el ${fecha}`}, a las ${hora}${trabajo ? `, para ${trabajo.toLowerCase()}` : ''}${matricula ? ` del vehículo ${matricula}` : ''}. Estamos en el Polígono Torrehierro, C/ Marconi 393B (Talavera). Si no puede venir, avísenos por aquí. ¡Gracias!`;
        return {
          id: String(r.id),
          workOrderId: r.work_order_id ? String(r.work_order_id) : null,
          hora,
          cliente,
          telefono: digits.length >= 9 ? r.client_phone : null,
          matricula,
          trabajo: r.work_type || r.notes || 'Cita',
          tecnico: r.tech_name,
          enviado: Boolean(r.reminder_sent_at),
          whatsappUrl:
            digits.length >= 9
              ? `https://wa.me/${digits.length === 9 ? `34${digits}` : digits}?text=${encodeURIComponent(texto)}`
              : null,
        };
      }),
    };
  }

  async marcarRecordatorio(appointmentId: number, sent: boolean) {
    await this.db.query(
      `UPDATE appointments SET reminder_sent_at = ${sent ? 'NOW()' : 'NULL'} WHERE id = $1`,
      [appointmentId],
    );
    return { ok: true };
  }

  // ── Interno ──────────────────────────────────────────────

  private async tick() {
    await this.resumenCitasManana();
    await this.db.query(
      `DELETE FROM user_notifications WHERE created_at < NOW() - INTERVAL '90 days'`,
    );
  }

  /** De lunes a viernes, a las 17:00, a la oficina: cuántas citas hay el próximo día. */
  private async resumenCitasManana() {
    const now = new Date();
    const hour = Number(
      now.toLocaleString('en-GB', {
        hour: '2-digit',
        hour12: false,
        timeZone: TZ,
      }),
    );
    const desde = Number(process.env.AVISO_CITAS_MANANA_HORA ?? 17);
    const dow = new Date(
      `${now.toLocaleDateString('en-CA', { timeZone: TZ })}T12:00:00Z`,
    ).getUTCDay();
    if (dow === 0 || dow === 6 || hour < desde || hour >= 21) return;
    const today = now.toLocaleDateString('en-CA', { timeZone: TZ });
    const claimed = await this.db.query(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('aviso_citas_manana_dia', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
       WHERE app_settings.value IS DISTINCT FROM EXCLUDED.value
       RETURNING key`,
      [today],
    );
    if (!claimed.rows[0]) return;
    const { label, items } = await this.citasProximoDia();
    const conMovil = items.filter((i) => i.whatsappUrl && !i.enviado).length;
    if (!items.length) return;
    const quien = label === 'mañana' ? 'Mañana' : 'El lunes';
    await this.notify({
      tipo: 'CITAS_MANANA',
      roles: OFICINA_AVISOS,
      title: `${quien} hay ${items.length} cita${items.length > 1 ? 's' : ''}`,
      body: conMovil
        ? `Pulsa para mandar el recordatorio por WhatsApp a ${conMovil} cliente${conMovil > 1 ? 's' : ''}.`
        : 'Pulsa para verlas. Ninguna tiene móvil para avisar por WhatsApp.',
      url: '/avisos/manana',
    });
  }

  /** De 21:00 a 7:00 no suena nada (salvo lo urgente); queda en la bandeja. */
  private horasDeSilencio() {
    const hour = Number(
      new Date().toLocaleString('en-GB', {
        hour: '2-digit',
        hour12: false,
        timeZone: TZ,
      }),
    );
    return hour >= 21 || hour < 7;
  }

  private async push(
    userIds: number[],
    payload: { title: string; body: string; url: string; tag: string },
  ) {
    if (!this.pushOn) return;
    const subs = await this.db.query<{
      id: number;
      endpoint: string;
      p256dh: string;
      auth: string;
    }>(
      `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY($1::bigint[])`,
      [userIds],
    );
    for (const s of subs.rows) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 6 * 3600 },
        );
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410)
          await this.db.query(`DELETE FROM push_subscriptions WHERE id = $1`, [
            s.id,
          ]);
      }
    }
  }
}
