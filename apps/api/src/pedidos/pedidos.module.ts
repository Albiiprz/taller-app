import { Module } from '@nestjs/common';
import { AlbaranesModule } from '../albaranes/albaranes.module';
import { AuthModule } from '../auth/auth.module';
import { AvisosModule } from '../avisos/avisos.module';
import { ClientsModule } from '../clients/clients.module';
import { MaterialController } from './material.controller';
import { MaterialService } from './material.service';
import { PedidosController } from './pedidos.controller';
import { PedidosService } from './pedidos.service';

@Module({
  imports: [AuthModule, AlbaranesModule, AvisosModule, ClientsModule],
  controllers: [PedidosController, MaterialController],
  providers: [PedidosService, MaterialService],
})
export class PedidosModule {}
