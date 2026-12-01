import { Module } from '@nestjs/common';
import { AvisosModule } from '../avisos/avisos.module';
import { AuthModule } from '../auth/auth.module';
import { OrdenController } from './orden.controller';
import { OrdenService } from './orden.service';

@Module({
  imports: [AuthModule, AvisosModule],
  controllers: [OrdenController],
  providers: [OrdenService],
})
export class OrdenModule {}
