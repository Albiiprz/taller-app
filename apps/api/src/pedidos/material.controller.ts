import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { MaterialService, type NuevoMaterial } from './material.service';

const usuario = (req: Request) =>
  (req as Request & { user?: { sub?: string; name?: string } }).user;
const actor = (req: Request) => ({ name: usuario(req)?.name ?? null });

/** Pedidos de material a proveedores. */
@Controller('pedidos-material')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OFICINA', 'INVENTARIO')
export class MaterialController {
  constructor(private readonly svc: MaterialService) {}

  @Get()
  lista() {
    return this.svc.lista();
  }

  @Get('mis-pendientes')
  misPendientes(@Req() req: Request) {
    return this.svc.misPendientes(Number(usuario(req)?.sub ?? 0));
  }

  /** Para elegir para quién es (los de Almacén no entran en Clientes). */
  @Get('clientes')
  clientes(@Query('q') q?: string) {
    return this.svc.buscarClientes(q ?? '');
  }

  @Get(':id')
  uno(@Param('id') id: string) {
    return this.svc.uno(id);
  }

  @Get(':id/foto/:n')
  foto(@Param('id') id: string, @Param('n') n: string) {
    return this.svc.foto(id, n);
  }

  @Post()
  guardar(@Body() b: NuevoMaterial, @Req() req: Request) {
    return this.svc.guardar(b ?? {}, actor(req));
  }

  @Post(':id/para')
  para(@Param('id') id: string, @Body() b: { para?: unknown }) {
    return this.svc.cambiarPara(id, b?.para);
  }

  @Post(':id/anular')
  anular(@Param('id') id: string, @Req() req: Request) {
    return this.svc.anular(id, actor(req));
  }

  @Post(':id/cerrar')
  cerrar(
    @Param('id') id: string,
    @Body() b: { cerrado?: boolean },
    @Req() req: Request,
  ) {
    return this.svc.cerrar(id, b?.cerrado !== false, actor(req));
  }
}
