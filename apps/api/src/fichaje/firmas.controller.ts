import { Body, Controller, Get, Headers, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { FirmasService } from './firmas.service';

const ok = (data: unknown) => ({ statusCode: 200, data, error: null });
const userIdOf = (req: { user?: { sub?: string } }) => {
  const id = Number(req.user?.sub ?? 0);
  if (!Number.isFinite(id) || id <= 0) throw new UnauthorizedException('Usuario no válido');
  return id;
};

/** Firma mensual de los fichajes: cada persona el suyo; Administración ve todos. */
@Controller('fichaje/firmas')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FirmasController {
  constructor(private readonly firmas: FirmasService) {}

  /** Mis documentos (meses y si están firmados). */
  @Get('mias')
  async mias(@Req() req: { user?: { sub?: string } }) {
    return ok(await this.firmas.mias(userIdOf(req)));
  }

  /** Administración: quién ha firmado un mes (?mes=YYYY-MM). */
  @Get('estado')
  @Roles('ADMIN')
  async estado(@Query('mes') mes: string) {
    return ok(await this.firmas.estadoMes(mes));
  }

  /** Administración: preparar (o rehacer los no firmados) de un mes ya terminado y avisar. */
  @Post('generar')
  @Roles('ADMIN')
  async generar(@Body() body: { mes?: string }) {
    return ok(await this.firmas.generar(String(body?.mes ?? '')));
  }

  /** Administración: el documento de una persona. */
  @Get(':mes/persona/:userId')
  @Roles('ADMIN')
  async dePersona(@Param('mes') mes: string, @Param('userId') userId: string) {
    return ok(await this.firmas.documento(Number(userId), mes));
  }

  /** Mi documento de un mes. */
  @Get(':mes')
  async mio(@Req() req: { user?: { sub?: string } }, @Param('mes') mes: string) {
    return ok(await this.firmas.documento(userIdOf(req), mes));
  }

  /** Firmar mi documento: { huella, firmante, firma (PNG en data URL) }. */
  @Post(':mes/firmar')
  async firmar(
    @Req() req: { user?: { sub?: string }; ip?: string },
    @Param('mes') mes: string,
    @Body() body: { huella?: string; firmante?: string; firma?: string },
    @Headers('user-agent') ua?: string,
  ) {
    return ok(await this.firmas.firmar(userIdOf(req), mes, body ?? {}, `${ua ?? ''} · ${req.ip ?? ''}`));
  }
}
