import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { hashPin } from '../auth/pin';

type UserRow = {
  id: number;
  name: string;
  role: string;
  roles_json: unknown;
  login_name: string;
  must_change_pin: boolean;
  phone: string | null;
  email: string | null;
  birth_date: string | null;
  extra: string | null;
  avatar_data_url: string | null;
  is_active: boolean;
  updated_at: string;
  created_at: string;
};

type ListInput = {
  includeInactive?: boolean;
  role?: string;
};

@Injectable()
export class UsersService implements OnModuleInit {
  // Solo quedan 3 perfiles: Oficina, Técnico (= «Taller») y Administración.
  // Contabilidad e Inventario pasan a Oficina; Jefe de Taller pasa a Técnico + Oficina.
  async onModuleInit() {
    const res = await this.db.query<{ id: number; role: string; roles_json: unknown }>('SELECT id, role, roles_json FROM users');
    for (const u of res.rows) {
      const current = Array.isArray(u.roles_json) && u.roles_json.length ? (u.roles_json as string[]) : [u.role];
      const next: string[] = [];
      for (const r of current) {
        if (r === 'Contabilidad' || r === 'Inventario') next.push('Oficina');
        else if (r === 'Jefe de Taller') next.push('Técnico', 'Oficina');
        else next.push(r);
      }
      const roles = [...new Set(next)];
      if (JSON.stringify(roles) === JSON.stringify(current) && roles[0] === u.role) continue;
      await this.db.query('UPDATE users SET role = $2, roles_json = $3::jsonb, updated_at = NOW() WHERE id = $1', [u.id, roles[0], JSON.stringify(roles)]);
    }
  }

  constructor(private readonly db: DatabaseService) {}

  /** Para elegir usuario en la pantalla de entrar: solo nombre y usuario, nada más. */
  async listLoginOptions() {
    const res = await this.db.query<{ name: string; login_name: string }>(
      `SELECT name, login_name FROM users
       WHERE is_active = TRUE AND COALESCE(login_name, '') <> ''
         AND login_name <> $1
       ORDER BY name ASC`,
      // La cuenta interna que recibe las citas de Google no es una persona: no sale para entrar.
      [(process.env.GOOGLE_IMPORT_TECHNICIAN_LOGIN ?? 'tecnico').trim()],
    );
    return res.rows.map((u) => ({ name: u.name, login: u.login_name }));
  }

  async list(input: ListInput = {}) {
    const values: unknown[] = [];
    const where: string[] = [];

    if (!input.includeInactive) where.push('is_active = TRUE');
    if (input.role?.trim()) {
      const canonicalRole = this.normalizeRole(input.role.trim());
      if (canonicalRole) {
        values.push(canonicalRole);
        where.push(`(role = $${values.length} OR roles_json ? $${values.length})`);
      }
    }

    const sql = `
      SELECT id, name, role, roles_json, login_name, must_change_pin, phone, email, birth_date, extra, avatar_data_url, is_active, updated_at, created_at
      FROM users
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY name ASC
    `;
    const res = await this.db.query<UserRow>(sql, values);
    return res.rows.map((u) => this.toResponse(u));
  }

  async create(input: {
    name: string;
    role?: string;
    roles?: string[];
    login: string;
    pin: string;
    phone?: string;
    email?: string;
    birthDate?: string;
    extra?: string;
    avatarDataUrl?: string;
    isActive?: boolean;
  }) {
    const normalized = this.normalizePayload(input, true);
    const exists = await this.db.query<{ id: number }>(
      `SELECT id FROM users WHERE login_name = $1 LIMIT 1`,
      [normalized.login],
    );
    if (exists.rows[0]) throw new BadRequestException('El login ya existe');

    const created = await this.db.query<UserRow>(
      `INSERT INTO users (name, role, roles_json, login_name, pin, must_change_pin, phone, email, birth_date, extra, avatar_data_url, is_active, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, $5, TRUE, $6, $7, $8, $9, $10, $11, NOW())
       RETURNING id, name, role, roles_json, login_name, must_change_pin, phone, email, birth_date, extra, avatar_data_url, is_active, updated_at, created_at`,
      [
        normalized.name,
        normalized.role,
        JSON.stringify(normalized.roles),
        normalized.login,
        await hashPin(normalized.pin),
        normalized.phone,
        normalized.email,
        normalized.birthDate,
        normalized.extra,
        normalized.avatarDataUrl,
        normalized.isActive,
      ],
    );
    return this.toResponse(created.rows[0]);
  }

  async update(id: string, input: {
    name?: string;
    role?: string;
    roles?: string[];
    login?: string;
    pin?: string;
    phone?: string;
    email?: string;
    birthDate?: string;
    extra?: string;
    avatarDataUrl?: string;
    isActive?: boolean;
  }) {
    const numericId = this.parseId(id);
    const current = await this.db.query<UserRow>(
      `SELECT id, name, role, roles_json, login_name, must_change_pin, phone, email, birth_date, extra, avatar_data_url, is_active, updated_at, created_at
       FROM users WHERE id = $1`,
      [numericId],
    );
    const row = current.rows[0];
    if (!row) throw new NotFoundException('Usuario no encontrado');

    const normalized = this.normalizePayload(
      {
        name: input.name ?? row.name,
        role: input.role ?? row.role,
        roles: input.roles ?? this.parseRoles(row),
        login: input.login ?? row.login_name,
        pin: input.pin,
        phone: input.phone ?? row.phone ?? undefined,
        email: input.email ?? row.email ?? undefined,
        birthDate: input.birthDate ?? row.birth_date ?? undefined,
        extra: input.extra ?? row.extra ?? undefined,
        avatarDataUrl: input.avatarDataUrl ?? row.avatar_data_url ?? undefined,
        isActive: input.isActive ?? row.is_active,
      },
      true,
      false,
    );

    if (normalized.login !== row.login_name) {
      const exists = await this.db.query<{ id: number }>(
        `SELECT id FROM users WHERE login_name = $1 AND id <> $2 LIMIT 1`,
        [normalized.login, numericId],
      );
      if (exists.rows[0]) throw new BadRequestException('El login ya existe');
    }

    const updated = await this.db.query<UserRow>(
      `UPDATE users
       SET name = $2, role = $3, roles_json = $4::jsonb, login_name = $5,
           pin = COALESCE($6, pin), must_change_pin = ($6::text IS NOT NULL OR must_change_pin),
           phone = $7, email = $8,
           birth_date = $9, extra = $10, avatar_data_url = $11, is_active = $12, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, role, roles_json, login_name, must_change_pin, phone, email, birth_date, extra, avatar_data_url, is_active, updated_at, created_at`,
      [
        numericId,
        normalized.name,
        normalized.role,
        JSON.stringify(normalized.roles),
        normalized.login,
        // Un PIN puesto por administración es temporal: obliga a cambiarlo al entrar.
        normalized.pin ? await hashPin(normalized.pin) : null,
        normalized.phone,
        normalized.email,
        normalized.birthDate,
        normalized.extra,
        normalized.avatarDataUrl,
        normalized.isActive,
      ],
    );
    return this.toResponse(updated.rows[0]);
  }

  async deactivate(id: string) {
    const numericId = this.parseId(id);
    const res = await this.db.query<{ id: number }>(
      `UPDATE users SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id`,
      [numericId],
    );
    if (!res.rows[0]) throw new NotFoundException('Usuario no encontrado');
    return { deleted: true };
  }

  private normalizePayload(
    input: {
      name?: string;
      role?: string;
      roles?: string[];
      login?: string;
      pin?: string;
      phone?: string;
      email?: string;
      birthDate?: string;
      extra?: string;
      avatarDataUrl?: string;
      isActive?: boolean;
    },
    requireMandatory: boolean,
    requirePin = true,
  ) {
    const name = input.name?.trim() ?? '';
    const roles = this.normalizeRoles(input.roles, input.role);
    const role = roles[0] ?? '';
    const login = input.login?.trim().toLowerCase() ?? '';
    const pin = input.pin?.trim() ?? '';

    if (requireMandatory) {
      if (!name) throw new BadRequestException('name es obligatorio');
      if (!roles.length) throw new BadRequestException('roles es obligatorio');
      if (!login) throw new BadRequestException('login es obligatorio');
      if (!pin && requirePin) throw new BadRequestException('pin es obligatorio');
    }
    if (pin && !/^\d{4,8}$/.test(pin)) {
      throw new BadRequestException('El PIN debe tener entre 4 y 8 números');
    }

    return {
      name,
      role,
      roles,
      login,
      pin,
      phone: input.phone?.trim() || null,
      email: input.email?.trim() || null,
      birthDate: input.birthDate?.trim() || null,
      extra: input.extra?.trim() || null,
      avatarDataUrl: input.avatarDataUrl?.trim() || null,
      isActive: input.isActive ?? true,
    };
  }

  private normalizeRole(roleRaw: string): string {
    const raw = roleRaw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    if (raw === 'administracion' || raw === 'admin') return 'Administración';
    if (raw === 'oficina') return 'Oficina';
    if (raw === 'jefe de taller' || raw === 'jefe_taller') return 'Jefe de Taller';
    if (raw === 'tecnico') return 'Técnico';
    if (raw === 'inventario') return 'Inventario';
    if (raw === 'contabilidad') return 'Contabilidad';
    return '';
  }

  private normalizeRoles(rolesRaw?: string[], roleRaw?: string) {
    const collected = [
      ...(Array.isArray(rolesRaw) ? rolesRaw : []),
      ...(roleRaw ? [roleRaw] : []),
    ];
    const normalized = collected
      .map((value) => this.normalizeRole(value))
      .filter((value): value is string => Boolean(value));
    const unique = [...new Set(normalized)];
    return unique;
  }

  private parseId(value: string): number {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) throw new BadRequestException('id inválido');
    return n;
  }

  private toResponse(row: UserRow) {
    const roles = this.parseRoles(row);
    return {
      id: String(row.id),
      name: row.name,
      role: roles[0] ?? row.role,
      roles,
      login: row.login_name,
      mustChangePin: row.must_change_pin,
      phone: row.phone,
      email: row.email,
      birthDate: row.birth_date,
      extra: row.extra,
      avatarDataUrl: row.avatar_data_url,
      isActive: row.is_active,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private parseRoles(row: Pick<UserRow, 'role' | 'roles_json'>): string[] {
    const parsed = row.roles_json;
    if (Array.isArray(parsed)) {
      const roles = parsed
        .filter((item) => typeof item === 'string')
        .map((item) => this.normalizeRole(item))
        .filter((item): item is string => Boolean(item));
      if (roles.length) return [...new Set(roles)];
    }
    const legacy = this.normalizeRole(row.role);
    return legacy ? [legacy] : [];
  }
}
