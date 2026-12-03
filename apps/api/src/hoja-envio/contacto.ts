/** Móvil para WhatsApp: «612 345 678», «+34 612…» → 612345678; de fuera, con «+» delante. '' si no es un móvil. */
export function movilLimpio(v: string | null | undefined): string {
  const t = (v ?? '').trim();
  const d = t.replace(/\D/g, '').replace(/^00/, '');
  const es = d.replace(/^34(?=\d{9}$)/, '');
  if (/^[67]\d{8}$/.test(es)) return es;
  if (
    /^(\+|00)/.test(t) &&
    !d.startsWith('34') &&
    d.length >= 8 &&
    d.length <= 15
  )
    return `+${d}`;
  return '';
}

/** El número como lo pide WhatsApp: con prefijo y sin «+». */
export const numeroWhatsapp = (movil: string) =>
  movil.startsWith('+') ? movil.slice(1) : `34${movil}`;

export const emailLimpio = (v: string | null | undefined): string => {
  const t = (v ?? '').trim().toLowerCase();
  return /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[a-z]{2,}$/.test(t) &&
    t.length <= 200
    ? t
    : '';
};

/** En la ficha puede haber varios correos juntos: vale el primero que sea correcto. */
export const primerEmail = (v: string | null | undefined): string =>
  (v ?? '')
    .split(/[\s,;]+/)
    .map(emailLimpio)
    .find(Boolean) ?? '';
