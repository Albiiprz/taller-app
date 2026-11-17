import { Module } from '@nestjs/common';
import { DatosService } from './datos.service';

@Module({
  providers: [DatosService],
})
export class DatosModule {}
