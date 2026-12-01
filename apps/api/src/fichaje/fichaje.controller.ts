import { Body, Controller, Get, Param, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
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

  /** No puedo fichar (el móvil no da la ubicación): avisa a Administración. */
  @Post('yo/aviso')
  async avisar(@Req() req: { user?: { sub?: string } }) {
    return ok(await this.fichaje.avisarProblema(userIdOf(req)));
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

  /** Oficina anota un fichaje de otra persona: { tipo, fecha, hora, observaciones }. */
  @Post('equipo/:userId/fichaje')
  @Roles('ADMIN', 'OFICINA')
  async anadir(@Req() req: { user?: { sub?: string } }, @Param('userId') userId: string, @Body() body: { tipo?: string; fecha?: string; hora?: string; observaciones?: string }) {
    return ok(await this.fichaje.anadirFichaje(userIdOf(req), Number(userId), body ?? {}));
  }

  /** Quién está dentro ahora (oficina). */
  @Get('equipo')
  @Roles('ADMIN', 'OFICINA')
  async team() {
    return ok(await this.fichaje.team());
  }

  /** Mis horas de un mes (?mes=YYYY-MM): fichado frente a previsto, y mis correcciones. */
  @Get('yo/horas')
  async horas(@Req() req: { user?: { sub?: string } }, @Query('mes') mes?: string) {
    return ok(await this.fichaje.horas(userIdOf(req), mes));
  }

  /** Pedir una corrección de mis fichajes de un día: { fecha, cambios: [{ tipo, hora }], motivo }. */
  @Post('yo/correccion')
  async pedirCorreccion(@Req() req: { user?: { sub?: string } }, @Body() body: { fecha?: string; cambios?: Array<{ tipo?: string; hora?: string }>; motivo?: string }) {
    return ok(await this.fichaje.pedirCorreccion(userIdOf(req), body ?? {}));
  }

  /** Correcciones pendientes (o ?estado=todas) para oficina y Administración. */
  @Get('correcciones')
  @Roles('ADMIN', 'OFICINA')
  async correcciones(@Query('estado') estado?: string) {
    return ok(await this.fichaje.correcciones(estado));
  }

  /** Aprobar o rechazar: { decision: "aprobar" | "rechazar", comentario? }. */
  @Post('correcciones/:id')
  @Roles('ADMIN', 'OFICINA')
  async decidir(@Req() req: { user?: { sub?: string } }, @Param('id') id: string, @Body() body: { decision?: string; comentario?: string }) {
    return ok(await this.fichaje.decidirCorreccion(userIdOf(req), id, body ?? {}));
  }
}
