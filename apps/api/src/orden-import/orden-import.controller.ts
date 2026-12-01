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
import { OrdenImportService, type Actor } from './orden-import.service';
import type { OrdenImportada } from './parse-orden';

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
  return { roles: [...new Set(roles)], name: user?.name ?? null };
}

@Controller('work-orders')
@UseGuards(JwtAuthGuard)
export class OrdenImportController {
  constructor(private readonly svc: OrdenImportService) {}

  @Get(':id/orden-importada')
  documento(@Param('id') id: string) {
    return this.svc.documento(id);
  }

  @Get(':id/orden-importada/pdf')
  pdf(@Param('id') id: string) {
    return this.svc.pdfOriginal(id);
  }

  @Post(':id/orden-importada/leer')
  leer(
    @Param('id') id: string,
    @Body() body: { pdf?: string },
    @Req() req: Request,
  ) {
    return this.svc.leer(id, body?.pdf, actor(req));
  }

  @Post(':id/orden-importada/aplicar')
  aplicar(
    @Param('id') id: string,
    @Body() body: { datos?: OrdenImportada; pdf?: string },
    @Req() req: Request,
  ) {
    return this.svc.aplicar(id, body ?? {}, actor(req));
  }
}
