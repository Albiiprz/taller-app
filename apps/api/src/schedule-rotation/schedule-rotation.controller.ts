import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SchedulingService } from '../scheduling/scheduling.service';

function ok(data: unknown) {
  return { statusCode: 200, data, error: null };
}

@Controller('schedule-rotation')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ScheduleRotationController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get('current-week')
  async currentWeek() {
    const data = await this.scheduling.getCurrentWeekPattern();
    return ok(data);
  }

  @Get('weekly-reminder')
  @Roles('ADMIN')
  async weeklyReminder(@Query('week') week: string) {
    const data = await this.scheduling.isWeeklyReminderDone(week);
    return ok(data);
  }

  @Post('weekly-reminder')
  @Roles('ADMIN')
  async markWeeklyReminder(@Body() body: { week?: string }) {
    const data = await this.scheduling.markWeeklyReminderDone(String(body?.week ?? ''));
    return ok(data);
  }

  @Post('flip-week')
  @Roles('ADMIN')
  async flipWeek() {
    const data = await this.scheduling.flipWeekPattern();
    return ok(data);
  }

  // Hardcoded "taller" template (Semana A/B) as requested.
  @Post('malu/apply')
  @Roles('ADMIN')
  async applyMalu() {
    const data = await this.scheduling.applyMaluWeekRotation();
    return ok(data);
  }
}

