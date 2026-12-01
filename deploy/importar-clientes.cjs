/* eslint-disable */
// Importa los clientes del programa de facturación de TALLERES MALU (fichero «;» en latin1).
//
//   node importar-clientes.cjs <fichero> <informe.tsv>              → prueba: cuenta y deshace (no cambia nada)
//   node importar-clientes.cjs <fichero> <informe.tsv> --de-verdad  → guarda
//
// Usa las variables DB_HOST, DB_PORT, DB_USER, DB_PASSWORD y DB_NAME (las del contenedor taller_api).
// Columnas: código; razón social; nombre comercial; CIF; dirección; población; CP; provincia;
//           teléfono; email; [email 2;] grupo
// Reglas:
//  - Se puede repetir: un cliente con el mismo código se actualiza, nunca se duplica.
//  - Si el cliente ya está en la app (mismo teléfono, o mismo nombre sin dudas), se le añade el
//    código y los datos que le faltan. Lo que ya tenía (nombre, teléfono, correo…) NO se cambia.
//  - «CLIENTES DE CONTADO» (código 1) no se importa.
const fs = require('fs');
const { Client } = require('pg');

const [, , FILE, REPORT, MODE] = process.argv;
if (!FILE || !REPORT) {
  console.error('Uso: node importar-clientes.cjs <fichero> <informe.tsv> [--de-verdad]');
  process.exit(1);
}
const REAL = MODE === '--de-verdad';

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const digits = (p) => String(p || '').replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '');
const phonesOf = (raw) =>
  String(raw || '')
    .split(/[\/,;]|\s-\s|\by\b/)
    .map(digits)
    .filter((d) => d.length === 9);
const clean = (s) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t ? t : null;
};
const PLACEHOLDER = /^(cliente google|sin cliente|sin datos|cliente)$/i;

function parse() {
  const text = fs.readFileSync(FILE).toString('latin1');
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const f = line.split(';');
    if (f.length < 11) continue;
    const extraEmail = f.length >= 12 ? f[10] : '';
    const emails = [f[9], extraEmail]
      .map((e) => String(e || '').trim().toLowerCase())
      .filter((e) => e.includes('@'));
    const code = clean(f[0]);
    if (!code || code === '1') continue;
    const name = clean(f[1]) || clean(f[2]);
    if (!name) continue;
    const comercial = clean(f[2]);
    const taxId = clean(f[3]);
    out.push({
      code,
      name,
      company: comercial && fold(comercial) !== fold(name) ? comercial : null,
      taxId: taxId && !/^0+$/.test(taxId.replace(/\W/g, '')) ? taxId.toUpperCase() : null,
      address: clean(f[4]),
      city: clean(f[5]),
      postalCode: clean(f[6]),
      province: clean(f[7]),
      phone: clean(f[8]),
      phones: phonesOf(f[8]),
      email: emails.length ? [...new Set(emails)].join(', ') : null,
      group: clean(f[f.length - 1]),
    });
  }
  return out;
}

(async () => {
  const rows = parse();
  const db = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  await db.connect();
  await db.query('BEGIN');
  const existing = (
    await db.query('SELECT id, name, phone, company, code FROM clients ORDER BY id')
  ).rows;
  const byCode = new Map();
  const byPhone = new Map();
  const byName = new Map();
  for (const c of existing) {
    if (c.code) byCode.set(c.code, c);
    if (c.code || PLACEHOLDER.test(String(c.name || '').trim())) continue;
    for (const d of phonesOf(c.phone)) if (!byPhone.has(d)) byPhone.set(d, c);
    for (const n of [c.name, c.company]) {
      const k = fold(n);
      if (k.length < 4) continue;
      const prev = byName.get(k);
      if (prev === undefined) byName.set(k, c);
      else if (prev && prev.id !== c.id) byName.set(k, null); // null = dos clientes con ese nombre: no se usa
    }
  }
  const used = new Set();
  const report = ['accion\tcodigo\tnombre_fichero\tcliente_app\tpor'];
  let creados = 0, porCodigo = 0, porTelefono = 0, porNombre = 0;
  for (const r of rows) {
    let hit = byCode.get(r.code);
    let how = hit ? 'codigo' : '';
    if (!hit) {
      for (const d of r.phones) {
        const c = byPhone.get(d);
        if (c && !used.has(c.id)) { hit = c; how = 'telefono'; break; }
      }
    }
    if (!hit) {
      for (const n of [r.name, r.company]) {
        const c = byName.get(fold(n));
        if (c && !used.has(c.id)) { hit = c; how = 'nombre'; break; }
      }
    }
    if (hit) {
      used.add(hit.id);
      if (how === 'codigo') porCodigo++; else if (how === 'telefono') porTelefono++; else porNombre++;
      await db.query(
        `UPDATE clients SET
           code = COALESCE(code, $2),
           tax_id = COALESCE(NULLIF(tax_id, ''), $3),
           address = COALESCE(NULLIF(address, ''), $4),
           city = COALESCE(NULLIF(city, ''), $5),
           postal_code = COALESCE(NULLIF(postal_code, ''), $6),
           province = COALESCE(NULLIF(province, ''), $7),
           phone = COALESCE(NULLIF(phone, ''), $8),
           email = COALESCE(NULLIF(email, ''), $9),
           company = COALESCE(NULLIF(company, ''), $10),
           billing_group = COALESCE(NULLIF(billing_group, ''), $11)
         WHERE id = $1`,
        [hit.id, r.code, r.taxId, r.address, r.city, r.postalCode, r.province, r.phone, r.email, r.company, r.group],
      );
      if (how !== 'codigo') report.push(['completado', r.code, r.name, hit.name, how].join('\t'));
    } else {
      creados++;
      await db.query(
        `INSERT INTO clients (name, company, phone, email, code, tax_id, address, city, postal_code, province, billing_group)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [r.name, r.company, r.phone, r.email, r.code, r.taxId, r.address, r.city, r.postalCode, r.province, r.group],
      );
    }
  }
  const total = (await db.query('SELECT count(*)::int AS n FROM clients')).rows[0].n;
  await db.query(REAL ? 'COMMIT' : 'ROLLBACK');
  await db.end();
  fs.writeFileSync(REPORT, report.join('\n') + '\n');
  console.log(
    `${REAL ? 'GUARDADO' : 'PRUEBA (no se ha guardado nada)'}: ${rows.length} clientes en el fichero · ` +
      `${creados} nuevos · ${porTelefono} ya estaban (por teléfono) · ${porNombre} ya estaban (por nombre) · ` +
      `${porCodigo} ya importados antes · clientes en la app después: ${total}`,
  );
})().catch((e) => {
  console.error('PARADO: ' + (e && e.message ? e.message : e));
  process.exit(1);
});
