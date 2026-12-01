import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrdenImportController } from './orden-import.controller';
import { OrdenImportService } from './orden-import.service';

@Module({
  imports: [AuthModule],
  controllers: [OrdenImportController],
  providers: [OrdenImportService],
})
export class OrdenImportModule {}
