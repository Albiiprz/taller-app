import { getWeeklyReminderDone, markWeeklyReminderDoneApi } from "./ordersApi";

function toLocalYmd(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function plusDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isWeeklyReminderDay(date: Date): boolean {
  const day = date.getDay(); // 1 Monday, 5 Friday
  return day === 1 || day === 5;
}

export function getWeekMonday(date: Date): Date {
  const day = date.getDay();
  const offset = day === 0 ? -6 : 1 - day; // move to Monday
  return plusDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), offset);
}

export function getReminderTargetMonday(date: Date): string {
  const day = date.getDay();
  const monday = getWeekMonday(date);
  // Friday reminder is for next week planning.
  if (day === 5) return toLocalYmd(plusDays(monday, 7));
  return toLocalYmd(monday);
}

export async function isReminderDone(targetMondayYmd: string): Promise<boolean> {
  return getWeeklyReminderDone(targetMondayYmd);
}

export async function markReminderDone(targetMondayYmd: string): Promise<void> {
  try {
    await markWeeklyReminderDoneApi(targetMondayYmd);
  } catch {
    // Si falla, el recordatorio volverá a salir; no bloquea lo que se estaba guardando.
  }
}
