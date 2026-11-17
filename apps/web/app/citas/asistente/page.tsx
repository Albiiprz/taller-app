import { redirect } from "next/navigation";

// El asistente por pasos se ha quitado: las citas se crean en «Nueva cita» (también por voz desde el Calendario).
export default function AsistentePage() {
  redirect("/citas/nueva");
}
