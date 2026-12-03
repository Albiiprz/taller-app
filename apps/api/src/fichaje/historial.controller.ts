import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { HistorialService } from './historial.service';

/** Historial de fichajes con su ubicación: solo Administración. */
@Controller('fichaje/historial')
@UseGuards(JwtAuthGuard, RolesGuard)
export class HistorialController {
  constructor(private readonly historial: HistorialService) {}

  /** ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD&persona=<id> (persona es opcional). */
  @Get()
  @Roles('ADMIN')
  async ver(@Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('persona') persona?: string) {
    return { statusCode: 200, data: await this.historial.historial({ desde, hasta, persona }), error: null };
  }
}
