import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { HojaEnvioService, type Actor, type Tipo } from './hoja-envio.service';

function actor(req: Request): Actor {
  const user = (
    req as Request & {
      user?: { role?: string; roles?: string[]; name?: string };
    }
  ).user;
  const roles = [
    ...(Array.isArray(user?.roles) ? user.roles : []),
    ...(user?.role ? [user.role] : []),
  ];
  return {
    roles: [...new Set(roles)],
    name: user?.name ?? null,
    token: (req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''),
  };
}

const tipoDe = (t: string | undefined): Tipo =>
  t === 'PRESUPUESTO' ? 'PRESUPUESTO' : 'ORDEN';

@Controller('work-orders')
@UseGuards(JwtAuthGuard)
export class HojaEnvioController {
  constructor(private readonly svc: HojaEnvioService) {}

  @Get('hoja/sin-abrir')
  sinAbrir(@Req() req: Request) {
    return this.svc.sinAbrir(actor(req));
  }

  @Post('hoja/sin-abrir/:envio')
  quitarSinAbrir(@Param('envio') envio: string, @Req() req: Request) {
    return this.svc.quitarSinAbrir(envio, actor(req));
  }

  @Get(':id/contacto')
  contacto(@Param('id') id: string, @Req() req: Request) {
    return this.svc.contacto(id, actor(req));
  }

  @Post(':id/contacto')
  guardar(
    @Param('id') id: string,
    @Body() b: { movil?: string; email?: string },
    @Req() req: Request,
  ) {
    return this.svc.guardarContacto(id, b ?? {}, actor(req));
  }

  @Get(':id/hoja/envios')
  envios(
    @Param('id') id: string,
    @Query('tipo') tipo: string | undefined,
    @Req() req: Request,
  ) {
    return this.svc.envios(id, actor(req), tipoDe(tipo));
  }

  @Post(':id/hoja/email')
  email(
    @Param('id') id: string,
    @Body() b: { email?: string; tipo?: string },
    @Req() req: Request,
  ) {
    return this.svc.porCorreo(id, b ?? {}, actor(req), tipoDe(b?.tipo));
  }

  @Post(':id/hoja/whatsapp')
  whatsapp(
    @Param('id') id: string,
    @Body() b: { movil?: string; tipo?: string },
    @Req() req: Request,
  ) {
    return this.svc.porWhatsapp(id, b ?? {}, actor(req), tipoDe(b?.tipo));
  }
}

const PRIVADO = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

/** Sin sesión: el cliente abre su hoja con el enlace que recibió. */
@Controller('hoja-publica')
export class HojaPublicaController {
  constructor(private readonly svc: HojaEnvioService) {}

  @Get(':token/datos')
  async datos(@Param('token') token: string, @Res() res: Response) {
    const h = await this.svc.publico(token);
    res
      .set(PRIVADO)
      .json({ caduca: h.expires_at, imagen: !!h.image, tipo: h.kind });
  }

  @Post(':token/visto')
  @HttpCode(204)
  async visto(@Param('token') token: string, @Query('que') que?: string) {
    await this.svc.visto(token, que);
  }

  @Get(':token/imagen')
  async imagen(@Param('token') token: string, @Res() res: Response) {
    const h = await this.svc.publico(token);
    if (!h.image) throw new NotFoundException();
    res.set({ ...PRIVADO, 'Content-Type': 'image/jpeg' }).send(h.image);
  }

  @Get(':token/pdf')
  async pdf(
    @Param('token') token: string,
    @Query('ver') ver: string | undefined,
    @Res() res: Response,
  ) {
    const h = await this.svc.publico(token);
    res
      .set({
        ...PRIVADO,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${ver ? 'inline' : 'attachment'}; filename="${h.filename}"`,
      })
      .send(h.pdf);
  }
}
