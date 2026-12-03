import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PresupuestoController } from './presupuesto.controller';
import { PresupuestoService } from './presupuesto.service';

@Module({
  imports: [AuthModule],
  controllers: [PresupuestoController],
  providers: [PresupuestoService],
  exports: [PresupuestoService],
})
export class PresupuestoModule {}
