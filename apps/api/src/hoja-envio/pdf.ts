import type { Browser } from 'puppeteer-core';

// El PDF se hace con la misma hoja que se ve e imprime en la app, en un navegador dentro del servidor.
const WEB = () =>
  (process.env.WEB_INTERNAL_URL || 'http://taller_web:3000').replace(/\/$/, '');
const CHROMIUM = () => process.env.CHROMIUM_PATH || '/usr/bin/chromium';

let cola: Promise<unknown> = Promise.resolve();

export type Hoja = { pdf: Buffer; imagen: Buffer };

/** Una detrás de otra: cada hoja abre un navegador y no conviene abrir varios a la vez. */
export function hojaEnPdf(
  orden: number,
  token: string,
  pagina: 'hoja' | 'presupuesto' = 'hoja',
): Promise<Hoja> {
  const trabajo = cola.then(
    () => hacer(orden, token, pagina),
    () => hacer(orden, token, pagina),
  );
  cola = trabajo.catch(() => undefined);
  return trabajo;
}

async function hacer(
  orden: number,
  token: string,
  pagina: string,
): Promise<Hoja> {
  const puppeteer = await import('puppeteer-core');
  let navegador: Browser | null = null;
  try {
    navegador = await puppeteer.launch({
      executablePath: CHROMIUM(),
      headless: true,
      timeout: 20_000,
      args: [
        '--no-sandbox', // el contenedor ya va como único usuario y solo abre nuestra propia hoja
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--font-render-hinting=none',
      ],
    });
    const page = await navegador.newPage();
    page.setDefaultTimeout(25_000);
    await page.setViewport({ width: 860, height: 1200, deviceScaleFactor: 2 });
    await page.emulateTimezone('Europe/Madrid');
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'es-ES' });
    const web = new URL(WEB()).origin;
    // Solo nuestra web: nada de fuera.
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const u = r.url();
      if (
        u.startsWith(`${web}/`) ||
        u.startsWith('data:') ||
        u.startsWith('blob:')
      )
        void r.continue();
      else void r.abort();
    });
    await page.evaluateOnNewDocument(
      `try { localStorage.setItem('taller_access_token_v1', ${JSON.stringify(token)}); } catch (e) {}`,
    );
    await page.goto(`${web}/ordenes/${orden}/${pagina}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('article.oi, article.hoja');
    await page.evaluate(
      `Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete ? null : new Promise((ok) => { i.onload = i.onerror = ok; }))]).then(() => null)`,
    );
    // La imagen de la hoja (para verla en el móvil o pegarla en un chat), sin botones ni avisos.
    await page.addStyleTag({
      content:
        '.hoja-toolbar, body > aside, [role="dialog"] { display: none !important } article { box-shadow: none !important }',
    });
    const articulo = await page.$('.oi-paginas, article.oi, article.hoja');
    const imagen = await articulo!.screenshot({ type: 'jpeg', quality: 85 });
    const pdf = await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
    });
    return { pdf: Buffer.from(pdf), imagen: Buffer.from(imagen) };
  } finally {
    await navegador?.close().catch(() => undefined);
  }
}
