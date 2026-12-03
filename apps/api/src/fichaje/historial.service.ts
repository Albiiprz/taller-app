import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { FichajeService } from './fichaje.service';

/**
 * Historial de fichajes (auditoría, solo Administración): cada fichaje tal como está en
 * Tolday, con la hora, dónde se hizo y, si se corrigió, qué había antes y quién lo revisó.
 * Solo lee. La distancia se calcula con la zona de fichaje que está marcada ahora.
 */
type Tipo = 'entrada' | 'pausa' | 'vuelta' | 'salida' | 'peticion' | 'rechazo' | 'otro';
type Origen = 'app' | 'automatico' | 'correccion' | 'anotado' | 'tolday';

const TIPOS: Record<string, Tipo> = {
  clock_in: 'entrada',
  break_start: 'pausa',
  break_end: 'vuelta',
  clock_out: 'salida',
  correction_requested: 'peticion',
  correction_rejected: 'rechazo',
};

/** Tolday guarda «… (taller-malu)»: aquí no hace falta el nombre de la conexión. */
const limpio = (s: string | null | undefined) => (s ?? '').replace(/\s\([a-z0-9-]+\)/g, '').trim() || null;

function metros(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

@Injectable()
export class HistorialService {
  constructor(
    private readonly db: DatabaseService,
    private readonly fichaje: FichajeService,
  ) {}

  async historial(input: { desde?: string; hasta?: string; persona?: string }) {
    const desde = String(input.desde ?? '');
    const hasta = String(input.hasta ?? '');
    const dias = (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta) || !(dias >= 0))
      throw new BadRequestException('Elige un día de inicio y uno de fin.');
    if (dias > 93) throw new BadRequestException('Como mucho se pueden ver 3 meses de una vez.');
    if (!this.fichaje.configured) return { activo: false, personas: [], zona: null, recortado: false, fichajes: [] };

    // También quien ya no está activo: sus fichajes siguen siendo parte del registro.
    const users = await this.db.query<{ id: number; name: string; tolday_employee_id: string }>(
      `SELECT id, name, tolday_employee_id FROM users WHERE tolday_employee_id IS NOT NULL ORDER BY name`,
    );
    const porFicha = new Map<string, { name: string }>(users.rows.map((u) => [u.tolday_employee_id, u] as const));
    let employeeId: string | undefined;
    if (input.persona) {
      employeeId = users.rows.find((u) => String(u.id) === input.persona)?.tolday_employee_id;
      if (!employeeId) throw new BadRequestException('Esa persona no está enlazada con Tolday.');
    }
    const [{ events, truncated }, zona] = await Promise.all([
      this.fichaje.eventos(desde, hasta, employeeId),
      this.fichaje.zona(),
    ]);

    const fichajes = events.map((e) => {
      const tipoReal = e.type === 'admin_adjustment' ? (e.adjustedType ?? '') : e.type;
      const tipo: Tipo = TIPOS[tipoReal] ?? 'otro';
      const anotado = (e.correction?.reason ?? '').startsWith('Anotado por ');
      const origen: Origen = e.automatic
        ? 'automatico'
        : e.type === 'admin_adjustment'
          ? anotado
            ? 'anotado'
            : 'correccion'
          : tipo === 'rechazo'
            ? 'correccion'
            : e.source === 'kiosk'
              ? 'app'
              : 'tolday';
      const ubicado = typeof e.latitude === 'number' && typeof e.longitude === 'number';
      const distancia = ubicado && zona ? metros(zona, { lat: e.latitude!, lon: e.longitude! }) : null;
      // Mismo margen que al fichar: la precisión del GPS, como mucho 100 m.
      const margen = Math.min(Math.max(Number(e.accuracy) || 0, 0), 100);
      const cambio = e.type === 'admin_adjustment' ? e.correction?.changes.find((c) => c.eventType === e.adjustedType) : undefined;
      return {
        id: e.id,
        persona: porFicha.get(e.employeeId)?.name ?? e.employeeName,
        tipo,
        origen,
        hora: e.at,
        registrado: e.recordedAt,
        lat: ubicado ? e.latitude : null,
        lon: ubicado ? e.longitude : null,
        precision: ubicado && e.accuracy != null ? Math.round(e.accuracy) : null,
        distancia,
        enZona: distancia === null || !zona ? null : distancia - margen <= zona.radio,
        nota: e.correction ? null : limpio(e.notes),
        antes: cambio?.originalValue ?? null,
        motivo: e.correction?.reason ?? null,
        revision: e.type === 'admin_adjustment' || tipo === 'rechazo' ? limpio(e.correction?.reviewComment) : null,
        estado: tipo === 'peticion' ? (e.correction?.status ?? null) : null,
        pide:
          tipo === 'peticion' || tipo === 'rechazo'
            ? (e.correction?.changes ?? []).map((c) => ({ tipo: TIPOS[c.eventType] ?? 'otro', antes: c.originalValue, propuesta: c.proposedValue }))
            : [],
      };
    });
    return {
      activo: true,
      personas: users.rows.map((u) => ({ id: String(u.id), nombre: u.name })),
      zona: zona ? { radio: zona.radio } : null,
      recortado: truncated,
      fichajes,
    };
  }
}
