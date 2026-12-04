"use client";

import { usePathname } from "next/navigation";
import { Footer } from "@/components/Footer";
import { FloatingMenu } from "@/components/FloatingMenu";

const ADMIN_PREFIXES = ["/admin", "/blog/admin", "/checkin", "/door", "/shoot-plans/", "/meet"];
// Checkout keeps its own Pay bar at the bottom of the screen, so the floating Menu button stays out of the way there.
const NO_MENU = ["/bulk-orders/checkout", "/bulk-orders/confirmed"];

export function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdmin = ADMIN_PREFIXES.some((p) => pathname.startsWith(p));

  return (
    <>
      <main>{children}</main>
      {!isAdmin && <Footer />}
      {!isAdmin && !NO_MENU.some((p) => pathname.startsWith(p)) && <FloatingMenu />}
    </>
  );
}
