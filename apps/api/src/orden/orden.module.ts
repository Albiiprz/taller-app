import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrdenController } from './orden.controller';
import { OrdenService } from './orden.service';

@Module({
  imports: [AuthModule],
  controllers: [OrdenController],
  providers: [OrdenService],
})
export class OrdenModule {}
