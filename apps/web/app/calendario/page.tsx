import { redirect } from "next/navigation";

// Pantalla retirada en la versión sencilla: el día a día está en «Hoy».
export default function RetiredPage() {
  redirect("/inicio");
}
