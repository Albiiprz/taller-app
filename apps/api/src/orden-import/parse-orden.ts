// Lee la «ORDEN REPARACIÓN» que genera el programa de gestión del taller (PDF con texto),
// usando la posición de cada texto en la página: etiqueta arriba, valor debajo.

export type TextoPdf = { s: string; x: number; y: number };

export type OrdenImportada = {
  numero?: string;
  serie?: string;
  fecha?: string;
  operario?: string;
  formaPago?: string;
  telefono?: string;
  referencia?: string;
  iri?: string;
  cliente: {
    nombre?: string;
    direccion?: string;
    cp?: string;
    poblacion?: string;
    provincia?: string;
    codigo?: string;
    nif?: string;
  };
  vehiculo: {
    matricula?: string;
    bastidor?: string;
    marca?: string;
    modelo?: string;
    km?: number | null;
  };
  lineas: Array<{
    seccion: string;
    codigo: string;
    descripcion: string;
    unidades: number;
    precio: number;
    dto: number;
    importe: number;
    /** Con qué servicio o recambio del inventario se une (id) o si se crea nuevo. */
    catalogo?: { id: string | null; nombre?: string; nuevo: boolean };
    /** Mano de obra: horas del trabajo (null = precio cerrado, no se sabe). */
    horas?: number | null;
  }>;
  totales: {
    manoObra?: number;
    recambios?: number;
    dto?: number;
    imprevistos?: number;
    base?: number;
    iva?: number;
    ivaPct?: number;
    total?: number;
  };
};

type Fila = { y: number; items: TextoPdf[] };

function filas(items: TextoPdf[]): Fila[] {
  const sorted = items
    .filter((i) => i.s.trim())
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const out: Fila[] = [];
  for (const it of sorted) {
    const r = out.find((f) => Math.abs(f.y - it.y) <= 3);
    if (r) r.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  for (const r of out) r.items.sort((a, b) => a.x - b.x);
  return out.sort((a, b) => b.y - a.y);
}

const T = (s: string) => s.replace(/\s+/g, ' ').trim();
const num = (s: string | undefined | null): number | null => {
  if (s === undefined || s === null) return null;
  const clean = String(s)
    .replace(/\./g, '')
    .replace(',', '.')
    .replace(/[^\d.-]/g, '');
  if (!clean || clean === '-' || clean === '.') return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
};

export function parseOrden(items: TextoPdf[]): OrdenImportada {
  const R = filas(items);
  const find = (re: RegExp) =>
    R.findIndex((r) => r.items.some((i) => re.test(i.s)));
  const itemOf = (r: Fila | null | undefined, re: RegExp) =>
    r?.items.find((i) => re.test(i.s));
  const below = (idx: number, maxGap = 22): Fila | null =>
    idx >= 0 && R[idx + 1] && R[idx].y - R[idx + 1].y <= maxGap
      ? R[idx + 1]
      : null;
  const near = (row: Fila | null, x: number, tol = 45) =>
    row?.items
      .filter((i) => Math.abs(i.x - x) <= tol)
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
  const afterOnRow = (row: Fila | null | undefined, re: RegExp) => {
    if (!row) return '';
    const i = row.items.findIndex((it) => re.test(it.s));
    return i >= 0 && row.items[i + 1] ? T(row.items[i + 1].s) : '';
  };
  const o: OrdenImportada = {
    cliente: {},
    vehiculo: {},
    lineas: [],
    totales: {},
  };

  // Cabecera: Nº ORDEN / serie, fecha, operario, teléfono, forma de pago
  const hi = find(/N[ºo°]\s*ORDEN/i);
  if (hi >= 0) {
    const h = R[hi];
    const v = below(hi);
    const serie = afterOnRow(h, /N[ºo°]\s*ORDEN/i);
    if (serie && !/FECHA/i.test(serie)) o.serie = serie;
    o.telefono = afterOnRow(h, /Tef|Tel[eé]f/i) || undefined;
    if (v) {
      const fechaX = itemOf(h, /FECHA/i)?.x ?? 90;
      const numero = v.items.find(
        (i) => i.x < fechaX - 10 && /^\d+$/.test(i.s.trim()),
      );
      if (numero) o.numero = T(numero.s);
      const fecha = v.items.find((i) => /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(i.s));
      if (fecha) o.fecha = T(fecha.s);
      const op = itemOf(h, /Operario/i);
      if (op) {
        const it = near(v, op.x, 40);
        if (it && !/\d\/\d/.test(it.s)) o.operario = T(it.s);
      }
      o.formaPago = afterOnRow(v, /F\.?\s*P\.?:?/i) || undefined;
    }
  }

  // Cliente (bloque de arriba a la derecha)
  const ci = find(/C[oó]digo Cliente/i);
  if (ci >= 0) {
    const block = R.filter(
      (r) => r.y > R[ci].y + 2 && r.items.some((i) => i.x > 330),
    )
      .map((r) =>
        T(
          r.items
            .filter((i) => i.x > 330)
            .map((i) => i.s)
            .join(' '),
        ),
      )
      .filter(Boolean);
    const top = block.slice(-4); // nombre, dirección, CP + población, provincia
    if (top[0]) o.cliente.nombre = top[0];
    if (top[1]) o.cliente.direccion = top[1];
    if (top[2]) {
      const m = top[2].match(/^(\d{5})\s+(.*)$/);
      if (m) {
        o.cliente.cp = m[1];
        o.cliente.poblacion = m[2];
      } else o.cliente.poblacion = top[2];
    }
    if (top[3]) o.cliente.provincia = top[3];
    o.cliente.codigo = afterOnRow(R[ci], /C[oó]digo Cliente/i) || undefined;
    const ni = find(/CIF\/?DNI|NIF/i);
    if (ni >= 0)
      o.cliente.nif = afterOnRow(R[ni], /CIF\/?DNI|NIF/i) || undefined;
  }

  // Vehículo
  const vi = find(/Matr[ií]cula/i);
  if (vi >= 0) {
    const h = R[vi];
    const v = below(vi);
    if (v) {
      const plate = v.items.find((i) => i.x < 80);
      if (plate) o.vehiculo.matricula = T(plate.s);
      const vin = v.items.find((i) =>
        /^[A-HJ-NPR-Z0-9]{11,17}$/i.test(i.s.trim()),
      );
      if (vin) o.vehiculo.bastidor = T(vin.s);
      const mk = itemOf(h, /^Marca/i);
      if (mk) {
        const it = near(v, mk.x, 40);
        if (it) o.vehiculo.marca = T(it.s);
      }
      const md = itemOf(h, /^Modelo/i);
      if (md) {
        const it = near(v, md.x, 40);
        if (it) o.vehiculo.modelo = T(it.s);
      }
      const km = itemOf(h, /Kil[oó]metros/i);
      if (km) {
        const it = near(v, km.x, 30);
        if (it && num(it.s) !== null) o.vehiculo.km = num(it.s);
      }
      const ref = below(vi + 1, 16);
      if (ref && ref.items.length === 1 && /^\d+$/.test(ref.items[0].s.trim()))
        o.referencia = T(ref.items[0].s);
    }
  }

  // Líneas (Mano de obra, Recambios…)
  const li = find(/^Descripci[oó]n/i);
  const ti = find(/T\.?\s*Mano\s*Obra/i);
  if (li >= 0) {
    const h = R[li];
    const col = (re: RegExp) => itemOf(h, re)?.x ?? null;
    const cU = col(/Unidad/i);
    const cP = col(/Precio/i);
    const cD = col(/Dto/i);
    const cI = col(/Importe/i);
    const cDesc = col(/Descripci/i) ?? 100;
    let seccion = '';
    const end = ti >= 0 ? ti : R.length;
    for (let k = li + 1; k < end; k++) {
      const r = R[k];
      const txt = T(r.items.map((i) => i.s).join(' '));
      if (/^(Mano de Obra|Recambios|Materiales|Varios|Otros)$/i.test(txt)) {
        seccion = /^mano de obra$/i.test(txt)
          ? 'Mano de obra'
          : txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase();
        continue;
      }
      const at = (c: number | null) =>
        c === null
          ? undefined
          : r.items.find((i) => Math.abs(i.x - c) <= 22 && num(i.s) !== null);
      const u = at(cU);
      const p = at(cP);
      const d = at(cD);
      const imp = at(cI);
      const desc = T(
        r.items
          .filter((i) => i.x >= cDesc - 5 && i.x < (cU ?? 320) - 5)
          .map((i) => i.s)
          .join(' '),
      );
      if (u || imp) {
        const codes = r.items
          .filter((i) => i.x < cDesc - 5)
          .map((i) => T(i.s))
          .filter(Boolean);
        const codigo = codes.sort((a, b) => b.length - a.length)[0] || '';
        o.lineas.push({
          seccion: seccion || 'Trabajos',
          codigo,
          descripcion: desc,
          unidades: num(u?.s) ?? 1,
          precio: num(p?.s) ?? 0,
          dto: num(d?.s) ?? 0,
          importe: num(imp?.s) ?? 0,
        });
      } else if (
        desc &&
        o.lineas.length &&
        !r.items.some((i) => i.x < cDesc - 5)
      ) {
        const last = o.lineas[o.lineas.length - 1];
        last.descripcion = T(`${last.descripcion} ${desc}`);
      }
    }
  }

  // Totales (etiquetas arriba, importes debajo)
  if (ti >= 0) {
    const h = R[ti];
    const v = below(ti, 18);
    const labels = h.items.map((i) => ({ x: i.x, t: T(i.s) }));
    const key = (t: string): keyof OrdenImportada['totales'] | null =>
      /Mano/i.test(t)
        ? 'manoObra'
        : /Recambios/i.test(t)
          ? 'recambios'
          : /Dto/i.test(t)
            ? 'dto'
            : /mprev|mpresv/i.test(t)
              ? 'imprevistos'
              : /Base/i.test(t)
                ? 'base'
                : /I\.?V\.?A/i.test(t)
                  ? 'iva'
                  : /TOTAL/i.test(t)
                    ? 'total'
                    : null;
    if (v) {
      for (const it of v.items) {
        const n = num(it.s);
        if (n === null) continue;
        const lab = labels
          .filter((l) => l.x <= it.x + 5)
          .sort((a, b) => b.x - a.x)[0];
        if (!lab) continue;
        const k = key(lab.t);
        if (k && o.totales[k] === undefined) o.totales[k] = n;
      }
    }
    const ivaLab = labels.find((l) => /I\.?V\.?A/i.test(l.t));
    const pct = ivaLab?.t.match(/(\d+)\s*%/);
    if (pct) o.totales.ivaPct = Number(pct[1]);
  }
  const iri = R.flatMap((r) => r.items).find((i) => /IRI/i.test(i.s));
  if (iri) o.iri = T(iri.s);
  return o;
}
