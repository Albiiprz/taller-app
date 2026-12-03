import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { leerHoja } from '../albaranes/ocr';
import { MaterialService } from './material.service';
import { esVale, leerVale, matricula, PRODUCTOS } from './leer-vale';

export type Actor = { name: string | null };
export type NuevoPedido = {
  proveedor?: string;
  cif?: string;
  numero?: string;
  fecha?: string;
  vehiculo?: string;
  producto?: string;
  litros?: number | null;
  importe?: number | null;
  firmadoPor?: string;
  foto?: string;
  derecho?: string;
};

const FOTO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_FOTO = 2_500_000;
const clave = (s: string | null | undefined) =>
  (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const numero = (v: unknown) =>
  v === null || v === undefined || v === '' || !Number.isFinite(Number(v))
    ? null
    : Math.round(Number(v) * 100) / 100;

/** Pedidos: los vales de crédito de la gasolinera (papel rosa, relleno a boli). */
@Injectable()
export class PedidosService implements OnModuleInit {
  constructor(
    private readonly db: DatabaseService,
    private readonly material: MaterialService,
  ) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS fuel_orders (
        id BIGSERIAL PRIMARY KEY,
        supplier_name TEXT NOT NULL,
        supplier_cif TEXT NOT NULL DEFAULT '',
        supplier_key TEXT NOT NULL,
        number TEXT NOT NULL,
        number_key TEXT NOT NULL,
        order_date DATE NOT NULL,
        vehicle TEXT NOT NULL DEFAULT '',
        product TEXT NOT NULL,
        liters NUMERIC(10,2),
        amount NUMERIC(10,2) NOT NULL,
        signed_by TEXT NOT NULL DEFAULT '',
        photo TEXT,
        straight TEXT,
        created_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        voided_by TEXT,
        voided_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_fuel_orders_unique
        ON fuel_orders(supplier_key, number_key) WHERE voided_at IS NULL;
    `);
  }

  private id(v: string) {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Pedido no válido');
    return n;
  }

  private async ver(id?: number) {
    const res = await this.db.query<{
      id: string;
      supplier_name: string;
      supplier_cif: string;
      number: string;
      fecha: string;
      vehicle: string;
      product: string;
      liters: string | null;
      amount: string;
      signed_by: string;
      created_by: string | null;
      created_at: string;
      voided_by: string | null;
      voided_at: string | null;
      con_foto: boolean;
    }>(
      `SELECT id, supplier_name, supplier_cif, number, to_char(order_date, 'YYYY-MM-DD') AS fecha, vehicle, product, liters, amount,
              signed_by, created_by, created_at, voided_by, voided_at, photo IS NOT NULL AS con_foto
       FROM fuel_orders ${id ? 'WHERE id = $1' : ''} ORDER BY order_date DESC, id DESC`,
      id ? [id] : [],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      proveedor: r.supplier_name,
      cif: r.supplier_cif,
      numero: r.number,
      fecha: r.fecha,
      vehiculo: r.vehicle,
      producto: r.product,
      litros: r.liters === null ? null : Number(r.liters),
      importe: Number(r.amount),
      firmadoPor: r.signed_by,
      guardadoPor: r.created_by,
      guardadoEl: r.created_at,
      anulado: !!r.voided_at,
      anuladoPor: r.voided_by,
      conFoto: r.con_foto,
    }));
  }

  lista() {
    return this.ver();
  }

  async uno(id: string) {
    const [p] = await this.ver(this.id(id));
    if (!p) throw new NotFoundException('Pedido no encontrado');
    return p;
  }

  async foto(id: string) {
    const res = await this.db.query<{
      photo: string | null;
      straight: string | null;
    }>('SELECT photo, straight FROM fuel_orders WHERE id = $1', [this.id(id)]);
    if (!res.rows[0]?.photo) throw new NotFoundException('No hay foto');
    return { foto: res.rows[0].photo, derecho: res.rows[0].straight };
  }

  /** Para elegir sin escribir: vehículos ya usados y quién suele firmar. */
  async ayuda() {
    const [v, p] = await Promise.all([
      this.db.query<{ vehicle: string }>(
        `SELECT vehicle FROM fuel_orders WHERE voided_at IS NULL AND vehicle <> '' GROUP BY vehicle ORDER BY COUNT(*) DESC LIMIT 20`,
      ),
      this.db.query<{ name: string }>(
        'SELECT name FROM users WHERE is_active ORDER BY name',
      ),
    ]);
    return {
      vehiculos: v.rows.map((r) => r.vehicle),
      personas: p.rows.map((r) => r.name),
      productos: PRODUCTOS,
    };
  }

  private async repetido(proveedor: string, cif: string, num: string) {
    const res = await this.db.query<{ id: string }>(
      'SELECT id FROM fuel_orders WHERE voided_at IS NULL AND supplier_key = $1 AND number_key = $2',
      [clave(cif) || clave(proveedor), clave(num)],
    );
    return res.rows[0] ? String(res.rows[0].id) : null;
  }

  /** Lee la foto de un vale y propone los datos (no guarda nada). */
  async leer(foto: string | undefined) {
    const m = FOTO.exec(foto ?? '');
    if (!m)
      throw new BadRequestException('Haz una foto del vale o elige una imagen');
    if (foto!.length > MAX_FOTO)
      throw new BadRequestException('La foto es demasiado grande');
    try {
      const { hoja, img } = await leerHoja(Buffer.from(m[2], 'base64'));
      const vacio = {
        esVale: false,
        proveedor: '',
        cif: '',
        numero: '',
        fecha: '',
        fechas: [] as string[],
        producto: '',
        importe: null as number | null,
        importes: [] as number[],
        vehiculo: '',
        dudas: [] as string[],
        derecho: null as string | null,
        giro: hoja.giro,
        repetido: null as string | null,
      };
      // Si no es un vale de la gasolinera, es un pedido de material
      if (!esVale(hoja.palabras))
        return { ...vacio, material: await this.material.leer(hoja) };
      const previos = await this.db.query<{
        number: string;
        fecha: string;
        vehicle: string;
        amount: string;
      }>(
        `SELECT number, to_char(order_date, 'YYYY-MM-DD') AS fecha, vehicle, amount FROM fuel_orders WHERE voided_at IS NULL ORDER BY id DESC LIMIT 200`,
      );
      const conocidas: string[] = [
        ...new Set<string>(previos.rows.map((r) => String(r.vehicle))),
      ].filter(Boolean);
      const v = await leerVale(img, hoja.palabras, new Date(), {
        vales: previos.rows.map((r) => ({ numero: r.number, fecha: r.fecha })),
        matriculas: conocidas,
        importes: previos.rows.map((r) => Number(r.amount)),
      });
      if (!v) return { ...vacio, esVale: true };
      const carvajal = hoja.palabras.some((p) => /carvajal/i.test(p.t));
      const proveedor = carvajal ? 'Pérez Carvajal, C.B.' : '';
      const cif =
        hoja.palabras
          .map((p) => /([A-Z])-?(\d{8})$/.exec(p.t.toUpperCase()))
          .find(Boolean)
          ?.slice(1)
          .join('') ?? '';
      const veh = matricula(v.vehiculo, conocidas);
      const dudas = [
        ...(!v.numero ? ['numero'] : []),
        ...((v.fechas[0]?.p ?? 0) < 0.6 ? ['fecha'] : []),
        ...(!v.producto ? ['producto'] : []),
        ...((v.importes[0]?.p ?? 0) < 0.75 ? ['importe'] : []),
        ...(veh.p < 0.7 ? ['vehiculo'] : []),
      ];
      return {
        ...vacio,
        esVale: true,
        proveedor,
        cif,
        numero: v.numero,
        fecha: v.fechas[0]?.iso ?? '',
        fechas: v.fechas
          .slice(1, 4)
          .filter((f) => f.p > 0.05)
          .map((f) => f.iso),
        producto: v.producto,
        importe: v.importes[0]?.v ?? null,
        importes: v.importes
          .slice(1, 3)
          .filter((f) => f.p > 0.1)
          .map((f) => f.v),
        // Mejor vacío que unas letras sin sentido.
        vehiculo:
          conocidas.includes(veh.v) ||
          /^([A-Z]{1,2}\d{4}[A-Z]{0,2}|\d{4}[A-Z]{3})$/.test(clave(veh.v))
            ? veh.v
            : '',
        dudas,
        derecho: `data:image/jpeg;base64,${v.derecho.toString('base64')}`,
        repetido: v.numero
          ? await this.repetido(proveedor, cif, v.numero)
          : null,
      };
    } catch (e) {
      console.error('pedidos: no se pudo leer la foto', e);
      throw new ServiceUnavailableException(
        'No se pudo leer la foto. Prueba con otra o rellénalo a mano.',
      );
    }
  }

  async guardar(b: NuevoPedido, a: Actor) {
    const t = (v: string | undefined, max = 120) =>
      (v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const proveedor = t(b.proveedor);
    const cif = clave(b.cif).slice(0, 20);
    const num = t(b.numero, 30);
    const importe = numero(b.importe);
    const litros = numero(b.litros);
    const producto = t(b.producto, 60);
    if (!proveedor) throw new BadRequestException('Falta la gasolinera');
    if (!clave(num))
      throw new BadRequestException('Falta el número del pedido');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(b.fecha ?? '') ||
      Number.isNaN(Date.parse(b.fecha!)) ||
      new Date(b.fecha!).toISOString().slice(0, 10) !== b.fecha
    )
      throw new BadRequestException('Falta la fecha del pedido');
    if (Date.parse(b.fecha!) > Date.now() + 2 * 864e5)
      throw new BadRequestException('La fecha del pedido es del futuro');
    if (!producto) throw new BadRequestException('Elige qué se ha echado');
    if (importe === null || importe <= 0 || importe > 5000)
      throw new BadRequestException('Escribe el importe del pedido');
    if (litros !== null && (litros <= 0 || litros > 5000))
      throw new BadRequestException('Los litros no son válidos');
    const foto = (v: string | undefined) =>
      v && FOTO.test(v) && v.length <= MAX_FOTO ? v : null;
    const ya = await this.repetido(proveedor, cif, num);
    if (ya) throw new ConflictException(`El pedido ${num} ya está guardado`);
    const res = await this.db.query<{ id: string }>(
      `INSERT INTO fuel_orders (supplier_name, supplier_cif, supplier_key, number, number_key, order_date, vehicle, product, liters, amount, signed_by, photo, straight, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT DO NOTHING RETURNING id`,
      [
        proveedor,
        cif,
        cif || clave(proveedor),
        num,
        clave(num),
        b.fecha,
        t(b.vehiculo, 40).toUpperCase(),
        producto,
        litros,
        importe,
        t(b.firmadoPor, 60),
        foto(b.foto),
        foto(b.derecho),
        a.name,
      ],
    );
    if (!res.rows[0])
      throw new ConflictException(`El pedido ${num} ya está guardado`);
    return this.uno(String(res.rows[0].id));
  }

  async anular(id: string, a: Actor) {
    const res = await this.db.query(
      'UPDATE fuel_orders SET voided_at = NOW(), voided_by = $2 WHERE id = $1 AND voided_at IS NULL RETURNING id',
      [this.id(id), a.name],
    );
    if (!res.rows[0])
      throw new NotFoundException('Este pedido no existe o ya está anulado');
    return this.uno(id);
  }
}
