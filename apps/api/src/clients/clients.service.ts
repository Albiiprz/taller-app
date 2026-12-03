import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  isPlaceholderClient,
  isPlaceholderPlate,
  plateSql,
} from '../datos/datos.helpers';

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

  /**
   * Buscador que encuentra «de cualquier forma»: sin importar tildes ni mayúsculas, con las
   * palabras en cualquier orden («duque transportes»), y por nombre, nombre comercial,
   * población, correo, código de cliente, CIF (con o sin guiones), teléfono (con o sin
   * espacios) o matrícula. Cada palabra tiene que aparecer en alguno de esos datos.
   */
  async search(q: string, limit = 20): Promise<ClientRow[]> {
    const fold = (s: string) =>
      s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    // Un teléfono escrito con espacios o guiones («925 81 80 32») es una sola cosa.
    const soloNumero = /^[\d\s.+()-]+$/.test(q.trim()) && q.replace(/\D/g, '').length >= 6;
    const words = soloNumero
      ? [q.replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '')]
      : fold(q)
          .split(/\s+/)
          .map((w) => w.trim())
          .filter(Boolean)
          .slice(0, 6);
    if (!words.length) return [];
    const F = (expr: string) =>
      `translate(lower(COALESCE(${expr}, '')), 'áàäâãéèëêíìïîóòöôõúùüûçñ', 'aaaaaeeeeiiiiooooouuuucn')`;
    const params: unknown[] = [];
    const add = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const conds = words.map((w) => {
      const like = add(`%${w}%`);
      const alnum = w.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const digits = w.replace(/\D/g, '');
      const parts = [
        `${F('c.name')} LIKE ${like}`,
        `${F('c.company')} LIKE ${like}`,
        `${F('c.city')} LIKE ${like}`,
        `lower(COALESCE(c.email, '')) LIKE ${like}`,
        `c.code = ${add(w)}`,
      ];
      if (alnum.length >= 4) {
        const al = add(`%${alnum}%`);
        parts.push(
          `regexp_replace(upper(COALESCE(c.tax_id, '')), '[^A-Z0-9]', '', 'g') LIKE ${al}`,
        );
        parts.push(
          `EXISTS (SELECT 1 FROM vehicles vv WHERE vv.client_id = c.id AND ${plateSql('vv.plate')} LIKE ${al})`,
        );
      }
      if (digits.length >= 4) {
        parts.push(
          `regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') LIKE ${add(`%${digits}%`)}`,
        );
      }
      return `(${parts.join(' OR ')})`;
    });
    // La matrícula entera, aunque se escriba con espacios o guiones («4524 HJK»).
    const plateWhole = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const plateCond =
      plateWhole.length >= 5
        ? ` OR EXISTS (SELECT 1 FROM vehicles vp WHERE vp.client_id = c.id AND ${plateSql('vp.plate')} LIKE ${add(`%${plateWhole}%`)})`
        : '';
    const whole = add(q.trim());
    const starts = add(`${fold(q.trim())}%`);
    const lim = add(Math.min(50, Math.max(1, limit)));
    const rows = await this.db.query<{
      id: number;
      name: string;
      phone: string | null;
      email: string | null;
      company: string | null;
      code: string | null;
      tax_id: string | null;
      city: string | null;
      created_at: string;
      plates: string;
      models: string;
      last_appointment: string | null;
    }>(
      `SELECT c.id, c.name, c.phone, c.email, c.company, c.code, c.tax_id, c.city, c.created_at,
              STRING_AGG(DISTINCT v.plate, ',' ORDER BY v.plate) AS plates,
              STRING_AGG(DISTINCT v.model, ',' ORDER BY v.model) AS models,
              MAX(a.start_at) AS last_appointment
         FROM clients c
         LEFT JOIN vehicles v ON v.client_id = c.id
         LEFT JOIN appointments a ON a.client_id = c.id AND a.status = 'ACTIVE'
        WHERE LOWER(c.name) <> 'cliente google' AND ((${conds.join(' AND ')})${plateCond})
        GROUP BY c.id
        ORDER BY (c.code = ${whole}) DESC,
                 (${F('c.name')} LIKE ${starts} OR ${F('c.company')} LIKE ${starts}) DESC,
                 MAX(a.start_at) DESC NULLS LAST, c.name
        LIMIT ${lim}`,
      params,
    );
    return rows.rows.map((r) => ({
      ...r,
      plates: r.plates
        ? r.plates.split(',').filter((x) => x && !isPlaceholderPlate(x))
        : [],
      models: r.models ? r.models.split(',').filter(Boolean) : [],
    }));
  }

  /** Todos los clientes de la A a la Z, por páginas (sin los de relleno de Google). */
  async list(offset = 0, limit = 50) {
    const off = Math.max(0, Math.floor(offset) || 0);
    const lim = Math.min(200, Math.max(1, Math.floor(limit) || 50));
    const total = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM clients WHERE LOWER(name) <> 'cliente google'`,
    );
    const rows = await this.db.query<{
      id: number;
      name: string;
      phone: string | null;
      email: string | null;
      company: string | null;
      code: string | null;
      tax_id: string | null;
      city: string | null;
      created_at: string;
      plates: string | null;
    }>(
      `SELECT c.id, c.name, c.phone, c.email, c.company, c.code, c.tax_id, c.city, c.created_at,
              (SELECT STRING_AGG(DISTINCT v.plate, ',' ORDER BY v.plate) FROM vehicles v WHERE v.client_id = c.id) AS plates
         FROM clients c
        WHERE LOWER(c.name) <> 'cliente google'
        ORDER BY translate(lower(btrim(c.name)), 'áàäâãéèëêíìïîóòöôõúùüûç', 'aaaaaeeeeiiiiooooouuuuc'), c.id
        OFFSET $1 LIMIT $2`,
      [off, lim],
    );
    return {
      total: total.rows[0]?.n ?? 0,
      items: rows.rows.map((r) => ({
        ...r,
        plates: r.plates
          ? r.plates.split(',').filter((x) => x && !isPlaceholderPlate(x))
          : [],
        models: [] as string[],
        last_appointment: null,
      })),
    };
  }

  async findById(id: number) {
    const clientRes = await this.db.query<{
      id: number;
      name: string;
      phone: string | null;
      mobile: string | null;
      email: string | null;
      company: string | null;
      created_at: string;
      code: string | null;
      tax_id: string | null;
      address: string | null;
      city: string | null;
      postal_code: string | null;
      province: string | null;
    }>(
      `SELECT id, name, phone, mobile, email, company, created_at, code, tax_id, address, city, postal_code, province
         FROM clients WHERE id = $1`,
      [id],
    );
    if (!clientRes.rows[0]) return null;
    const client = clientRes.rows[0];

    const vehiclesRes = await this.db.query<{
      id: number;
      plate: string;
      model: string | null;
      vin: string | null;
      vehicle_type: string | null;
      created_at: string;
    }>(
      `SELECT id, plate, model, vin, vehicle_type, created_at FROM vehicles WHERE client_id = $1 ORDER BY created_at DESC`,
      [id],
    );

    const appsRes = await this.db.query<{
      id: number;
      work_type: string | null;
      start_at: string | null;
      status: string;
      plate: string | null;
      work_order_id: number | null;
    }>(
      `SELECT a.id, a.work_type, a.start_at, a.status, a.work_order_id, v.plate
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
      appointments: appsRes.rows.map((a) => ({
        ...a,
        plate: isPlaceholderPlate(a.plate) ? null : a.plate,
      })),
    };
  }

  async update(
    id: number,
    data: {
      name?: string;
      phone?: string;
      mobile?: string;
      email?: string;
      company?: string;
      tax_id?: string;
      address?: string;
      city?: string;
      postal_code?: string;
      province?: string;
    },
  ) {
    const current = await this.db.query<{ name: string }>(
      'SELECT name FROM clients WHERE id = $1',
      [id],
    );
    if (isPlaceholderClient(current.rows[0]?.name)) {
      throw new BadRequestException(
        'Este cliente es de relleno: corrige el cliente desde la cita.',
      );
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
              province = COALESCE($10, province),
              mobile  = COALESCE($11, mobile)
        WHERE id = $1`,
      [
        id,
        data.name ?? null,
        data.phone ?? null,
        data.email ?? null,
        data.company ?? null,
        data.tax_id ?? null,
        data.address ?? null,
        data.city ?? null,
        data.postal_code ?? null,
        data.province ?? null,
        data.mobile ?? null,
      ],
    );
    return this.findById(id);
  }
}
