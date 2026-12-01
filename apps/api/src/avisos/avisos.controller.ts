import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AvisosService, OFICINA_AVISOS } from './avisos.service';

function me(req: Request) {
  const u = (
    req as Request & {
      user?: { sub?: string; role?: string; roles?: string[] };
    }
  ).user;
  const id = Number(u?.sub ?? 0);
  if (!Number.isFinite(id) || id <= 0)
    throw new UnauthorizedException('Usuario no válido');
  const roles = [
    ...new Set([
      ...(Array.isArray(u?.roles) ? u.roles : []),
      ...(u?.role ? [u.role] : []),
    ]),
  ];
  return { id, roles };
}

@Controller('avisos')
@UseGuards(JwtAuthGuard)
export class AvisosController {
  constructor(private readonly avisos: AvisosService) {}

  @Get()
  list(@Req() req: Request) {
    return this.avisos.list(me(req).id);
  }

  @Get('sin-leer')
  unread(@Req() req: Request) {
    return this.avisos.unread(me(req).id);
  }

  @Post('leidos')
  markAllRead(@Req() req: Request) {
    return this.avisos.markAllRead(me(req).id);
  }

  @Get('preferencias')
  prefs(@Req() req: Request) {
    const u = me(req);
    return this.avisos.prefs(u.id, u.roles);
  }

  @Put('preferencias')
  setPref(@Req() req: Request, @Body() body: { tipo?: string; on?: boolean }) {
    const u = me(req);
    return this.avisos.setPref(
      u.id,
      u.roles,
      String(body?.tipo ?? ''),
      body?.on !== false,
    );
  }

  @Get('citas-manana')
  citasManana(@Req() req: Request) {
    this.oficina(req);
    return this.avisos.citasProximoDia();
  }

  @Post('citas-manana/:id/enviado')
  enviado(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { enviado?: boolean },
  ) {
    this.oficina(req);
    return this.avisos.marcarRecordatorio(Number(id), body?.enviado !== false);
  }

  private oficina(req: Request) {
    if (!me(req).roles.some((r) => OFICINA_AVISOS.includes(r)))
      throw new ForbiddenException('Solo oficina');
  }
}
