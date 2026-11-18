import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { findOrCreateClient, foldSql, PLACEHOLDER_CLIENT, PLACEHOLDER_PLATE_SQL, plateSql, splitClientFromTitle } from './datos.helpers';

// Limpieza de datos que corre sola:
//  · Matrículas en un solo formato (y vehículos repetidos fundidos en uno).
//  · Citas viejas que nadie movió se archivan solas.
//  · Citas de Google con el cliente entre paréntesis en el título («Revisión tacógrafo (AUTASA)»).

@Injectable()
export class DatosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Datos');
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly db: DatabaseService) {}

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async onModuleInit() {
    await this.db.query(`
      ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
      ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS next_tacho_revision DATE;
      ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS tacho_reminder_done_for DATE;
    `);

    await this.normalizePlates();
    await this.clientsFromTitles();
    await this.archiveOldAppointments();

    if ((process.env.NOTIFICATION_WORKER_ENABLED ?? 'true').toLowerCase() !== 'false') {
      this.timer = setInterval(() => void this.housekeeping().catch(() => undefined), 30 * 60_000);
    }
  }

  private async housekeeping() {
    await this.archiveOldAppointments();
  }

  // Una sola consulta con varias sentencias = una transacción: o se hace todo o nada. Se puede repetir sin daño.
  private async normalizePlates() {
    const norm = plateSql('plate');
    const real = `plate !~* '${PLACEHOLDER_PLATE_SQL}'`; // los códigos de «sin matrícula» no se tocan
    const before = await this.db.query<{ v: string; w: string }>(`
      SELECT (SELECT COUNT(*) FROM vehicles WHERE plate <> ${norm} AND ${real}) AS v,
             (SELECT COUNT(*) FROM work_orders WHERE plate <> ${norm} AND ${real}) AS w
    `);
    if (before.rows[0].v === '0' && before.rows[0].w === '0') return;

    await this.db.query(`
      CREATE TEMP TABLE plate_dups ON COMMIT DROP AS
      SELECT v.id AS dup_id, k.keep_id
      FROM vehicles v
      JOIN (
        SELECT DISTINCT ON (${norm}) ${norm} AS norm, id AS keep_id
        FROM vehicles WHERE ${real} ORDER BY ${norm}, created_at, id
      ) k ON k.norm = ${plateSql('v.plate')} AND v.id <> k.keep_id;

      UPDATE vehicles keep SET
        client_id = COALESCE(keep.client_id, d.client_id),
        model = COALESCE(NULLIF(keep.model, ''), d.model),
        vin = COALESCE(NULLIF(keep.vin, ''), d.vin),
        vehicle_type = COALESCE(NULLIF(keep.vehicle_type, ''), d.vehicle_type),
        tachograph_model = COALESCE(NULLIF(keep.tachograph_model, ''), d.tachograph_model),
        next_tacho_revision = COALESCE(keep.next_tacho_revision, d.next_tacho_revision),
        tacho_reminder_done_for = COALESCE(keep.tacho_reminder_done_for, d.tacho_reminder_done_for)
      FROM (
        SELECT p.keep_id,
          (array_agg(v.client_id ORDER BY v.created_at, v.id) FILTER (WHERE v.client_id IS NOT NULL))[1] AS client_id,
          (array_agg(v.model ORDER BY v.created_at, v.id) FILTER (WHERE COALESCE(v.model, '') <> ''))[1] AS model,
          (array_agg(v.vin ORDER BY v.created_at, v.id) FILTER (WHERE COALESCE(v.vin, '') <> ''))[1] AS vin,
          (array_agg(v.vehicle_type ORDER BY v.created_at, v.id) FILTER (WHERE COALESCE(v.vehicle_type, '') <> ''))[1] AS vehicle_type,
          (array_agg(v.tachograph_model ORDER BY v.created_at, v.id) FILTER (WHERE COALESCE(v.tachograph_model, '') <> ''))[1] AS tachograph_model,
          MAX(v.next_tacho_revision) AS next_tacho_revision,
          MAX(v.tacho_reminder_done_for) AS tacho_reminder_done_for
        FROM plate_dups p JOIN vehicles v ON v.id = p.dup_id
        GROUP BY p.keep_id
      ) d
      WHERE keep.id = d.keep_id;

      UPDATE work_orders wo SET vehicle_id = p.keep_id FROM plate_dups p WHERE wo.vehicle_id = p.dup_id;
      UPDATE appointments a SET vehicle_id = p.keep_id FROM plate_dups p WHERE a.vehicle_id = p.dup_id;
      DELETE FROM vehicles WHERE id IN (SELECT dup_id FROM plate_dups);

      UPDATE vehicles SET plate = ${norm} WHERE plate <> ${norm} AND ${norm} <> '' AND ${real};
      UPDATE work_orders SET plate = ${norm} WHERE plate <> ${norm} AND ${norm} <> '' AND ${real};
    `);
    this.logger.log(
      `Matrículas normalizadas: ${before.rows[0].v} vehículos y ${before.rows[0].w} órdenes (repetidos fundidos).`,
    );
  }

  // Citas todavía en PROGRAMADA de un día ya pasado (hora de Madrid) → archivadas. Si alguien la mueve, deja de estarlo.
  private async archiveOldAppointments() {
    const archived = await this.db.query(`
      UPDATE work_orders wo SET archived_at = NOW()
      WHERE wo.status = 'PROGRAMADA' AND wo.archived_at IS NULL
        AND (COALESCE(
              wo.scheduled_start,
              (SELECT a.start_at FROM appointments a WHERE a.work_order_id = wo.id ORDER BY a.created_at DESC LIMIT 1),
              wo.created_at
            ) AT TIME ZONE 'Europe/Madrid')::date < (NOW() AT TIME ZONE 'Europe/Madrid')::date
    `);
    const restored = await this.db.query(
      `UPDATE work_orders SET archived_at = NULL WHERE archived_at IS NOT NULL AND status <> 'PROGRAMADA'`,
    );
    if (archived.rowCount || restored.rowCount) {
      this.logger.log(`Citas archivadas: ${archived.rowCount ?? 0}; desarchivadas: ${restored.rowCount ?? 0}.`);
    }
  }

  // Una vez: citas y órdenes sin cliente cuyo título acaba en «(CLIENTE)» → se les pone ese cliente.
  private async clientsFromTitles() {
    const noClient = (alias: string) =>
      `(${alias}.client_id IS NULL OR EXISTS (SELECT 1 FROM clients c WHERE c.id = ${alias}.client_id AND ${foldSql('c.name')} = ${foldSql(`'${PLACEHOLDER_CLIENT}'`)}))`;
    const pattern = `'\\([^()]+\\)\\s*$'`;

    const appts = await this.db.query<{ id: number; work_type: string; work_order_id: number | null; vehicle_id: number | null }>(
      `SELECT a.id, a.work_type, a.work_order_id, a.vehicle_id FROM appointments a
       WHERE ${noClient('a')} AND a.work_type ~ ${pattern}`,
    );
    const orders = await this.db.query<{ id: number; title: string; vehicle_id: number | null }>(
      `SELECT wo.id, wo.title, wo.vehicle_id FROM work_orders wo
       WHERE ${noClient('wo')} AND wo.title ~ ${pattern}`,
    );

    // Primero las órdenes (así su título también queda sin el paréntesis), luego las citas.
    let fixed = 0;
    for (const wo of orders.rows) {
      const split = splitClientFromTitle(wo.title);
      if (!split) continue;
      const clientId = await findOrCreateClient(this.db, { name: split.client, company: split.client });
      await this.db.query(`UPDATE work_orders SET client_id = $2, title = $3 WHERE id = $1`, [wo.id, clientId, split.title]);
      if (wo.vehicle_id) {
        await this.db.query(`UPDATE vehicles SET client_id = $2 WHERE id = $1 AND plate !~* '${PLACEHOLDER_PLATE_SQL}' AND ${noClient('vehicles')}`, [wo.vehicle_id, clientId]);
      }
      fixed += 1;
    }
    for (const a of appts.rows) {
      const split = splitClientFromTitle(a.work_type);
      if (!split) continue;
      const clientId = await findOrCreateClient(this.db, { name: split.client, company: split.client });
      await this.db.query(`UPDATE appointments SET client_id = $2, work_type = $3 WHERE id = $1`, [a.id, clientId, split.title]);
      if (a.vehicle_id) {
        await this.db.query(`UPDATE vehicles SET client_id = $2 WHERE id = $1 AND plate !~* '${PLACEHOLDER_PLATE_SQL}' AND ${noClient('vehicles')}`, [a.vehicle_id, clientId]);
      }
      if (a.work_order_id) {
        await this.db.query(
          `UPDATE work_orders wo SET client_id = $2 WHERE wo.id = $1 AND ${noClient('wo')}`,
          [a.work_order_id, clientId],
        );
      }
      fixed += 1;
    }
    if (fixed) this.logger.log(`Clientes sacados del título: ${fixed} citas/órdenes.`);
  }
}
