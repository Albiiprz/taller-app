'use client';

import { Empty, LinkRow, PageHeader, Shell } from "../components/ds";
import { useSession } from "../components/useSession";

export default function AdministracionPage() {
  const { hasRole } = useSession();
  const isAdmin = hasRole("Administración");

  return (
    <Shell>
      <PageHeader title="Administración" />
      {isAdmin ? (
        <div>
          <LinkRow icon="user" label="Usuarios" href="/ajustes/usuarios" />
          <LinkRow icon="download" label="Exportar datos" href="/exportar" />
          <LinkRow icon="user" label="Quién está ahora" href="/fichaje/equipo" />
          <LinkRow icon="clock" label="Zona de fichaje" href="/ajustes/fichaje" />
          <LinkRow icon="clock" label="Fichaje · correcciones" href="/fichaje/correcciones" />
          <LinkRow icon="history" label="Fichaje · historial (cuándo y dónde)" href="/fichaje/historial" />
          <LinkRow icon="sign" label="Fichaje · firmas de cada mes" href="/fichaje/firmas" />
        </div>
      ) : (
        <Empty>Solo Administración puede entrar aquí.</Empty>
      )}
    </Shell>
  );
}
