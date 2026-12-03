import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AvisosModule } from '../avisos/avisos.module';
import { DatabaseModule } from '../database/database.module';
import { FichajeController } from './fichaje.controller';
import { FichajeService } from './fichaje.service';
import { FirmasController } from './firmas.controller';
import { FirmasService } from './firmas.service';
import { HistorialController } from './historial.controller';
import { HistorialService } from './historial.service';

@Module({
  imports: [DatabaseModule, AuthModule, AvisosModule],
  controllers: [FichajeController, FirmasController, HistorialController],
  providers: [FichajeService, FirmasService, HistorialService],
})
export class FichajeModule {}
