import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ChatService, type ChatUser } from './chat.service';

function me(req: Request): ChatUser {
  const u = (
    req as Request & {
      user?: { sub?: string; name?: string; role?: string; roles?: string[] };
    }
  ).user;
  const id = Number(u?.sub ?? 0);
  if (!Number.isFinite(id) || id <= 0)
    throw new UnauthorizedException('Usuario no válido');
  const roles = [
    ...new Set([
      ...(Array.isArray(u?.roles) ? u.roles : []),
      ...(u?.role ? [u.role] : []),
    ]),
  ];
  return { id, name: u?.name ?? 'Alguien', roles };
}

@Controller('chat')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('resumen')
  summary(@Req() req: Request) {
    return this.chat.summary(me(req));
  }

  @Get('mensajes')
  messages(
    @Req() req: Request,
    @Query('canal') canal: string,
    @Query('desde') desde?: string,
  ) {
    const after = Number(desde);
    return this.chat.messages(
      me(req),
      String(canal ?? ''),
      Number.isFinite(after) && after > 0 ? after : undefined,
    );
  }

  @Post('mensajes')
  send(
    @Req() req: Request,
    @Body() body: { canal?: string; texto?: string; foto?: string | null },
  ) {
    return this.chat.send(me(req), {
      channel: body?.canal,
      body: body?.texto,
      photo: body?.foto ?? null,
    });
  }

  @Post('leido')
  read(@Req() req: Request, @Body() body: { canal?: string; hasta?: number }) {
    return this.chat.markRead(
      me(req),
      String(body?.canal ?? ''),
      Number(body?.hasta ?? 0),
    );
  }

  @Delete('mensajes/:id')
  remove(@Req() req: Request, @Param('id') id: string) {
    return this.chat.remove(me(req), id);
  }

  @Post('preferencias')
  prefs(@Req() req: Request, @Body() body: { avisarDeTodo?: boolean }) {
    return this.chat.setPrefs(me(req), !!body?.avisarDeTodo);
  }
}
