import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AlbaranesController } from './albaranes.controller';
import { AlbaranesService } from './albaranes.service';

@Module({
  imports: [AuthModule],
  controllers: [AlbaranesController],
  providers: [AlbaranesService],
  exports: [AlbaranesService],
})
export class AlbaranesModule {}
