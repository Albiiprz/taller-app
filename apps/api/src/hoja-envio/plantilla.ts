// El email con la hoja: logo, datos de la orden y contacto. Con tablas y estilos dentro, como piden los programas de correo.

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type DatosEmail = {
  tipo: 'ORDEN' | 'PRESUPUESTO' | 'RECEPCION';
  orden: string;
  matricula: string; // '' si no hay
  conLogo: boolean;
  /** Enlace privado del cliente a su hoja. */
  enlace?: string;
  /** Copia para el taller: a quién y cómo se ha enviado. */
  copia?: Copia;
};

export type Copia = {
  canal: 'WHATSAPP' | 'EMAIL';
  para: string;
  por: string;
  cuando: string;
  cliente: string;
  /** El PDF no estaba guardado y se ha vuelto a hacer. */
  rehecho: boolean;
};

const REHECHO =
  'El PDF se ha vuelto a hacer para esta copia, con los datos que tiene ahora la orden.';

const como = (c: Copia) =>
  c.canal === 'EMAIL'
    ? `por correo a ${c.para}`
    : `por WhatsApp al ${c.para}`;

/** Cómo se llama lo que se manda. */
const que = (d: DatosEmail) =>
  d.tipo === 'PRESUPUESTO'
    ? { el: 'el presupuesto', tu: 'Tu presupuesto', datos: 'DATOS DEL PRESUPUESTO', fila: 'Presupuesto', adjunta: 'adjunto', lo: 'Lo', duda: '¿Te parece bien? Responde a este correo o llámanos para darte cita. Si tienes alguna duda, también.' }
    : d.tipo === 'RECEPCION'
      ? { el: 'la hoja de recepción', tu: 'Tu hoja de recepción', datos: 'DATOS DE LA RECEPCIÓN', fila: 'Orden', adjunta: 'adjunta', lo: 'La', duda: '¿Alguna duda? Responde a este correo o llámanos.' }
    : { el: 'la orden de reparación', tu: 'Tu orden de reparación', datos: 'DATOS DE LA ORDEN', fila: 'Orden', adjunta: 'adjunta', lo: 'La', duda: '¿Alguna duda? Responde a este correo o llámanos.' };

const AZUL = '#003172';

export function emailTexto(d: DatosEmail) {
  if (d.copia)
    return [
      `Copia: se ha enviado ${que(d).el} ${d.orden}${d.matricula ? ` (${d.matricula})` : ''} ${como(d.copia)}.`,
      [
        d.copia.cliente && `Cliente: ${d.copia.cliente}`,
        d.copia.por && `Enviada por: ${d.copia.por}`,
        `Fecha: ${d.copia.cuando}`,
      ]
        .filter(Boolean)
        .join('\n'),
      `Va adjunta en PDF.${d.copia.rehecho ? ` ${REHECHO}` : ''}`,
    ].join('\n\n');
  return [
    'Hola:',
    `Te enviamos ${que(d).adjunta} ${que(d).el} ${d.orden} de ${d.matricula ? `tu vehículo ${d.matricula}` : 'tu vehículo'}.`,
    ...(d.enlace ? [`También puedes verla aquí: ${d.enlace}`.replace('verla', d.tipo === 'PRESUPUESTO' ? 'verlo' : 'verla')] : []),
    `${d.tipo === 'PRESUPUESTO' ? 'Si te parece bien o tienes' : 'Si tienes'} cualquier duda, responde a este correo o llámanos al 925 82 65 18.`,
    'Un saludo,\nTalleres MALU\nC/ Marconi, 393 · Pol. Ind. Torrehierro · 45600 Talavera de la Reina (Toledo)',
  ].join('\n\n');
}

export function emailHtml(d: DatosEmail) {
  const q = { ...que(d), ...(d.copia ? { tu: d.tipo === 'RECEPCION' ? 'Copia de la hoja de recepción enviada' : 'Copia de la orden enviada', duda: d.copia.rehecho ? REHECHO : '' } : {}) };
  const c = d.copia;
  const fila = (k: string, v: string) =>
    `<tr><td style="padding:10px 16px;font-size:14px;color:#64748b;border-top:1px solid #e2e8f0">${k}</td><td align="right" style="padding:10px 16px;font-size:16px;font-weight:bold;color:#0f2a44;border-top:1px solid #e2e8f0">${esc(v)}</td></tr>`;
  const logo = d.conLogo
    ? `<img src="cid:logo-malu" width="222" height="48" alt="Talleres MALU" style="display:block;border:0;width:222px;height:48px">`
    : `<span style="font-size:26px;color:${AZUL}">Talleres <b>MALU</b></span>`;
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${q.tu}</title></head>
<body style="margin:0;padding:0;background:#eef2f7">
<div style="display:none;max-height:0;overflow:hidden">${q.tu}${d.matricula ? ` del ${esc(d.matricula)}` : ''}, en PDF.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef2f7" style="background:#eef2f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
<tr><td bgcolor="#ffffff" style="padding:22px 28px 22px ${d.conLogo ? 20 : 28}px;border-bottom:4px solid ${AZUL}">${logo}</td></tr>
<tr><td style="padding:28px 28px 8px">
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:${AZUL}">${q.tu}</h1>
<p style="margin:0 0 18px;font-size:16px;line-height:1.55;color:#334155">${c ? `Se ha enviado ${esc(como(c))}. Va <b style="color:#0f2a44">adjunta en PDF</b>.</p>` : `Hola: te enviamos ${q.el} de ${d.matricula ? 'tu vehículo' : 'tu vehículo.'}${d.matricula ? ` <b style="color:#0f2a44">${esc(d.matricula)}</b>.` : ''} ${q.lo} tienes <b style="color:#0f2a44">${q.adjunta} en PDF</b> en este correo.</p>`}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;overflow:hidden">
<tr><td colspan="2" bgcolor="#eef3fb" style="padding:9px 16px;background:#eef3fb;font-size:12px;font-weight:bold;letter-spacing:.05em;color:${AZUL}">${q.datos}</td></tr>
${fila(q.fila, d.orden)}${d.matricula ? fila('Matrícula', d.matricula) : ''}${c ? (c.cliente ? fila('Cliente', c.cliente) : '') + (c.por ? fila('Enviada por', c.por) : '') + fila('Fecha', c.cuando) : ''}
</table>
<p style="margin:20px 0 0;font-size:15px;line-height:1.55;color:#334155">${q.duda}</p>
</td></tr>
${c ? '' : `<tr><td style="padding:14px 28px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${d.enlace ? `<td bgcolor="${AZUL}" style="background:${AZUL};border-radius:8px"><a href="${esc(d.enlace)}" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${d.tipo === 'PRESUPUESTO' ? 'Ver mi presupuesto' : d.tipo === 'RECEPCION' ? 'Ver mi hoja' : 'Ver mi orden'}</a></td></tr><tr><td style="padding-top:14px;font-size:15px;color:#334155">Teléfono: <a href="tel:+34925826518" style="color:${AZUL};font-weight:bold;text-decoration:none">925 82 65 18</a></td>` : `<td bgcolor="${AZUL}" style="background:${AZUL};border-radius:8px"><a href="tel:+34925826518" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">Llamar al 925 82 65 18</a></td>`}</tr></table></td></tr>`}
<tr><td bgcolor="#f8fafc" style="padding:18px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12.5px;line-height:1.6;color:#64748b">
<b style="color:#0f2a44">Talleres MALU, S.L.U.</b><br>C/ Marconi, 393 · Pol. Ind. Torrehierro · 45600 Talavera de la Reina (Toledo)<br>Servicio Oficial Thermo King · Centro Técnico de Tacógrafos · Electricidad V.I. · Aire acondicionado<br><a href="https://talleresmalu.es" style="color:${AZUL};font-weight:bold;text-decoration:none">talleresmalu.es</a>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
