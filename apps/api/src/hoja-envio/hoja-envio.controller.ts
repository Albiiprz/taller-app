import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { HojaEnvioService, type Actor } from './hoja-envio.service';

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

@Controller('work-orders')
@UseGuards(JwtAuthGuard)
export class HojaEnvioController {
  constructor(private readonly svc: HojaEnvioService) {}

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
  envios(@Param('id') id: string, @Req() req: Request) {
    return this.svc.envios(id, actor(req));
  }

  @Post(':id/hoja/email')
  email(
    @Param('id') id: string,
    @Body() b: { email?: string },
    @Req() req: Request,
  ) {
    return this.svc.porCorreo(id, b ?? {}, actor(req));
  }

  @Post(':id/hoja/whatsapp')
  whatsapp(
    @Param('id') id: string,
    @Body() b: { movil?: string },
    @Req() req: Request,
  ) {
    return this.svc.porWhatsapp(id, b ?? {}, actor(req));
  }
}

/** Sin sesión: el cliente abre su hoja con el enlace que recibió. */
@Controller('hoja-publica')
export class HojaPublicaController {
  constructor(private readonly svc: HojaEnvioService) {}

  @Get(':token')
  async ver(@Param('token') token: string, @Res() res: Response) {
    const h = await this.svc.publico(token);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${h.filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(h.pdf);
  }
}
