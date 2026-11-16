import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_LOGIN = 5;
const MAX_PER_IP = 20;

type Entry = { count: number; since: number };

/** Límite de intentos fallidos en memoria (se reinicia al reiniciar la API). */
@Injectable()
export class LoginLimiter {
  private readonly byLogin = new Map<string, Entry>();
  private readonly byIp = new Map<string, Entry>();

  assertAllowed(login: string, ip: string) {
    const now = Date.now();
    if (
      this.isBlocked(this.byLogin, this.loginKey(login), MAX_PER_LOGIN, now) ||
      this.isBlocked(this.byIp, ip, MAX_PER_IP, now)
    ) {
      throw new HttpException(
        'Demasiados intentos. Espera 15 minutos.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  recordFailure(login: string, ip: string) {
    const now = Date.now();
    this.bump(this.byLogin, this.loginKey(login), MAX_PER_LOGIN, now);
    this.bump(this.byIp, ip, MAX_PER_IP, now);
  }

  recordSuccess(login: string) {
    this.byLogin.delete(this.loginKey(login));
  }

  private loginKey(login: string) {
    return login.trim().toLowerCase();
  }

  private isBlocked(
    map: Map<string, Entry>,
    key: string,
    max: number,
    now: number,
  ) {
    const entry = map.get(key);
    if (!entry) return false;
    if (now - entry.since >= WINDOW_MS) {
      map.delete(key);
      return false;
    }
    return entry.count >= max;
  }

  private bump(map: Map<string, Entry>, key: string, max: number, now: number) {
    const entry = map.get(key);
    if (!entry || now - entry.since >= WINDOW_MS) {
      map.set(key, { count: 1, since: now });
    } else {
      entry.count += 1;
      // Al llegar al límite, el bloqueo dura 15 minutos desde ese fallo.
      if (entry.count >= max) entry.since = now;
    }
    if (map.size > 5000) {
      for (const [k, e] of map) if (now - e.since >= WINDOW_MS) map.delete(k);
    }
  }
}
