"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { clearBasket } from "../shared";

/** Empties the basket once the order is confirmed. */
export function ClearBasket() {
  useEffect(() => {
    clearBasket();
  }, []);
  return null;
}

/** Re-checks the payment every few seconds while Stripe confirms it. */
export function RefreshSoon() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      router.refresh();
      if (n >= 20) clearInterval(id);
    }, 3000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}
