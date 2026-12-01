import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { isPlaceholderClient, isPlaceholderPlate, normalizePlate, plateSql } from '../datos/datos.helpers';

export interface ClientRow {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  code: string | null;
  tax_id: string | null;
  city: string | null;
  created_at: string;
  plates: string[];
  models: string[];
  last_appointment: string | null;
}

@Injectable()
export class ClientsService {
  constructor(private readonly db: DatabaseService) {}

  async search(q: string, limit = 20): Promise<ClientRow[]> {
    const term = `%${q.toLowerCase()}%`;
    // La matrícula se compara sin espacios, guiones ni puntos: «5555 dsn» encuentra «5555DSN».
    const plateTerm = normalizePlate(q) ? `%${normalizePlate(q)}%` : null;
    const rows = await this.db.query<{
      id: number; name: string; phone: string | null; email: string | null;
      company: string | null; code: string | null; tax_id: string | null; city: string | null; created_at: string;
      plates: string; models: string; last_appointment: string | null;
    }>(
      `SELECT c.id, c.name, c.phone, c.email, c.company, c.code, c.tax_id, c.city, c.created_at,
              STRING_AGG(DISTINCT v.plate, ',' ORDER BY v.plate) AS plates,
              STRING_AGG(DISTINCT v.model, ',' ORDER BY v.model) AS models,
              MAX(a.start_at) AS last_appointment
         FROM clients c
         LEFT JOIN vehicles v ON v.client_id = c.id
         LEFT JOIN appointments a ON a.client_id = c.id AND a.status = 'ACTIVE'
        WHERE LOWER(c.name) <> 'cliente google' AND (
              LOWER(c.name) LIKE $1
           OR c.phone LIKE $1
           OR LOWER(COALESCE(c.company,'')) LIKE $1
           OR LOWER(COALESCE(c.email,'')) LIKE $1
           OR c.code = $4::text
           OR (length($5::text) >= 5 AND regexp_replace(upper(COALESCE(c.tax_id,'')), '[^A-Z0-9]', '', 'g') LIKE '%' || $5::text || '%')
           OR EXISTS (SELECT 1 FROM vehicles vv WHERE vv.client_id = c.id
                      AND (LOWER(vv.plate) LIKE $1 OR ${plateSql('vv.plate')} LIKE $3)))
        GROUP BY c.id
        ORDER BY MAX(a.start_at) DESC NULLS LAST, c.name
        LIMIT $2`,
      [term, limit, plateTerm, q.trim(), q.toUpperCase().replace(/[^A-Z0-9]/g, '')],
    );
    return rows.rows.map((r) => ({
      ...r,
      plates: r.plates ? r.plates.split(',').filter((x) => x && !isPlaceholderPlate(x)) : [],
      models: r.models ? r.models.split(',').filter(Boolean) : [],
    }));
  }

  async findById(id: number) {
    const clientRes = await this.db.query<{
      id: number; name: string; phone: string | null; email: string | null;
      company: string | null; created_at: string; code: string | null; tax_id: string | null;
      address: string | null; city: string | null; postal_code: string | null; province: string | null;
    }>(
      `SELECT id, name, phone, email, company, created_at, code, tax_id, address, city, postal_code, province
         FROM clients WHERE id = $1`,
      [id],
    );
    if (!clientRes.rows[0]) return null;
    const client = clientRes.rows[0];

    const vehiclesRes = await this.db.query<{
      id: number; plate: string; model: string | null; vin: string | null;
      vehicle_type: string | null; created_at: string;
    }>(
      `SELECT id, plate, model, vin, vehicle_type, created_at FROM vehicles WHERE client_id = $1 ORDER BY created_at DESC`,
      [id],
    );

    const appsRes = await this.db.query<{
      id: number; work_type: string | null; start_at: string | null;
      status: string; plate: string | null;
    }>(
      `SELECT a.id, a.work_type, a.start_at, a.status, v.plate
         FROM appointments a
         LEFT JOIN vehicles v ON v.id = a.vehicle_id
        WHERE a.client_id = $1
        ORDER BY a.start_at DESC NULLS LAST
        LIMIT 20`,
      [id],
    );

    return {
      ...client,
      vehicles: vehiclesRes.rows.filter((v) => !isPlaceholderPlate(v.plate)),
      appointments: appsRes.rows.map((a) => ({ ...a, plate: isPlaceholderPlate(a.plate) ? null : a.plate })),
    };
  }

  async update(id: number, data: {
    name?: string; phone?: string; email?: string; company?: string;
    tax_id?: string; address?: string; city?: string; postal_code?: string; province?: string;
  }) {
    const current = await this.db.query<{ name: string }>('SELECT name FROM clients WHERE id = $1', [id]);
    if (isPlaceholderClient(current.rows[0]?.name)) {
      throw new BadRequestException('Este cliente es de relleno: corrige el cliente desde la cita.');
    }
    await this.db.query(
      `UPDATE clients
          SET name    = COALESCE($2, name),
              phone   = COALESCE($3, phone),
              email   = COALESCE($4, email),
              company = COALESCE($5, company),
              tax_id  = COALESCE($6, tax_id),
              address = COALESCE($7, address),
              city    = COALESCE($8, city),
              postal_code = COALESCE($9, postal_code),
              province = COALESCE($10, province)
        WHERE id = $1`,
      [id, data.name ?? null, data.phone ?? null, data.email ?? null, data.company ?? null,
       data.tax_id ?? null, data.address ?? null, data.city ?? null, data.postal_code ?? null, data.province ?? null],
    );
    return this.findById(id);
  }
}
