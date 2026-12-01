import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { AvisosService } from '../avisos/avisos.service';
import { FichajeService } from './fichaje.service';

/**
 * Firma mensual de los fichajes.
 *
 * El día 1 de cada mes (desde las 8:00) se prepara para cada persona enlazada con Tolday
 * el documento de su mes anterior: todos sus días con entrada, salida, pausa y horas, y
 * los totales. Le llega a la campanita y lo firma con el dedo. Se guarda una huella
 * (SHA-256) del contenido exacto que firmó, la firma, la hora y desde qué aparato.
 * Mientras no está firmado, el documento se rehace al abrirlo (así recoge las
 * correcciones aprobadas); una vez firmado ya no cambia.
 */
const TZ = 'Europe/Madrid';
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;

type Contenido = {
  empresa: string;
  persona: string;
  mes: string;
  dias: Array<{
    fecha: string;
    entrada: string | null;
    salida: string | null;
    pausa: number;
    trabajado: number;
    previsto: number;
    ausencia: string | null;
    salidaAutomatica: boolean;
  }>;
  totales: { trabajado: number; previsto: number; diferencia: number };
};

function madrid(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return { ymd: `${p.year}-${p.month}-${p.day}`, dia: Number(p.day), hora: Number(p.hour) };
}
const mesAnterior = (ymd: string) => {
  const d = new Date(`${ymd.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};
const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const textoMes = (m: string) => `${NOMBRE_MES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;

@Injectable()
export class FirmasService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly db: DatabaseService,
    private readonly avisos: AvisosService,
    private readonly fichaje: FichajeService,
  ) {}
  private readonly logger = new Logger('FirmaMensual');
  private timer: NodeJS.Timeout | null = null;

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS fichaje_firmas_mes (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mes TEXT NOT NULL,
        contenido JSONB NOT NULL,
        huella TEXT NOT NULL,
        estado TEXT NOT NULL DEFAULT 'PENDIENTE',
        firmante TEXT,
        firma_png TEXT,
        firmado_at TIMESTAMPTZ,
        aparato TEXT,
        recordado_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, mes)
      );
    `);
    if (this.fichaje.configured && (process.env.FICHAJE_FIRMA_MENSUAL ?? 'true') !== 'false') {
      const tick = () =>
        void this.tick().catch((e) => this.logger.warn(String((e as Error)?.message ?? e)));
      setTimeout(tick, 60_000);
      this.timer = setInterval(tick, 15 * 60_000);
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Día 1 desde las 8:00: documentos del mes anterior. Día 3 desde las 9:00: recordatorio. */
  private async tick() {
    const ahora = madrid();
    const mes = mesAnterior(ahora.ymd);
    if (ahora.dia === 1 && ahora.hora >= 8) await this.generar(mes);
    if (ahora.dia >= 3 && ahora.dia <= 10 && ahora.hora >= 9) await this.recordar(mes);
  }

  private async desde(): Promise<string> {
    const r = await this.db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'fichaje_desde'`);
    return r.rows[0]?.value ?? '2026-12-01';
  }

  private async contenido(userId: number, mes: string): Promise<Contenido> {
    const u = await this.db.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId]);
    const h = await this.fichaje.horas(userId, mes);
    const dias = [...(h.dias ?? [])]
      .filter((d) => d.fecha.startsWith(mes))
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((d) => ({
        fecha: d.fecha,
        entrada: d.entrada,
        salida: d.salida,
        pausa: d.pausa,
        trabajado: d.trabajado,
        previsto: d.previsto,
        ausencia: d.ausencia,
        salidaAutomatica: d.salidaAutomatica,
      }));
    const trabajado = dias.reduce((n, d) => n + d.trabajado, 0);
    const previsto = dias.reduce((n, d) => n + d.previsto, 0);
    return {
      empresa: 'TALLERES MALU',
      persona: u.rows[0]?.name ?? '',
      mes,
      dias,
      totales: { trabajado, previsto, diferencia: trabajado - previsto },
    };
  }

  private huella(c: Contenido) {
    return createHash('sha256').update(JSON.stringify(c)).digest('hex');
  }

  /** Crea (o rehace si sigue sin firmar) el documento de cada persona y le avisa. */
  async generar(mes: string, soloUserId?: number) {
    if (!MES.test(mes)) throw new BadRequestException('Mes no válido.');
    if (`${mes}-31` < (await this.desde())) throw new BadRequestException('Ese mes es anterior al fichaje con la app.');
    if (mes >= madrid().ymd.slice(0, 7)) throw new BadRequestException('Solo se firman meses ya terminados.');
    const users = await this.db.query<{ id: number; name: string }>(
      `SELECT id, name FROM users WHERE is_active = TRUE AND tolday_employee_id IS NOT NULL ${soloUserId ? 'AND id = $1' : ''} ORDER BY name`,
      soloUserId ? [soloUserId] : [],
    );
    let nuevos = 0;
    for (const u of users.rows) {
      const c = await this.contenido(u.id, mes);
      if (!c.dias.some((d) => d.entrada || d.previsto)) continue; // nada que firmar ese mes
      const r = await this.db.query<{ nuevo: boolean }>(
        `INSERT INTO fichaje_firmas_mes (user_id, mes, contenido, huella)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, mes) DO UPDATE
           SET contenido = EXCLUDED.contenido, huella = EXCLUDED.huella, updated_at = NOW()
           WHERE fichaje_firmas_mes.estado = 'PENDIENTE'
         RETURNING (xmax = 0) AS nuevo`,
        [u.id, mes, JSON.stringify(c), this.huella(c)],
      );
      if (r.rows[0]?.nuevo) {
        nuevos++;
        await this.avisos.notify({
          tipo: 'FICHAJE_FIRMA_MES',
          userIds: [u.id],
          title: `Firma tus fichajes de ${textoMes(mes)}`,
          body: 'Revisa tus entradas y salidas del mes y fírmalas con el dedo. Si algo está mal, pide una corrección antes de firmar.',
          url: `/fichaje/firma/${mes}`,
        });
      }
    }
    if (nuevos) this.logger.log(`Documentos de ${mes} preparados: ${nuevos}`);
    return { mes, nuevos };
  }

  private async recordar(mes: string) {
    const pend = await this.db.query<{ id: number; user_id: number; name: string }>(
      `SELECT f.id, f.user_id, u.name FROM fichaje_firmas_mes f JOIN users u ON u.id = f.user_id
       WHERE f.mes = $1 AND f.estado = 'PENDIENTE' AND f.recordado_at IS NULL`,
      [mes],
    );
    if (!pend.rows.length) return;
    for (const p of pend.rows) {
      await this.avisos.notify({
        tipo: 'FICHAJE_FIRMA_MES',
        userIds: [p.user_id],
        title: `Te falta firmar tus fichajes de ${textoMes(mes)}`,
        body: 'Ábrelo y fírmalo con el dedo; tarda un minuto.',
        url: `/fichaje/firma/${mes}`,
      });
      await this.db.query('UPDATE fichaje_firmas_mes SET recordado_at = NOW() WHERE id = $1', [p.id]);
    }
    await this.avisos.notify({
      tipo: 'FICHAJE_FIRMAS_PENDIENTES',
      roles: ['Administración'],
      title: `${pend.rows.length} sin firmar los fichajes de ${textoMes(mes)}`,
      body: pend.rows.map((p) => p.name).join(', '),
      url: `/fichaje/firmas?mes=${mes}`,
    });
  }

  private vista(r: Record<string, unknown> | undefined) {
    if (!r) return null;
    return {
      mes: r.mes as string,
      estado: r.estado as 'PENDIENTE' | 'FIRMADA',
      contenido: r.contenido as Contenido,
      huella: r.huella as string,
      firmante: (r.firmante as string | null) ?? null,
      firma: (r.firma_png as string | null) ?? null,
      firmadoAt: (r.firmado_at as string | null) ?? null,
    };
  }

  async mias(userId: number) {
    const r = await this.db.query<{ mes: string; estado: string; firmado_at: string | null }>(
      `SELECT mes, estado, firmado_at FROM fichaje_firmas_mes WHERE user_id = $1 ORDER BY mes DESC LIMIT 24`,
      [userId],
    );
    return r.rows.map((x) => ({ mes: x.mes, estado: x.estado, firmadoAt: x.firmado_at }));
  }

  /** El documento de una persona; si sigue sin firmar se rehace para que salga al día. */
  async documento(userId: number, mes: string) {
    if (!MES.test(mes)) throw new BadRequestException('Mes no válido.');
    const actual = await this.db.query<Record<string, unknown>>(
      'SELECT * FROM fichaje_firmas_mes WHERE user_id = $1 AND mes = $2',
      [userId, mes],
    );
    if (!actual.rows[0]) throw new NotFoundException('Todavía no hay documento de ese mes.');
    if (actual.rows[0].estado === 'PENDIENTE') {
      const c = await this.contenido(userId, mes);
      const upd = await this.db.query<Record<string, unknown>>(
        `UPDATE fichaje_firmas_mes SET contenido = $3, huella = $4, updated_at = NOW()
         WHERE user_id = $1 AND mes = $2 AND estado = 'PENDIENTE' RETURNING *`,
        [userId, mes, JSON.stringify(c), this.huella(c)],
      );
      return this.vista(upd.rows[0] ?? actual.rows[0]);
    }
    return this.vista(actual.rows[0]);
  }

  async firmar(
    userId: number,
    mes: string,
    input: { huella?: string; firmante?: string; firma?: string },
    aparato: string,
  ) {
    if (!MES.test(mes)) throw new BadRequestException('Mes no válido.');
    const firma = String(input.firma ?? '');
    const firmante = String(input.firmante ?? '').trim().slice(0, 120);
    if (!firma.startsWith('data:image/png;base64,') || firma.length > 600_000)
      throw new BadRequestException('Falta la firma.');
    if (!firmante) throw new BadRequestException('Escribe tu nombre.');
    const doc = await this.db.query<{ huella: string; estado: string }>(
      'SELECT huella, estado FROM fichaje_firmas_mes WHERE user_id = $1 AND mes = $2',
      [userId, mes],
    );
    if (!doc.rows[0]) throw new NotFoundException('Todavía no hay documento de ese mes.');
    if (doc.rows[0].estado === 'FIRMADA') throw new BadRequestException('Este mes ya está firmado.');
    if (doc.rows[0].huella !== input.huella)
      throw new BadRequestException('El documento ha cambiado (por ejemplo, por una corrección). Revísalo otra vez y firma.');
    await this.db.query(
      `UPDATE fichaje_firmas_mes
          SET estado = 'FIRMADA', firmante = $3, firma_png = $4, firmado_at = NOW(), aparato = $5, updated_at = NOW()
        WHERE user_id = $1 AND mes = $2 AND estado = 'PENDIENTE'`,
      [userId, mes, firmante, firma, aparato.slice(0, 300)],
    );
    await this.db.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, actor_role, actor_name, payload_json)
       VALUES ('FICHAJE', $1, 'FIRMA_MES', 'Trabajador', $2, $3)`,
      [userId, firmante, JSON.stringify({ mes, huella: doc.rows[0].huella })],
    );
    return this.documento(userId, mes);
  }

  /** Administración: quién ha firmado un mes. */
  async estadoMes(mes: string) {
    if (!MES.test(mes)) throw new BadRequestException('Mes no válido.');
    const r = await this.db.query<{ user_id: number; name: string; estado: string; firmado_at: string | null }>(
      `SELECT f.user_id, u.name, f.estado, f.firmado_at
         FROM fichaje_firmas_mes f JOIN users u ON u.id = f.user_id
        WHERE f.mes = $1 ORDER BY f.estado DESC, u.name`,
      [mes],
    );
    const meses = await this.db.query<{ mes: string }>(
      `SELECT DISTINCT mes FROM fichaje_firmas_mes ORDER BY mes DESC LIMIT 24`,
    );
    return {
      mes,
      meses: meses.rows.map((x) => x.mes),
      personas: r.rows.map((x) => ({ userId: String(x.user_id), nombre: x.name, estado: x.estado, firmadoAt: x.firmado_at })),
    };
  }
}
