import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';

const ALLOW_PIN_CHANGE_KEY = 'allowPinChangeToken';

/** Marca la única ruta que acepta el token temporal de "cambia tu PIN". */
export const AllowPinChange = () => SetMetadata(ALLOW_PIN_CHANGE_KEY, true);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{
        headers: Record<string, string | undefined>;
        user?: unknown;
      }>();
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Falta token Bearer');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) throw new UnauthorizedException('Token vacío');

    let payload: { pinChange?: boolean };
    try {
      payload = this.jwt.verify(token);
    } catch {
      throw new UnauthorizedException('Token inválido');
    }

    if (payload.pinChange) {
      const allowed = this.reflector.getAllAndOverride<boolean>(
        ALLOW_PIN_CHANGE_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (!allowed)
        throw new UnauthorizedException('Debes cambiar tu PIN antes de seguir');
    }

    req.user = payload;
    return true;
  }
}
