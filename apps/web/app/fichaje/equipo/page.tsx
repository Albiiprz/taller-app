'use client';

import { PageHeader, Shell } from "../../components/ds";
import { QuienEstaLista } from "../../components/QuienEstaLista";

/** Quién está trabajando, en pausa o fuera ahora mismo (oficina y Administración). */
export default function QuienEstaPage() {
  return (
    <Shell back="/fichaje">
      <PageHeader title="Quién está" />
      <QuienEstaLista />
    </Shell>
  );
}
