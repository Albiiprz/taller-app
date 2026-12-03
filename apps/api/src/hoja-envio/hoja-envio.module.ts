import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  HojaEnvioController,
  HojaPublicaController,
} from './hoja-envio.controller';
import { HojaEnvioService } from './hoja-envio.service';

@Module({
  imports: [AuthModule],
  controllers: [HojaEnvioController, HojaPublicaController],
  providers: [HojaEnvioService],
})
export class HojaEnvioModule {}
