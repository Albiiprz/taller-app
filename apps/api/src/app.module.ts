import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';
import { TechniciansModule } from './technicians/technicians.module';
import { AvailabilityModule } from './availability/availability.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { CalendarModule } from './calendar/calendar.module';
import { NotificationsModule } from './notifications/notifications.module';
import { UsersModule } from './users/users.module';
import { ScheduleRotationModule } from './schedule-rotation/schedule-rotation.module';
import { ClientsModule } from './clients/clients.module';
import { ExportModule } from './export/export.module';
import { OrdenModule } from './orden/orden.module';
import { DatosModule } from './datos/datos.module';
import { ChatModule } from './chat/chat.module';
import { OrdenImportModule } from './orden-import/orden-import.module';
import { HojaEnvioModule } from './hoja-envio/hoja-envio.module';
import { PedidosModule } from './pedidos/pedidos.module';
import { AlbaranesModule } from './albaranes/albaranes.module';
import { AvisosModule } from './avisos/avisos.module';
import { FichajeModule } from './fichaje/fichaje.module';

const featureModules =
  process.env.NODE_ENV === 'test'
    ? []
    : [
        DatabaseModule,
        AuthModule,
        WorkOrdersModule,
        TechniciansModule,
        AvailabilityModule,
        AppointmentsModule,
        CalendarModule,
        NotificationsModule,
        UsersModule,
        ScheduleRotationModule,
        ClientsModule,
        ExportModule,
        OrdenModule,
        DatosModule,
        ChatModule,
        OrdenImportModule,
        HojaEnvioModule,
        PedidosModule,
        AlbaranesModule,
        AvisosModule,
        FichajeModule,
      ];

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
    }),
    ...featureModules,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
