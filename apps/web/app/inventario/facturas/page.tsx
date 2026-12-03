'use client';

import AlmacenTabs from "../../components/AlmacenTabs";
import { Empty, PageHeader, Shell } from "../../components/ds";

export default function FacturasPage() {
  return (
    <Shell wide>
      <PageHeader title="Almacén" />
      <AlmacenTabs />
      <Empty>Aquí irán las facturas. Todavía no se pueden añadir.</Empty>
    </Shell>
  );
}
