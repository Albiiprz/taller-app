import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CITADO, EN_TALLER } from '../orden/orden.service';
import { isPlaceholderClient, isPlaceholderPlate } from '../datos/datos.helpers';
import {
  emailLimpio,
  movilLimpio,
  numeroWhatsapp,
  primerEmail,
} from './contacto';
import { correoListo, mandarCorreo } from './correo';
import { hojaEnPdf } from './pdf';
import { emailHtml, emailTexto } from './plantilla';
import { PresupuestoService } from '../presupuesto/presupuesto.service';

export type Tipo = 'ORDEN' | 'PRESUPUESTO';
/** Hasta que se termina el trabajo, la hoja es la de recepción. */
type Documento = Tipo | 'RECEPCION';
export type Actor = { roles: string[]; name: string | null; token: string };
const OFICINA = ['Administración', 'Oficina', 'Jefe de Taller', 'Contabilidad'];
const NOMBRE: Record<Documento, string> = {
  ORDEN: 'Orden de reparación',
  RECEPCION: 'Hoja de recepción',
  PRESUPUESTO: 'Presupuesto',
};
/** El taller recibe una copia de cada orden que se manda al cliente. */
const COPIA_A = () =>
  (
    process.env.SHEET_COPY_TO ??
    'contabilidad@talleresmalu.es,comunicacion@talleresmalu.es'
  )
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const DIAS = 30; // lo que dura el enlace que recibe el cliente

type Fila = {
  id: number;
  plate: string | null;
  client_id: number | null;
  name: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  numero: string | null;
  status: string;
  importada: boolean;
};

/** Mandar la hoja al cliente por WhatsApp o por correo, y tener al día su móvil y su correo. */
@Injectable()
export class HojaEnvioService implements OnModuleInit {
  private readonly log = new Logger(HojaEnvioService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly presupuestos: PresupuestoService,
  ) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS sheet_deliveries (
        id BIGSERIAL PRIMARY KEY,
        work_order_id BIGINT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'EMAIL')),
        recipient TEXT NOT NULL,
        token TEXT UNIQUE,
        filename TEXT,
        pdf BYTEA,
        expires_at TIMESTAMPTZ,
        sent_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS image BYTEA;
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'ORDEN';
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS copied_to TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS copy_tries INT NOT NULL DEFAULT 0;
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ;
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS opens INT NOT NULL DEFAULT 0;
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS pdf_at TIMESTAMPTZ;
      ALTER TABLE sheet_deliveries ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_sheet_deliveries_wo ON sheet_deliveries(work_order_id);
    `);
  }

  private oficina(a: Actor) {
    if (!a.roles.some((r) => OFICINA.includes(r)))
      throw new ForbiddenException('Solo la oficina puede hacer esto');
  }

  private async orden(id: string): Promise<Fila> {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Orden no válida');
    const res = await this.db.query<Fila>(
      `SELECT w.id, w.plate, w.client_id, c.name, c.phone, c.mobile, c.email, d.data->>'numero' AS numero,
              w.status, d.work_order_id IS NOT NULL AS importada
       FROM work_orders w
       LEFT JOIN clients c ON c.id = w.client_id
       LEFT JOIN work_order_documents d ON d.work_order_id = w.id
       WHERE w.id = $1`,
      [n],
    );
    if (!res.rows[0]) throw new NotFoundException('Orden no encontrada');
    return res.rows[0];
  }

  private que(o: Fila, tipo: Tipo): Documento {
    return tipo === 'ORDEN' &&
      !o.importada &&
      [...CITADO, ...EN_TALLER].includes(o.status)
      ? 'RECEPCION'
      : tipo;
  }

  private movil = (o: Fila) => movilLimpio(o.mobile) || movilLimpio(o.phone);

  async contacto(id: string, a: Actor) {
    this.oficina(a);
    const o = await this.orden(id);
    return {
      movil: this.movil(o),
      email: primerEmail(o.email),
      correoListo: correoListo(),
    };
  }

  /** Lo que dice el cliente al firmar o al mandarle la hoja se queda en su ficha. Lo vacío no borra nada. */
  async guardarContacto(
    id: string,
    b: { movil?: string; email?: string },
    a: Actor,
  ) {
    this.oficina(a);
    const o = await this.orden(id);
    const movil = movilLimpio(b.movil);
    const email = emailLimpio(b.email);
    if ((b.movil ?? '').trim() && !movil)
      throw new BadRequestException(
        'El móvil no es válido: 9 cifras, o con + y el prefijo si es de fuera',
      );
    if ((b.email ?? '').trim() && !email)
      throw new BadRequestException('El correo no es válido');
    if (!o.client_id || isPlaceholderClient(o.name)) {
      return { ...(await this.contacto(id, a)), guardado: false };
    }
    const antes = this.movil(o);
    const cambiaMovil = !!movil && movil !== antes;
    const cambiaEmail = !!email && email !== primerEmail(o.email);
    if (cambiaMovil) {
      // Un fijo no se pierde: el móvil va aparte. Si el teléfono de la ficha era un móvil (o no había), se cambia.
      const telefonoEsMovil = !(o.phone ?? '').trim() || !!movilLimpio(o.phone);
      await this.db.query(
        telefonoEsMovil
          ? `UPDATE clients SET phone = $2, mobile = CASE WHEN mobile IS NULL THEN NULL ELSE $2 END WHERE id = $1`
          : 'UPDATE clients SET mobile = $2 WHERE id = $1',
        [o.client_id, movil],
      );
    }
    if (cambiaEmail)
      await this.db.query('UPDATE clients SET email = $2 WHERE id = $1', [
        o.client_id,
        email,
      ]);
    if (cambiaMovil || cambiaEmail) {
      await this.auditar(
        o.id,
        'contacto',
        `Contacto del cliente cambiado: ${[cambiaMovil ? 'móvil' : '', cambiaEmail ? 'correo' : ''].filter(Boolean).join(' y ')}`,
        a,
        { phone: o.phone, mobile: o.mobile, email: o.email },
        { movil: cambiaMovil ? movil : undefined, email: cambiaEmail ? email : undefined },
      );
    }
    return { ...(await this.contacto(id, a)), guardado: true };
  }

  async envios(id: string, a: Actor, tipo: Tipo = 'ORDEN') {
    this.oficina(a);
    const o = await this.orden(id);
    this.copias(a);
    const res = await this.db.query<{
      channel: string;
      recipient: string;
      sent_by: string | null;
      created_at: string;
      token: string | null;
      opened_at: string | null;
      opens: number;
      pdf_at: string | null;
    }>(
      'SELECT channel, recipient, sent_by, created_at, token, opened_at, opens, pdf_at FROM sheet_deliveries WHERE work_order_id = $1 AND kind = $2 ORDER BY id DESC LIMIT 10',
      [o.id, this.que(o, tipo)],
    );
    return res.rows.map((r) => ({
      canal: r.channel,
      para: r.recipient,
      por: r.sent_by,
      cuando: r.created_at,
      // Los de antes no llevaban enlace: no se puede saber
      seSabe: !!r.token,
      abierta: r.opened_at,
      veces: r.opens,
      pdf: r.pdf_at,
    }));
  }

  /** El presupuesto solo se manda antes de empezar el trabajo, y va con su propio número. */
  private async documento(id: string, tipo: Tipo): Promise<Fila> {
    const o = await this.orden(id);
    if (tipo === 'PRESUPUESTO')
      o.numero = await this.presupuestos.paraEnviar(id);
    return o;
  }

  private async pdf(o: Fila, a: Actor, tipo: Tipo) {
    try {
      const hoja = await hojaEnPdf(
        Number(o.id),
        a.token,
        tipo === 'PRESUPUESTO' ? 'presupuesto' : 'hoja',
      );
      return { ...hoja, nombre: this.nombreArchivo(o, tipo) };
    } catch (e) {
      this.log.error(
        `No se pudo hacer el PDF de la orden ${o.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
      throw new BadRequestException(
        'No se ha podido hacer el PDF de la hoja. Vuelve a probar.',
      );
    }
  }

  private nombreArchivo(o: Fila, tipo: Tipo) {
    const trozos = [
      'Talleres-MALU',
      { PRESUPUESTO: 'presupuesto', RECEPCION: 'recepcion', ORDEN: 'orden' }[
        this.que(o, tipo)
      ],
      o.numero || String(o.id),
      isPlaceholderPlate(o.plate) ? '' : (o.plate ?? ''),
    ];
    return `${trozos
      .map((t) => t.replace(/[^A-Za-z0-9-]/g, ''))
      .filter(Boolean)
      .join('-')}.pdf`;
  }

  private vehiculo(o: Fila) {
    return isPlaceholderPlate(o.plate)
      ? 'tu vehículo'
      : `tu vehículo ${o.plate}`;
  }

  private nuevoToken = () => randomBytes(18).toString('base64url');

  private enlace(token: string) {
    const base = (
      process.env.PUBLIC_WEB_URL || 'https://taller-app.duckdns.org'
    ).replace(/\/$/, '');
    return `${base}/h/${token}`;
  }

  /** Apunta el envío con su enlace privado, que caduca. */
  private async guardarEnvio(
    o: Fila,
    canal: 'WHATSAPP' | 'EMAIL',
    para: string,
    token: string,
    hoja: { pdf: Buffer; imagen: Buffer; nombre: string },
    doc: Documento,
    a: Actor,
  ) {
    await this.db.query(
      'UPDATE sheet_deliveries SET pdf = NULL, image = NULL WHERE expires_at < NOW() AND pdf IS NOT NULL',
    );
    await this.db.query(
      `INSERT INTO sheet_deliveries (work_order_id, channel, recipient, token, filename, pdf, image, expires_at, sent_by, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() + ($8 || ' days')::interval, $9, $10)`,
      [o.id, canal, para, token, hoja.nombre, hoja.pdf, hoja.imagen, String(DIAS), a.name, doc],
    );
  }

  /** El cliente ha abierto su enlace o ha pulsado el PDF (lo avisa su propia página). Solo se guarda la hora. */
  async visto(token: string, que: unknown) {
    if (!/^[A-Za-z0-9_-]{24}$/.test(token)) throw new NotFoundException();
    const pdf = que === 'pdf';
    const r = await this.db.query(
      `UPDATE sheet_deliveries SET opened_at = COALESCE(opened_at, NOW()),
         opens = opens + CASE WHEN $2 THEN 0 ELSE 1 END,
         pdf_at = CASE WHEN $2 THEN COALESCE(pdf_at, NOW()) ELSE pdf_at END
       WHERE token = $1 AND expires_at > NOW() RETURNING 1`,
      [token, pdf],
    );
    if (!r.rows[0]) throw new NotFoundException();
  }

  /** Enviadas hace más de un día que nadie ha abierto: para llamar al cliente. */
  async sinAbrir(a: Actor) {
    this.oficina(a);
    const r = await this.db.query<{
      id: string;
      work_order_id: string;
      kind: Documento;
      channel: string;
      recipient: string;
      created_at: string;
      plate: string | null;
      name: string | null;
      numero: string | null;
    }>(
      `SELECT * FROM (
         SELECT DISTINCT ON (d.work_order_id, d.kind) d.id, d.work_order_id, d.kind, d.channel, d.recipient, d.created_at, d.dismissed_at,
                w.plate, c.name, doc.data->>'numero' AS numero
         FROM sheet_deliveries d
         JOIN work_orders w ON w.id = d.work_order_id
         LEFT JOIN clients c ON c.id = w.client_id
         LEFT JOIN work_order_documents doc ON doc.work_order_id = w.id
         WHERE d.token IS NOT NULL
         ORDER BY d.work_order_id, d.kind, d.id DESC) u
       WHERE u.dismissed_at IS NULL AND u.created_at < NOW() - interval '24 hours' AND u.created_at > NOW() - interval '14 days'
         AND NOT EXISTS (SELECT 1 FROM sheet_deliveries o WHERE o.work_order_id = u.work_order_id AND o.kind = u.kind AND o.opened_at IS NOT NULL)
         AND NOT (u.kind = 'PRESUPUESTO' AND EXISTS (SELECT 1 FROM work_order_quotes q WHERE q.work_order_id = u.work_order_id AND q.status <> 'PENDIENTE'))
       ORDER BY u.created_at`,
    );
    return r.rows.map((x) => ({
      id: String(x.id),
      orden: String(x.work_order_id),
      numero: x.numero || String(x.work_order_id),
      documento: NOMBRE[x.kind],
      canal: x.channel,
      para: x.recipient,
      cuando: x.created_at,
      matricula: isPlaceholderPlate(x.plate) ? '' : (x.plate ?? ''),
      cliente: isPlaceholderClient(x.name) ? '' : (x.name ?? ''),
    }));
  }

  async quitarSinAbrir(envioId: string, a: Actor) {
    this.oficina(a);
    const n = Number(envioId);
    if (!Number.isInteger(n) || n <= 0)
      throw new BadRequestException('Envío no válido');
    await this.db.query(
      'UPDATE sheet_deliveries SET dismissed_at = NOW() WHERE id = $1',
      [n],
    );
    return this.sinAbrir(a);
  }

  async porCorreo(
    id: string,
    b: { email?: string },
    a: Actor,
    tipo: Tipo = 'ORDEN',
  ) {
    this.oficina(a);
    if (!correoListo())
      throw new BadRequestException(
        'Falta poner el correo del taller en el servidor para poder enviar.',
      );
    const email = emailLimpio(b.email);
    if (!email) throw new BadRequestException('Escribe un correo válido');
    const o = await this.documento(id, tipo);
    const { pdf, imagen, nombre } = await this.pdf(o, a, tipo);
    const token = this.nuevoToken();
    const doc = this.que(o, tipo);
    const datos = {
      tipo: doc,
      orden: o.numero || String(o.id),
      matricula: isPlaceholderPlate(o.plate) ? '' : (o.plate ?? ''),
      enlace: this.enlace(token),
    };
    try {
      await mandarCorreo({
        para: email,
        asunto: `${NOMBRE[doc]} ${o.numero || o.id}${isPlaceholderPlate(o.plate) ? '' : ` · ${o.plate}`} · Talleres MALU`,
        texto: emailTexto({ ...datos, conLogo: false }),
        html: (conLogo) => emailHtml({ ...datos, conLogo }),
        adjunto: { nombre, pdf },
      });
    } catch (e) {
      this.log.error(
        `Correo de la orden ${o.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
      throw new BadRequestException(
        'El correo no se ha podido enviar. Comprueba la dirección y vuelve a probar.',
      );
    }
    await this.guardarContacto(id, { email }, a);
    await this.guardarEnvio(o, 'EMAIL', email, token, { pdf, imagen, nombre }, doc, a);
    await this.auditar(o.id, 'hoja-enviada', `${tipo === 'PRESUPUESTO' ? 'Presupuesto enviado' : 'Hoja enviada'} por correo a ${email}`, a);
    return this.envios(id, a, tipo);
  }

  /** WhatsApp no deja adjuntar desde fuera: se manda un enlace privado al PDF, que caduca. */
  async porWhatsapp(
    id: string,
    b: { movil?: string },
    a: Actor,
    tipo: Tipo = 'ORDEN',
  ) {
    this.oficina(a);
    const movil = movilLimpio(b.movil);
    if (!movil) throw new BadRequestException('Escribe un móvil válido');
    const o = await this.documento(id, tipo);
    const { pdf, imagen, nombre } = await this.pdf(o, a, tipo);
    await this.guardarContacto(id, { movil }, a);
    const token = this.nuevoToken();
    await this.guardarEnvio(o, 'WHATSAPP', movil, token, { pdf, imagen, nombre }, this.que(o, tipo), a);
    await this.auditar(o.id, 'hoja-enviada', `${tipo === 'PRESUPUESTO' ? 'Presupuesto preparado' : 'Hoja preparada'} para WhatsApp al ${movil}`, a);
    const texto = `Hola, ${tipo === 'PRESUPUESTO' ? `te enviamos el presupuesto de ${this.vehiculo(o)}. Puedes verlo y guardarlo` : `te enviamos ${this.que(o, tipo) === 'RECEPCION' ? 'la hoja de recepción' : 'la orden de reparación'} de ${this.vehiculo(o)}. Puedes verla y guardarla`} aquí: ${this.enlace(token)} (disponible ${DIAS} días).${tipo === 'PRESUPUESTO' ? ' Si te parece bien, contéstanos a este mensaje.' : ''} Un saludo, Talleres MALU.`;
    return {
      numero: numeroWhatsapp(movil),
      texto,
      imagen: `/h/${token}/imagen`,
      envios: await this.envios(id, a, tipo),
    };
  }

  private copiando = false;
  private pendiente = false;

  /**
   * Copia de cada orden enviada para contabilidad y comunicación. Va aparte del envío al cliente: si falla, queda
   * pendiente y se vuelve a intentar la próxima vez que la oficina abra o mande una hoja.
   */
  private copias(a: Actor) {
    this.pendiente = true;
    if (this.copiando || !correoListo()) return;
    this.copiando = true;
    void (async () => {
      try {
        while (this.pendiente) {
          this.pendiente = false;
          await this.mandarCopias(a);
        }
      } catch (e) {
        this.log.error(`Copias: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        this.copiando = false;
      }
    })();
  }

  private async mandarCopias(a: Actor) {
    const destinos = COPIA_A();
    if (!destinos.length) return;
    // De dos envíos iguales seguidos basta la copia del último.
    const res = await this.db.query<{
      id: string;
      work_order_id: string;
      channel: 'WHATSAPP' | 'EMAIL';
      recipient: string;
      kind: Documento;
      pdf: Buffer | null;
      filename: string | null;
      sent_by: string | null;
      created_at: Date;
      copied_to: string[];
    }>(
      `SELECT d.id, d.work_order_id, d.channel, d.recipient, d.kind, d.pdf, d.filename, d.sent_by, d.created_at, d.copied_to
       FROM sheet_deliveries d
       WHERE d.kind <> 'PRESUPUESTO' AND NOT d.copied_to @> $1::text[] AND d.copy_tries < 5
         AND NOT EXISTS (SELECT 1 FROM sheet_deliveries o WHERE o.id > d.id AND o.work_order_id = d.work_order_id
           AND o.channel = d.channel AND o.recipient = d.recipient AND o.kind = d.kind AND o.created_at < d.created_at + interval '10 minutes')
       ORDER BY d.id LIMIT 30`,
      [destinos],
    );
    for (const e of res.rows) {
      const vez = await this.db.query<{ copy_tries: number }>(
        'UPDATE sheet_deliveries SET copy_tries = copy_tries + 1 WHERE id = $1 RETURNING copy_tries',
        [e.id],
      );
      let faltan = [...destinos];
      try {
        const o = await this.orden(String(e.work_order_id));
        const guardado = e.pdf;
        const tipo = guardado ? e.kind : this.que(o, 'ORDEN');
        const hoja = guardado
          ? { pdf: guardado, nombre: e.filename || this.nombreArchivo(o, 'ORDEN') }
          : await this.pdf(o, a, 'ORDEN');
        const datos = {
          tipo,
          orden: o.numero || String(o.id),
          matricula: isPlaceholderPlate(o.plate) ? '' : (o.plate ?? ''),
          copia: {
            canal: e.channel,
            para: e.recipient,
            por: e.sent_by ?? '',
            cuando: new Date(e.created_at).toLocaleString('es-ES', {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone: 'Europe/Madrid',
            }),
            cliente: isPlaceholderClient(o.name) ? '' : (o.name ?? ''),
            rehecho: !guardado,
          },
        };
        // Cada uno por separado: si un buzón falla, el otro la recibe igual y no se repite.
        faltan = destinos.filter((d) => !e.copied_to.includes(d));
        for (const destino of [...faltan]) {
          try {
            await mandarCorreo({
              para: destino,
              asunto: `Copia: ${NOMBRE[tipo].toLowerCase()} ${datos.orden}${datos.matricula ? ` · ${datos.matricula}` : ''} · enviada por ${e.channel === 'EMAIL' ? 'correo' : 'WhatsApp'}`,
              texto: emailTexto({ ...datos, conLogo: false }),
              html: (conLogo) => emailHtml({ ...datos, conLogo }),
              adjunto: hoja,
            });
          } catch (x) {
            this.log.error(
              `Copia de la orden ${o.id} a ${destino}: ${x instanceof Error ? x.message : String(x)}`,
            );
            continue;
          }
          await this.db.query(
            'UPDATE sheet_deliveries SET copied_to = array_append(copied_to, $2) WHERE id = $1',
            [e.id, destino],
          );
          faltan = faltan.filter((d) => d !== destino);
          await this.auditar(o.id, 'hoja-copia', `Copia de la hoja enviada a ${destino}`, a);
        }
      } catch (x) {
        this.log.error(
          `Copia del envío ${e.id}: ${x instanceof Error ? x.message : String(x)}`,
        );
      }
      const ultima = vez.rows[0].copy_tries >= 5;
      if (faltan.length && ultima)
        await this.auditar(
          e.work_order_id,
          'hoja-copia',
          `No se ha podido enviar la copia de la hoja a ${faltan.join(' ni a ')}`,
          a,
        );
    }
  }

  /** Lo que abre el cliente con su enlace. */
  async publico(token: string) {
    if (!/^[A-Za-z0-9_-]{24}$/.test(token)) throw new NotFoundException();
    const res = await this.db.query<{
      pdf: Buffer;
      image: Buffer | null;
      filename: string;
      expires_at: string;
      kind: Documento;
    }>(
      'SELECT pdf, image, filename, expires_at, kind FROM sheet_deliveries WHERE token = $1 AND pdf IS NOT NULL AND expires_at > NOW()',
      [token],
    );
    if (!res.rows[0]) throw new NotFoundException();
    return res.rows[0];
  }

  private async auditar(
    woId: number | string,
    tipo: string,
    mensaje: string,
    a: Actor,
    antes?: unknown,
    despues?: unknown,
  ) {
    await this.db.query(
      `INSERT INTO audit_events (work_order_id, event_type, message, actor_role, actor_name, origin, before_json, after_json)
       VALUES ($1, $2, $3, $4, $5, 'web', $6::jsonb, $7::jsonb)`,
      [
        woId,
        tipo,
        mensaje,
        a.roles[0] ?? null,
        a.name,
        antes ? JSON.stringify(antes) : null,
        despues ? JSON.stringify(despues) : null,
      ],
    );
  }
}
