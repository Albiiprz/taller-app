import { redirect } from "next/navigation";

// El tablero de Taller se ha quitado: los coches se mueven desde «Hoy» (arrastrando o con su botón).
export default function TallerPage() {
  redirect("/inicio");
}
