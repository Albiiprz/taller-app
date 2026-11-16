import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ChangePinDto } from './dto/change-pin.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { AuthService } from './auth.service';
import { AllowPinChange, JwtAuthGuard } from './jwt-auth.guard';

/** IP del cliente: primera entrada de x-forwarded-for (la pone Caddy) o la del socket. */
function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
    ?.split(',')[0]
    ?.trim();
  return first || req.socket.remoteAddress || 'desconocida';
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(
      String(dto?.login ?? ''),
      String(dto?.pin ?? ''),
      clientIp(req),
    );
  }

  @Post('change-pin')
  @UseGuards(JwtAuthGuard)
  @AllowPinChange()
  changePin(
    @Body() dto: ChangePinDto,
    @Req() req: Request & { user?: { sub?: string } },
  ) {
    return this.auth.changePin(
      String(req.user?.sub ?? ''),
      String(dto?.currentPin ?? ''),
      String(dto?.newPin ?? ''),
      clientIp(req),
    );
  }

  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Post('logout')
  logout() {
    return this.auth.logout();
  }
}
