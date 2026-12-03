import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  HojaEnvioController,
  HojaPublicaController,
} from './hoja-envio.controller';
import { HojaEnvioService } from './hoja-envio.service';
import { PresupuestoModule } from '../presupuesto/presupuesto.module';

@Module({
  imports: [AuthModule, PresupuestoModule],
  controllers: [HojaEnvioController, HojaPublicaController],
  providers: [HojaEnvioService],
})
export class HojaEnvioModule {}
