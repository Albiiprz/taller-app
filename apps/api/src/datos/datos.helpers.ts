import { DatabaseService } from '../database/database.service';

// Matrícula real (1234ABC, TO1234A, M1234AB…) una vez quitados espacios, guiones y puntos.
const REAL_PLATE = /^(\d{4}[A-Z]{3}|[A-Z]{1,2}\d{4}[A-Z]{0,3})$/;
const REAL_PLATE_SQL = '^([0-9]{4}[A-Z]{3}|[A-Z]{1,2}[0-9]{4}[A-Z]{0,3})$';

// Matrícula siempre igual: «5555-dsn» → «5555DSN». Lo que no es una matrícula («MAQUINA RETRO») se deja como está.
export function normalizePlate(plate: string | null | undefined): string {
  const text = (plate ?? '').trim().toUpperCase();
  const compact = text.replace(/[\s.-]+/g, '');
  return REAL_PLATE.test(compact) ? compact : text;
}

// La misma regla en SQL, para comparar con lo que ya hay guardado.
export const plateSql = (col: string) => {
  const compact = `upper(regexp_replace(${col}, '[[:space:].-]', '', 'g'))`;
  return `(CASE WHEN ${compact} ~ '${REAL_PLATE_SQL}' THEN ${compact} ELSE upper(btrim(${col})) END)`;
};

// Citas sin matrícula: Google les pone un código interno («GCAL-1A2B3C4D») o «SIN-MATRICULA».
export const PLACEHOLDER_PLATE_SQL = '^(GCAL-|SIN[ -]*MATR)';
export function isPlaceholderPlate(plate: string | null | undefined): boolean {
  return /^(GCAL-|SIN[ -]*MATR)/i.test((plate ?? '').trim());
}

// Cliente de relleno que comparten todas las citas de Google sin datos: nunca se renombra ni se edita.
export const PLACEHOLDER_CLIENT = 'Cliente Google';
export function isPlaceholderClient(name: string | null | undefined): boolean {
  return (name ?? '').trim().toLowerCase() === PLACEHOLDER_CLIENT.toLowerCase();
}

// Nombre sin mayúsculas ni tildes, para buscar clientes («Autasa» = «AUTASA», «Gómez» = «GOMEZ»).
export const foldSql = (expr: string) =>
  `translate(lower(btrim(${expr})), 'áàäâãéèëêíìïîóòöôõúùüûç', 'aaaaaeeeeiiiiooooouuuuc')`;

const NOT_A_CLIENT = /\b(revision|revisar|dtco|tacografo|digital|analogico|actualizacion|descarga|limitador|frio|atp|cambio|cambiar|rueda|averia|calibr\w*|sensor|urgente|pendiente|llamar|confirmar|hora|manana|tarde|cita)\b/;
const PLATE_ONLY = /^(\d{4}[A-Z]{3}|[A-Z]{1,2}\d{4}[A-Z]{1,2})$/;

// «Revisión tacógrafo (AUTASA)» → { title: 'Revisión tacógrafo', client: 'AUTASA' }. Si no hay paréntesis al final, null.
export function splitClientFromTitle(title: string | null | undefined): { title: string; client: string } | null {
  const m = (title ?? '').trim().match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!m) return null;
  const client = m[2].trim();
  if (!client || PLATE_ONLY.test(normalizePlate(client))) return null;
  // Entre paréntesis a veces va una nota del trabajo y no el cliente: «(REVISION DTCO)», «(no sabe hora)».
  const plain = client.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (client.split(/\s+/).length > 4 || NOT_A_CLIENT.test(plain)) return null;
  return { title: m[1].trim() || client, client };
}

// Busca el cliente por teléfono (solo cifras) o por nombre exacto (sin mayúsculas ni tildes); si no está, lo crea.
export async function findOrCreateClient(
  db: DatabaseService,
  input: { name?: string | null; phone?: string | null; company?: string | null },
): Promise<number | null> {
  const name = input.name?.trim() || '';
  const phone = input.phone?.trim() || '';
  // Teléfono español sin prefijo: «+34 699…», «0034699…» y «699…» son el mismo.
  const digits = phone.replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '');
  const company = input.company?.trim() || null;
  if (!name && !digits) return null;

  if (digits) {
    const byPhone = await db.query<{ id: number }>(
      `SELECT id FROM clients
       WHERE regexp_replace(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), '^(0034|34)(?=[0-9]{9}$)', '') = $1
       ORDER BY id LIMIT 1`,
      [digits],
    );
    if (byPhone.rows[0]) return byPhone.rows[0].id;
  }
  if (name) {
    const byName = await db.query<{ id: number }>(
      `SELECT id FROM clients WHERE ${foldSql('name')} = ${foldSql('$1')} ORDER BY id LIMIT 1`,
      [name],
    );
    if (byName.rows[0]) {
      const id = byName.rows[0].id;
      await db.query(
        `UPDATE clients SET phone = COALESCE(NULLIF(phone, ''), $2), company = COALESCE(NULLIF(company, ''), $3) WHERE id = $1`,
        [id, phone || null, company],
      );
      return id;
    }
  }
  const created = await db.query<{ id: number }>(
    `INSERT INTO clients (name, phone, company) VALUES ($1, $2, $3) RETURNING id`,
    [name || 'Cliente', phone || null, company],
  );
  return created.rows[0].id;
}

// Busca el vehículo por matrícula normalizada; si no está, lo crea. Si no tenía cliente, se le pone.
export async function findOrCreateVehicle(
  db: DatabaseService,
  plateRaw: string,
  clientId: number | null,
): Promise<{ id: number; clientId: number | null } | null> {
  const plate = normalizePlate(plateRaw);
  // Sin matrícula real no hay vehículo que enlazar: si no, todos esos coches compartirían cliente.
  if (!plate || isPlaceholderPlate(plate)) return null;
  const found = await db.query<{ id: number; client_id: number | null }>(
    `SELECT id, client_id FROM vehicles WHERE ${plateSql('plate')} = $1 ORDER BY created_at, id LIMIT 1`,
    [plate],
  );
  if (found.rows[0]) {
    const v = found.rows[0];
    if (!v.client_id && clientId) {
      await db.query(`UPDATE vehicles SET client_id = $2 WHERE id = $1 AND client_id IS NULL`, [v.id, clientId]);
      return { id: v.id, clientId };
    }
    return { id: v.id, clientId: v.client_id };
  }
  const created = await db.query<{ id: number }>(
    `INSERT INTO vehicles (plate, client_id) VALUES ($1, $2) RETURNING id`,
    [plate, clientId],
  );
  return { id: created.rows[0].id, clientId };
}
