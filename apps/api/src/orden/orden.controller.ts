import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrdenService, type Actor } from './orden.service';

type Body = Record<string, any>;

function actor(req: Request): Actor {
  const user = (req as Request & { user?: { role?: string; roles?: string[]; name?: string } }).user;
  const roles = [...(Array.isArray(user?.roles) ? user.roles : []), ...(user?.role ? [user.role] : [])];
  return { roles: [...new Set(roles)], name: user?.name ?? null };
}

@Controller('work-orders')
@UseGuards(JwtAuthGuard)
export class OrdenController {
  constructor(private readonly orden: OrdenService) {}

  @Get('avisos/revision-tacografo')
  tachoReminders(@Query('dias') dias?: string) {
    const n = Number(dias);
    return this.orden.tachoReminders(Number.isInteger(n) && n > 0 && n <= 365 ? n : 31);
  }

  @Post('avisos/revision-tacografo/:vehicleId/hecho')
  tachoReminderDone(@Param('vehicleId') vehicleId: string, @Req() req: Request) {
    return this.orden.markTachoReminderDone(vehicleId, actor(req));
  }

  @Get('facturacion/pendientes')
  porFacturar(@Req() req: Request) {
    return this.orden.porFacturar(actor(req));
  }

  @Post(':id/facturado')
  marcarFacturado(@Param('id') id: string, @Req() req: Request) {
    return this.orden.marcarFacturado(id, actor(req));
  }

  @Get(':id/resumen')
  summary(@Param('id') id: string) {
    return this.orden.summary(id);
  }

  @Post(':id/empezar')
  empezar(@Param('id') id: string, @Req() req: Request) {
    return this.orden.empezar(id, actor(req));
  }

  @Post(':id/terminar')
  terminar(@Param('id') id: string, @Req() req: Request) {
    return this.orden.terminar(id, actor(req));
  }

  @Get(':id/fotos')
  listPhotos(@Param('id') id: string) {
    return this.orden.listPhotos(id);
  }

  @Post(':id/fotos')
  addPhoto(@Param('id') id: string, @Body() body: Body, @Req() req: Request) {
    return this.orden.addPhoto(id, body, actor(req));
  }

  @Delete(':id/fotos/:photoId')
  deletePhoto(@Param('id') id: string, @Param('photoId') photoId: string, @Req() req: Request) {
    return this.orden.deletePhoto(id, photoId, actor(req));
  }

  @Get(':id/presupuesto')
  getBudget(@Param('id') id: string) {
    return this.orden.getBudget(id);
  }

  @Patch(':id/presupuesto')
  saveLines(@Param('id') id: string, @Body() body: Body, @Req() req: Request) {
    return this.orden.saveLines(id, body, actor(req));
  }

  @Post(':id/trabajos-adicionales')
  addExtra(@Param('id') id: string, @Body() body: Body, @Req() req: Request) {
    return this.orden.addExtra(id, body, actor(req));
  }

  @Patch(':id/trabajos-adicionales/:extraId')
  decideExtra(@Param('id') id: string, @Param('extraId') extraId: string, @Body() body: Body, @Req() req: Request) {
    return this.orden.decideExtra(id, extraId, body, actor(req));
  }

  @Get(':id/firmas')
  listSignatures(@Param('id') id: string) {
    return this.orden.listSignatures(id);
  }

  @Post(':id/firmas')
  addSignature(@Param('id') id: string, @Body() body: Body, @Req() req: Request) {
    return this.orden.addSignature(id, body, actor(req));
  }
}
