import { createTransport } from 'nodemailer';

const v = (k: string) => (process.env[k] ?? '').trim();

/** Está puesto el correo del taller en el servidor. */
export const correoListo = () => !!(v('SMTP_HOST') && v('SMTP_FROM'));

/** El logo se coge de la propia web (por dentro). Si no se puede, el email va sin él. */
let logoGuardado: Buffer | null = null;
async function logoTaller(): Promise<Buffer | null> {
  if (logoGuardado) return logoGuardado;
  try {
    const web = (process.env.WEB_INTERNAL_URL || 'http://taller_web:3000').replace(/\/$/, '');
    const r = await fetch(`${web}/brand/hoja/talleres-malu.png`, {
      signal: AbortSignal.timeout(5000),
    });
    if (r.ok) logoGuardado = Buffer.from(await r.arrayBuffer());
  } catch {
    /* sin logo */
  }
  return logoGuardado;
}

export async function mandarCorreo(c: {
  para: string;
  asunto: string;
  texto: string;
  html: (conLogo: boolean) => string;
  adjunto: { nombre: string; pdf: Buffer };
}) {
  const logo = await logoTaller();
  const puerto = Number(v('SMTP_PORT') || 587);
  const t = createTransport({
    host: v('SMTP_HOST'),
    port: puerto,
    secure: puerto === 465,
    // El relevo interno del servidor no lleva usuario; el correo del taller, sí.
    ...(v('SMTP_USER')
      ? { auth: { user: v('SMTP_USER'), pass: process.env.SMTP_PASS ?? '' } }
      : {}),
    ...(v('SMTP_IGNORE_TLS') === 'true' ? { ignoreTLS: true } : {}),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await t.sendMail({
      from: v('SMTP_FROM'),
      to: c.para,
      ...(v('SMTP_REPLY_TO') ? { replyTo: v('SMTP_REPLY_TO') } : {}),
      subject: c.asunto,
      text: c.texto,
      html: c.html(!!logo),
      attachments: [
        ...(logo
          ? [
              {
                filename: 'talleres-malu.png',
                content: logo,
                contentType: 'image/png',
                cid: 'logo-malu',
              },
            ]
          : []),
        {
          filename: c.adjunto.nombre,
          content: c.adjunto.pdf,
          contentType: 'application/pdf',
        },
      ],
    });
  } finally {
    t.close();
  }
}
