import { BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { foldSql } from '../datos/datos.helpers';
import type { OrdenImportada } from './parse-orden';

type Ficha = {
  id: number;
  name: string;
  phone: string | null;
  code: string | null;
  tax_id: string | null;
};

const cif = (v: string | null | undefined) =>
  (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const tel = (v: string | null | undefined) =>
  (v ?? '').replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '');
const nombre = (v: string | null | undefined) =>
  (v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1);

/** El mismo nombre, o uno más corto contenido en el otro (al menos dos palabras). */
export function mismoNombre(a: string, b: string) {
  const [corto, largo] = [nombre(a), nombre(b)].sort(
    (x, y) => x.length - y.length,
  );
  if (!corto.length) return false;
  const dentro = corto.every((w) => largo.includes(w));
  return dentro && (corto.length >= 2 || corto.length === largo.length);
}

/**
 * Cliente de la orden: por código del programa; si no, CIF; si no, teléfono con nombre parecido; si no, nombre.
 * Un teléfono compartido no basta, y nunca se une con una ficha que tenga otro código u otro CIF.
 * Solo el código permite cambiar la ficha; en los demás casos se rellenan los huecos.
 */
export async function clienteDeLaOrden(
  db: DatabaseService,
  c: OrdenImportada['cliente'],
  telefonoRaw: string,
): Promise<number | null> {
  const codigo = (c.codigo ?? '').trim();
  const nif = cif(c.nif);
  const telefono = tel(telefonoRaw);
  const name = (c.nombre ?? '').trim();
  if (!codigo && !nif && !telefono && !name) return null;

  const buscar = async (where: string, valor: string) => {
    const res = await db.query<Ficha>(
      `SELECT id, name, phone, code, tax_id FROM clients WHERE ${where} ORDER BY id`,
      [valor],
    );
    return res.rows;
  };
  const otro = (f: Ficha) =>
    (!!codigo && !!f.code && f.code !== codigo) ||
    (!!nif && !!cif(f.tax_id) && cif(f.tax_id) !== nif);

  let ficha: Ficha | undefined;
  let porCodigo = false;
  if (codigo) {
    ficha = (await buscar('code = $1', codigo))[0];
    porCodigo = !!ficha;
    if (
      ficha &&
      nif &&
      cif(ficha.tax_id) &&
      cif(ficha.tax_id) !== nif &&
      !mismoNombre(ficha.name, name)
    ) {
      throw new BadRequestException(
        `El código de cliente ${codigo} es de «${ficha.name}» en la app. Revisa el código, el nombre y el CIF.`,
      );
    }
  }
  if (!ficha && nif) {
    const mismos = await buscar(
      `regexp_replace(upper(COALESCE(tax_id, '')), '[^A-Z0-9]', '', 'g') = $1`,
      nif,
    );
    const libres = mismos.filter((f) => !otro(f));
    ficha =
      libres.find((f) => mismoNombre(f.name, name)) ??
      (libres.length === 1 ? libres[0] : undefined);
  }
  if (!ficha && telefono.length >= 9 && name) {
    const mismos = await buscar(
      `regexp_replace(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), '^(0034|34)(?=[0-9]{9}$)', '') = $1`,
      telefono,
    );
    ficha = mismos.find((f) => !otro(f) && mismoNombre(f.name, name));
  }
  if (!ficha && name) {
    // Solo por el nombre: tiene que ser una única ficha y sin un teléfono distinto.
    const mismos = await buscar(`${foldSql('name')} = ${foldSql('$1')}`, name);
    const libres = mismos.filter(
      (f) =>
        !otro(f) && !(telefono && tel(f.phone) && tel(f.phone) !== telefono),
    );
    if (libres.length === 1) ficha = libres[0];
  }

  const datos = [
    name || null,
    telefonoRaw.trim() || null,
    codigo || null,
    nif || null,
    c.direccion?.trim() || null,
    c.cp?.trim() || null,
    c.poblacion?.trim() || null,
    c.provincia?.trim() || null,
  ];
  if (!ficha) {
    const res = await db.query<{ id: number }>(
      `INSERT INTO clients (name, phone, code, tax_id, address, postal_code, city, province)
       VALUES (COALESCE($1, 'Cliente'), $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      datos,
    );
    return res.rows[0].id;
  }
  const columnas = [
    'name',
    'phone',
    'code',
    'tax_id',
    'address',
    'postal_code',
    'city',
    'province',
  ];
  const sets = columnas.map((col, i) =>
    porCodigo
      ? `${col} = COALESCE($${i + 2}, ${col})`
      : `${col} = COALESCE(NULLIF(${col}, ''), $${i + 2})`,
  );
  await db.query(`UPDATE clients SET ${sets.join(', ')} WHERE id = $1`, [
    ficha.id,
    ...datos,
  ]);
  return ficha.id;
}
