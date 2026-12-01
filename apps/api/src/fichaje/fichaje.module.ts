import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { FichajeController } from './fichaje.controller';
import { FichajeService } from './fichaje.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [FichajeController],
  providers: [FichajeService],
})
export class FichajeModule {}
