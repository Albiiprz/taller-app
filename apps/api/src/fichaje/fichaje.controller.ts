import { Body, Controller, Get, Post, Put, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { FichajeService, type Accion } from './fichaje.service';

const ok = (data: unknown) => ({ statusCode: 200, data, error: null });
const userIdOf = (req: { user?: { sub?: string } }) => {
  const id = Number(req.user?.sub ?? 0);
  if (!Number.isFinite(id) || id <= 0) throw new UnauthorizedException('Usuario no válido');
  return id;
};

@Controller('fichaje')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FichajeController {
  constructor(private readonly fichaje: FichajeService) {}

  /** Mi estado de fichaje (dentro / en pausa / fuera). */
  @Get('yo')
  async mine(@Req() req: { user?: { sub?: string } }) {
    return ok(await this.fichaje.mine(userIdOf(req)));
  }

  /** Fichar: { accion: "entrada" | "pausa" | "vuelta" | "salida" }. Siempre por uno mismo. */
  @Post('yo')
  async clock(@Req() req: { user?: { sub?: string } }, @Body() body: { accion?: Accion; lat?: number; lon?: number; precision?: number }) {
    return ok(await this.fichaje.clock(userIdOf(req), body?.accion as Accion, { lat: body?.lat, lon: body?.lon, precision: body?.precision }));
  }

  /** Zona donde se puede fichar (Administración). */
  @Get('zona')
  @Roles('ADMIN')
  async zona() {
    return ok({ zona: await this.fichaje.zona() });
  }

  /** Marcar o quitar la zona: { lat, lon, radio } o { quitar: true }. */
  @Put('zona')
  @Roles('ADMIN')
  async guardarZona(@Body() body: { lat?: number; lon?: number; radio?: number; quitar?: boolean }) {
    return ok(await this.fichaje.guardarZona(body?.quitar ? null : body));
  }

  /** Quién está dentro ahora (oficina). */
  @Get('equipo')
  @Roles('ADMIN', 'OFICINA')
  async team() {
    return ok(await this.fichaje.team());
  }
}
