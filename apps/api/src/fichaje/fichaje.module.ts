import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AvisosModule } from '../avisos/avisos.module';
import { DatabaseModule } from '../database/database.module';
import { FichajeController } from './fichaje.controller';
import { FichajeService } from './fichaje.service';
import { FirmasController } from './firmas.controller';
import { FirmasService } from './firmas.service';

@Module({
  imports: [DatabaseModule, AuthModule, AvisosModule],
  controllers: [FichajeController, FirmasController],
  providers: [FichajeService, FirmasService],
})
export class FichajeModule {}
