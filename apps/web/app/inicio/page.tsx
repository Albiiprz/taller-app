'use client';

import MobileNav from "../components/MobileNav";
import TodayBoard from "../components/TodayBoard";

export default function HoyPage() {
  return (
    <main className="min-h-screen app-bg mobile-nav-safe module-office">
      <TodayBoard mode="oficina" />
      <MobileNav />
    </main>
  );
}
