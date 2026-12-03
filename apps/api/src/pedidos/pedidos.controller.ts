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
  PedidosService,
  type Actor,
  type NuevoPedido,
} from './pedidos.service';

const actor = (req: Request): Actor => ({
  name: (req as Request & { user?: { name?: string } }).user?.name ?? null,
});

/** Pedidos: vales de crédito de la gasolinera. */
@Controller('pedidos')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'OFICINA', 'INVENTARIO')
export class PedidosController {
  constructor(private readonly svc: PedidosService) {}

  @Get()
  lista() {
    return this.svc.lista();
  }

  @Get('ayuda')
  ayuda() {
    return this.svc.ayuda();
  }

  @Get(':id')
  uno(@Param('id') id: string) {
    return this.svc.uno(id);
  }

  @Get(':id/foto')
  foto(@Param('id') id: string) {
    return this.svc.foto(id);
  }

  @Post('leer')
  leer(@Body() b: { foto?: string }) {
    return this.svc.leer(b?.foto);
  }

  @Post()
  guardar(@Body() b: NuevoPedido, @Req() req: Request) {
    return this.svc.guardar(b ?? {}, actor(req));
  }

  @Post(':id/anular')
  anular(@Param('id') id: string, @Req() req: Request) {
    return this.svc.anular(id, actor(req));
  }
}
