import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import * as webpush from 'web-push';
import { DatabaseService } from '../database/database.service';

/**
 * Chat interno del taller: un canal común («taller») y mensajes privados entre dos personas.
 * Canal privado = "dm:<idMenor>-<idMayor>". Los mensajes no salen del servidor del taller.
 */
export type ChatUser = { id: number; name: string; roles: string[] };

type MessageRow = {
  id: string;
  channel: string;
  sender_id: number;
  sender_name: string;
  body: string;
  photo_data_url: string | null;
  created_at: string;
  deleted_at: string | null;
};

// Postgres devuelve las fechas como Date: se pasan a texto para poder ordenarlas y enviarlas.
const iso = (v: unknown): string | null =>
  v ? new Date(v as string).toISOString() : null;

const MAX_BODY = 2000;
const MAX_PHOTO = 1_500_000; // ~1,1 MB en base64 (las fotos se comprimen en el móvil)

@Injectable()
export class ChatService implements OnModuleInit {
  constructor(private readonly db: DatabaseService) {
    const pub = process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? '';
    const priv = process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? '';
    if (pub && priv) {
      webpush.setVapidDetails(
        process.env.WEB_PUSH_VAPID_SUBJECT ?? 'mailto:admin@taller-app.local',
        pub,
        priv,
      );
    }
  }

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id BIGSERIAL PRIMARY KEY,
        channel TEXT NOT NULL,
        sender_id BIGINT NOT NULL REFERENCES users(id),
        body TEXT NOT NULL DEFAULT '',
        photo_data_url TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        deleted_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_channel ON chat_messages(channel, id);
      CREATE TABLE IF NOT EXISTS chat_reads (
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel TEXT NOT NULL,
        last_read_id BIGINT NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, channel)
      );
      CREATE TABLE IF NOT EXISTS chat_prefs (
        user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        notify_all_taller BOOLEAN NOT NULL DEFAULT FALSE
      );
    `);
  }

  private dmChannel(a: number, b: number) {
    return `dm:${Math.min(a, b)}-${Math.max(a, b)}`;
  }

  /** Comprueba que el canal existe y que la persona puede verlo. */
  private resolveChannel(
    me: ChatUser,
    channel: string,
  ): { channel: string; otherId: number | null } {
    if (channel === 'taller') return { channel, otherId: null };
    const m = /^dm:(\d+)$/.exec(channel);
    if (m) {
      const other = Number(m[1]);
      if (other === me.id)
        throw new BadRequestException('No puedes escribirte a ti mismo');
      return { channel: this.dmChannel(me.id, other), otherId: other };
    }
    throw new BadRequestException('Conversación no válida');
  }

  private async people(meId: number) {
    const res = await this.db.query<{ id: number; name: string }>(
      `SELECT id, name FROM users WHERE is_active = TRUE AND id <> $1 AND COALESCE(login_name, '') <> $2 ORDER BY name ASC`,
      // La cuenta interna de las citas de Google no es una persona.
      [meId, (process.env.GOOGLE_IMPORT_TECHNICIAN_LOGIN ?? 'tecnico').trim()],
    );
    return res.rows.map((r) => ({ id: Number(r.id), name: r.name }));
  }

  /** Lista para el botón: no leídos del chat del taller y de cada privado. */
  async summary(me: ChatUser) {
    const people = await this.people(me.id);
    const unread = await this.db.query<{
      channel: string;
      unread: string;
      last_id: string | null;
      last_body: string | null;
      last_at: string | null;
      last_sender: string | null;
    }>(
      `WITH mine AS (
         SELECT 'taller' AS channel
         UNION SELECT DISTINCT channel FROM chat_messages
          WHERE channel LIKE 'dm:%' AND (channel LIKE $2 OR channel LIKE $3)
       )
       SELECT c.channel,
              (SELECT COUNT(*) FROM chat_messages m
                 WHERE m.channel = c.channel AND m.deleted_at IS NULL AND m.sender_id <> $1
                   AND m.id > COALESCE((SELECT last_read_id FROM chat_reads r WHERE r.user_id = $1 AND r.channel = c.channel), 0)) AS unread,
              l.id AS last_id, l.body AS last_body, l.created_at AS last_at, l.sender AS last_sender
         FROM mine c
         LEFT JOIN LATERAL (SELECT m.id, m.body, m.created_at, u.name AS sender FROM chat_messages m JOIN users u ON u.id = m.sender_id WHERE m.channel = c.channel AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1) l ON TRUE`,
      [me.id, `dm:${me.id}-%`, `dm:%-${me.id}`],
    );
    const byChannel = new Map<string, (typeof unread.rows)[number]>(
      unread.rows.map((r) => [r.channel, r] as const),
    );
    const taller = byChannel.get('taller');
    // Hasta dónde ha leído la otra persona en cada privado (para el ✓✓).
    const otherReads = await this.db.query<{
      channel: string;
      last_read_id: string;
    }>(
      `SELECT channel, last_read_id FROM chat_reads
        WHERE user_id <> $1 AND (channel LIKE $2 OR channel LIKE $3)`,
      [me.id, `dm:${me.id}-%`, `dm:%-${me.id}`],
    );
    const readBy = new Map<string, string>(
      otherReads.rows.map((r) => [r.channel, String(r.last_read_id)] as const),
    );
    const prefs = await this.db.query<{ notify_all_taller: boolean }>(
      `SELECT notify_all_taller FROM chat_prefs WHERE user_id = $1`,
      [me.id],
    );
    return {
      me: { id: me.id, name: me.name },
      notifyAllTaller: prefs.rows[0]?.notify_all_taller ?? false,
      taller: {
        unread: Number(taller?.unread ?? 0),
        lastBody: taller?.last_body ?? null,
        lastAt: iso(taller?.last_at),
        lastSender: taller?.last_sender ?? null,
      },
      people: people
        .map((p) => {
          const r = byChannel.get(this.dmChannel(me.id, p.id));
          return {
            id: p.id,
            name: p.name,
            unread: Number(r?.unread ?? 0),
            lastBody: r?.last_body ?? null,
            lastAt: iso(r?.last_at),
            otherReadUpTo: readBy.get(this.dmChannel(me.id, p.id)) ?? '0',
          };
        })
        .sort(
          (a, b) =>
            Number(b.unread > 0) - Number(a.unread > 0) ||
            (b.lastAt ?? '').localeCompare(a.lastAt ?? '') ||
            a.name.localeCompare(b.name),
        ),
    };
  }

  async messages(me: ChatUser, channelIn: string, afterId?: number) {
    const { channel } = this.resolveChannel(me, channelIn);
    const res = afterId
      ? await this.db.query<MessageRow>(
          `SELECT m.*, u.name AS sender_name FROM chat_messages m JOIN users u ON u.id = m.sender_id
            WHERE m.channel = $1 AND m.id > $2 ORDER BY m.id ASC LIMIT 200`,
          [channel, afterId],
        )
      : await this.db.query<MessageRow>(
          `SELECT * FROM (SELECT m.*, u.name AS sender_name FROM chat_messages m JOIN users u ON u.id = m.sender_id
             WHERE m.channel = $1 ORDER BY m.id DESC LIMIT 150) t ORDER BY id ASC`,
          [channel],
        );
    return res.rows.map((r) => ({
      id: String(r.id),
      senderId: Number(r.sender_id),
      senderName: r.sender_name,
      body: r.deleted_at ? '' : r.body,
      photo: r.deleted_at ? null : r.photo_data_url,
      deleted: !!r.deleted_at,
      createdAt: r.created_at,
    }));
  }

  async send(
    me: ChatUser,
    input: { channel?: string; body?: string; photo?: string | null },
  ) {
    const { channel, otherId } = this.resolveChannel(
      me,
      String(input.channel ?? ''),
    );
    const body = String(input.body ?? '')
      .trim()
      .slice(0, MAX_BODY);
    const photo = input.photo ? String(input.photo) : null;
    if (!body && !photo)
      throw new BadRequestException('Escribe algo o añade una foto');
    if (photo && (!photo.startsWith('data:image/') || photo.length > MAX_PHOTO))
      throw new BadRequestException('Foto no válida o demasiado grande');
    if (otherId) {
      const ok = await this.db.query(
        `SELECT 1 FROM users WHERE id = $1 AND is_active = TRUE`,
        [otherId],
      );
      if (!ok.rowCount)
        throw new NotFoundException('Esa persona no existe o está desactivada');
    }
    const res = await this.db.query<{ id: string }>(
      `INSERT INTO chat_messages (channel, sender_id, body, photo_data_url) VALUES ($1, $2, $3, $4) RETURNING id`,
      [channel, me.id, body, photo],
    );
    const id = Number(res.rows[0].id);
    await this.markRead(me, input.channel ?? channel, id);
    void this.notify(me, channel, otherId, body || '📷 Foto').catch(
      () => undefined,
    );
    return { id: String(id) };
  }

  async markRead(me: ChatUser, channelIn: string, lastId: number) {
    const { channel } = this.resolveChannel(me, channelIn);
    await this.db.query(
      `INSERT INTO chat_reads (user_id, channel, last_read_id) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, channel) DO UPDATE SET last_read_id = GREATEST(chat_reads.last_read_id, EXCLUDED.last_read_id)`,
      [me.id, channel, Math.max(0, Math.floor(lastId) || 0)],
    );
    return { ok: true };
  }

  async setPrefs(me: ChatUser, notifyAllTaller: boolean) {
    await this.db.query(
      `INSERT INTO chat_prefs (user_id, notify_all_taller) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET notify_all_taller = EXCLUDED.notify_all_taller`,
      [me.id, !!notifyAllTaller],
    );
    return { ok: true };
  }

  /**
   * Avisos: privado → siempre. «Taller» → en el móvil, a quien nombren con @ o a quien lo pida todo;
   * en el ordenador, a todos (allí tienen que verse siempre).
   */
  private async notify(
    me: ChatUser,
    channel: string,
    otherId: number | null,
    text: string,
  ) {
    if (
      !process.env.WEB_PUSH_VAPID_PUBLIC_KEY ||
      !process.env.WEB_PUSH_VAPID_PRIVATE_KEY
    )
      return;
    let targets: number[] = [];
    let desktopTargets: number[] = [];
    if (otherId) {
      targets = [otherId];
    } else {
      const users = await this.db.query<{
        id: number;
        name: string;
        notify_all_taller: boolean | null;
      }>(
        `SELECT u.id, u.name, p.notify_all_taller FROM users u LEFT JOIN chat_prefs p ON p.user_id = u.id WHERE u.is_active = TRUE AND u.id <> $1`,
        [me.id],
      );
      const lower = text.toLowerCase();
      targets = users.rows
        .filter(
          (u) =>
            u.notify_all_taller ||
            lower.includes(`@${String(u.name).toLowerCase().split(' ')[0]}`) ||
            lower.includes('@todos'),
        )
        .map((u) => Number(u.id));
      desktopTargets = users.rows.map((u) => Number(u.id));
    }
    if (!targets.length && !desktopTargets.length) return;
    const subs = await this.db.query<{
      id: number;
      user_id: number;
      endpoint: string;
      p256dh: string;
      auth: string;
      user_agent: string | null;
    }>(
      `SELECT id, user_id, endpoint, p256dh, auth, user_agent FROM push_subscriptions WHERE user_id = ANY($1::bigint[])`,
      [[...new Set([...targets, ...desktopTargets])]],
    );
    const chat = otherId ? `dm:${me.id}` : 'taller';
    const payload = JSON.stringify({
      title: otherId ? `${me.name} (Privado)` : `Taller · ${me.name}`,
      body: text.slice(0, 140),
      url: `/inicio?chat=${chat}`,
      tag: `chat-${chat}`,
      chat,
      // En el ordenador el aviso se queda en pantalla hasta que lo cierren.
      requireInteraction: true,
    });
    const isDesktop = (ua: string | null) =>
      !!ua && !/android|iphone|ipad|ipod|mobile/i.test(ua);
    for (const sub of subs.rows) {
      if (
        !targets.includes(Number(sub.user_id)) &&
        !isDesktop(sub.user_agent)
      )
        continue;
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
        );
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410)
          await this.db.query(`DELETE FROM push_subscriptions WHERE id = $1`, [
            sub.id,
          ]);
      }
    }
  }
}
