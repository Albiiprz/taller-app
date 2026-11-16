'use client';

import MobileNav from "../../components/MobileNav";
import TodayBoard from "../../components/TodayBoard";

export default function MisTrabajosPage() {
  return (
    <main className="min-h-screen app-bg mobile-nav-safe module-tech">
      <TodayBoard mode="taller" />
      <MobileNav />
    </main>
  );
}
