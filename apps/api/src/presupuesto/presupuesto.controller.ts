import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PresupuestoService, type Actor } from './presupuesto.service';

function actor(req: Request): Actor {
  const user = (req as Request & { user?: { role?: string; roles?: string[]; name?: string } }).user;
  const roles = [...(Array.isArray(user?.roles) ? user.roles : []), ...(user?.role ? [user.role] : [])];
  return { roles: [...new Set(roles)], name: user?.name ?? null };
}

@Controller('work-orders')
@UseGuards(JwtAuthGuard)
export class PresupuestoController {
  constructor(private readonly svc: PresupuestoService) {}

  @Get(':id/hoja-presupuesto')
  ver(@Param('id') id: string, @Req() req: Request) {
    return this.svc.ver(id, actor(req));
  }

  @Post(':id/hoja-presupuesto')
  crear(@Param('id') id: string, @Req() req: Request) {
    return this.svc.crear(id, actor(req));
  }

  @Post(':id/hoja-presupuesto/decidir')
  decidir(
    @Param('id') id: string,
    @Body() b: { acepta?: boolean; via?: string; nombre?: string; motivo?: string; firma?: string; total?: number },
    @Req() req: Request,
  ) {
    return this.svc.decidir(id, b ?? {}, actor(req));
  }
}
