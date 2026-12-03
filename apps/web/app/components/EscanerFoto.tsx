'use client';

import { useState } from "react";
import { Button, I, Sheet } from "./ds";
import { escanear, type Escaneo } from "../core/escaner";

export type FotoLista = {
  /** La hoja recortada y sin sombras. */
  url: string;
  recortada: boolean;
  soltar: () => void;
};

/** Pasa cada foto por el escáner. Si ha salido mal, lo dice en el momento y deja repetirla. */
export function useEscaner(repetir: () => void) {
  const [duda, setDuda] = useState<{ esc: Escaneo; seguir: (leer: boolean) => void } | null>(null);

  async function preparar(foto: Blob, entera = false): Promise<FotoLista | null> {
    const esc = await escanear(foto, entera).catch(() => null);
    // Si el escáner no puede, se usa la foto tal cual
    const url = esc?.url ?? URL.createObjectURL(foto);
    const soltar = () => URL.revokeObjectURL(url);
    if (esc?.avisos.length) {
      const leer = await new Promise<boolean>((seguir) => setDuda({ esc, seguir }));
      setDuda(null);
      if (!leer) { soltar(); return null; }
    }
    return { url, recortada: esc?.recortada ?? false, soltar };
  }

  const dialogo = (
    <Sheet open={!!duda} title="Mejor repetir la foto" onClose={() => duda?.seguir(false)}>
      {duda && (
        <>
          <ul className="space-y-2">
            {duda.esc.avisos.map((a) => (
              <li key={a} className="flex items-start gap-2 text-[17px] font-semibold text-amber-900"><I name="alert" className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />{a}</li>
            ))}
          </ul>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={duda.esc.url} alt="Foto que acabas de hacer" className="mx-auto mt-4 max-h-[42vh] rounded-xl border border-slate-200" />
          <div className="mt-4 grid gap-2">
            <Button full size="lg" icon="camera" onClick={() => { repetir(); duda.seguir(false); }}>Repetir la foto</Button>
            <Button full kind="outline" onClick={() => duda.seguir(true)}>Leerla igualmente</Button>
          </div>
        </>
      )}
    </Sheet>
  );

  return { preparar, dialogo };
}
