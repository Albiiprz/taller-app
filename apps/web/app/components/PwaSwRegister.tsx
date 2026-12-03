'use client';

import { useEffect } from "react";

export function PwaSwRegister() {
  useEffect(() => {
    // En el móvil del cliente que abre su hoja no se instala nada.
    if (!("serviceWorker" in navigator) || window.location.pathname.startsWith("/h/")) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);

  return null;
}

