import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../database/database.service';
import { LoginLimiter } from './login-limiter';
import { hashPin, newPinProblem, verifyPin } from './pin';

type UserRow = {
  id: number;
  name: string;
  role: string;
  roles_json: unknown;
  login_name: string;
  pin: string | null;
  is_active: boolean;
  must_change_pin: boolean;
};

type JwtPayload = {
  sub: string;
  role: string;
  roles: string[];
  name: string;
  login: string;
  pinChange?: boolean;
};

const WRONG_CREDENTIALS = 'Usuario o PIN incorrecto';
// Hash de relleno para tardar lo mismo cuando el usuario no existe.
const DUMMY_HASH = hashPin('dummy-pin-no-usar');

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwt: JwtService,
    private readonly limiter: LoginLimiter,
  ) {}

  async login(login: string, pin: string, ip: string) {
    const normalized = login.trim();
    const pinValue = pin.trim();
    if (!normalized || !pinValue) {
      throw new UnauthorizedException(WRONG_CREDENTIALS);
    }
    this.limiter.assertAllowed(normalized, ip);

    const res = await this.db.query<UserRow>(
      `SELECT id, name, role, roles_json, login_name, pin, is_active, must_change_pin
       FROM users
       WHERE lower(login_name) = lower($1)
       ORDER BY id ASC
       LIMIT 1`,
      [normalized],
    );
    const user = res.rows[0];
    const pinOk = await verifyPin(pinValue, user?.pin ?? (await DUMMY_HASH));
    if (!user || !user.is_active || !user.pin || !pinOk) {
      this.limiter.recordFailure(normalized, ip);
      throw new UnauthorizedException(WRONG_CREDENTIALS);
    }
    this.limiter.recordSuccess(normalized);

    const payload = this.buildPayload(user);
    const publicUser = this.publicUser(payload);

    if (user.must_change_pin) {
      const pinChangeToken = await this.jwt.signAsync(
        { ...payload, pinChange: true },
        {
          secret: process.env.JWT_SECRET ?? 'dev_secret_change_me',
          expiresIn: '15m',
        },
      );
      return { mustChangePin: true, pinChangeToken, user: publicUser };
    }

    const { accessToken, refreshToken } = await this.signTokens(payload);
    return {
      mustChangePin: false,
      accessToken,
      refreshToken,
      user: publicUser,
    };
  }

  async changePin(
    userId: string,
    currentPin: string,
    newPin: string,
    ip: string,
  ) {
    const res = await this.db.query<UserRow>(
      `SELECT id, name, role, roles_json, login_name, pin, is_active, must_change_pin
       FROM users
       WHERE id = $1`,
      [Number(userId)],
    );
    const user = res.rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Usuario no válido');
    }

    this.limiter.assertAllowed(user.login_name, ip);
    if (!(await verifyPin(currentPin.trim(), user.pin))) {
      this.limiter.recordFailure(user.login_name, ip);
      // 400 y no 401: la sesión sigue siendo buena, solo falla el PIN actual.
      throw new BadRequestException('El PIN actual no es correcto');
    }
    this.limiter.recordSuccess(user.login_name);

    const next = newPin.trim();
    const problem = newPinProblem(next);
    if (problem) throw new BadRequestException(problem);
    if (next === currentPin.trim()) {
      throw new BadRequestException(
        'El PIN nuevo tiene que ser distinto del actual.',
      );
    }

    await this.db.query(
      `UPDATE users SET pin = $2, must_change_pin = FALSE, updated_at = NOW() WHERE id = $1`,
      [user.id, await hashPin(next)],
    );

    const payload = this.buildPayload(user);
    const { accessToken, refreshToken } = await this.signTokens(payload);
    return {
      mustChangePin: false,
      accessToken,
      refreshToken,
      user: this.publicUser(payload),
    };
  }

  async refresh(refreshToken: string) {
    if (!refreshToken?.trim()) {
      throw new UnauthorizedException('Refresh token requerido');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret:
          process.env.JWT_REFRESH_SECRET ?? 'dev_refresh_secret_change_me',
      });
    } catch {
      throw new UnauthorizedException('Refresh token inválido');
    }

    const res = await this.db.query<UserRow>(
      `SELECT id, name, role, roles_json, login_name, pin, is_active, must_change_pin
       FROM users
       WHERE id = $1`,
      [Number(payload.sub)],
    );

    const user = res.rows[0];
    // Si tiene que cambiar el PIN (p. ej. lo ha reseteado administración), que vuelva a entrar.
    if (!user || !user.is_active || user.must_change_pin) {
      throw new UnauthorizedException('Usuario no válido');
    }

    const tokens = await this.signTokens(this.buildPayload(user));
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  private buildPayload(user: UserRow): JwtPayload {
    const roles = this.parseRoles(user);
    return {
      sub: String(user.id),
      role: roles[0] ?? user.role,
      roles,
      name: user.name,
      login: user.login_name,
    };
  }

  private publicUser(payload: JwtPayload) {
    return {
      id: payload.sub,
      name: payload.name,
      role: payload.role,
      roles: payload.roles,
      login: payload.login,
    };
  }

  logout() {
    return { ok: true };
  }

  private async signTokens(payload: JwtPayload) {
    const accessToken = await this.jwt.signAsync(payload, {
      secret: process.env.JWT_SECRET ?? 'dev_secret_change_me',
      expiresIn: '8h',
    });
    const refreshToken = await this.jwt.signAsync(payload, {
      secret: process.env.JWT_REFRESH_SECRET ?? 'dev_refresh_secret_change_me',
      expiresIn: '30d',
    });

    return { accessToken, refreshToken };
  }

  private parseRoles(user: Pick<UserRow, 'role' | 'roles_json'>): string[] {
    if (Array.isArray(user.roles_json)) {
      const roles = user.roles_json
        .filter((item): item is string => typeof item === 'string')
        .map((item) => this.normalizeRole(item))
        .filter((item): item is string => Boolean(item));
      if (roles.length > 0) return roles;
    }
    const fallback = this.normalizeRole(user.role);
    return fallback ? [fallback] : [];
  }

  private normalizeRole(raw?: string): string | null {
    if (!raw) return null;
    const normalized = raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '_')
      .toUpperCase()
      .trim();
    if (normalized === 'ADMIN' || normalized === 'ADMINISTRACION')
      return 'Administración';
    if (normalized === 'OFICINA') return 'Oficina';
    if (normalized === 'JEFE_TALLER' || normalized === 'JEFE_DE_TALLER')
      return 'Jefe de Taller';
    if (normalized === 'TECNICO') return 'Técnico';
    if (normalized === 'INVENTARIO') return 'Inventario';
    if (normalized === 'CONTABILIDAD') return 'Contabilidad';
    return null;
  }
}
