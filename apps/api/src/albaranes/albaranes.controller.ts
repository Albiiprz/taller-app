import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import {
  AlbaranesService,
  type Actor,
  type NuevoAlbaran,
} from './albaranes.service';

function actor(req: Request): Actor {
  const u = (
    req as Request & {
      user?: { role?: string; roles?: string[]; name?: string };
    }
  ).user;
  return { role: u?.roles?.[0] ?? u?.role ?? null, name: u?.name ?? null };
}

/** Albaranes de recambios: de la foto al inventario. */
@Controller('albaranes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OFICINA', 'INVENTARIO')
export class AlbaranesController {
  constructor(private readonly svc: AlbaranesService) {}

  @Get()
  lista() {
    return this.svc.lista();
  }

  @Get('proveedores')
  proveedores() {
    return this.svc.proveedores();
  }

  @Get(':id')
  uno(@Param('id') id: string) {
    return this.svc.uno(id);
  }

  @Get(':id/foto/:n')
  foto(@Param('id') id: string, @Param('n') n: string) {
    return this.svc.foto(id, n);
  }

  /** Lee una foto y propone los datos (no guarda nada). */
  @Post('leer')
  leer(@Body() body: { foto?: string; pedidoId?: string }) {
    return this.svc.leer(body?.foto, body?.pedidoId);
  }

  /** ¿Puede estar ya guardado? Se comprueba mientras se rellena. */
  @Post('repetidos')
  repetidos(@Body() body: NuevoAlbaran) {
    return this.svc.avisos(body ?? {});
  }

  /** Qué pieza del inventario es cada línea, mientras se escribe. */
  @Post('casar')
  casar(@Body() body: NuevoAlbaran) {
    return this.svc.casar(body ?? {});
  }

  @Post()
  guardar(@Body() body: NuevoAlbaran, @Req() req: Request) {
    return this.svc.guardar(body ?? {}, actor(req));
  }

  @Post(':id/anular')
  anular(@Param('id') id: string, @Req() req: Request) {
    return this.svc.anular(id, actor(req));
  }
}
