"use client";

import Image from "next/image";
import { Panel, QtyPill, goldBtn, money, type ShopPackage } from "./shared";

/** The basket: slides up on phones, opens from the right on larger screens. */
export function BasketPanel({
  open, onClose, lines, subtotal, setQty, checkoutHref, onCheckout,
}: {
  open: boolean;
  onClose: () => void;
  lines: (ShopPackage & { qty: number })[];
  subtotal: number;
  setQty: (id: string, qty: number) => void;
  checkoutHref?: string;
  onCheckout?: () => void;
}) {
  return (
    <Panel open={open} onClose={onClose} title="Your order" side>
      {lines.length === 0 ? (
        <p className="py-10 text-center text-stone-400">Your order is empty.</p>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {lines.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-3.5">
              <span className="relative h-12 w-16 shrink-0 overflow-hidden rounded-[10px] bg-ink-700">
                {l.photo && <Image src={l.photo} alt="" fill sizes="64px" className="object-contain" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-white">{l.name}</span>
                <span className="block text-sm text-stone-400">{money(l.pricePence)}</span>
              </span>
              <QtyPill name={l.name} qty={l.qty} onChange={(n) => setQty(l.id, n)} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto pt-2">
        <div className="flex items-baseline justify-between border-t border-white/[0.06] pt-3.5">
          <span className="text-stone-300">Subtotal</span>
          <span className="text-lg font-bold">{money(subtotal)}</span>
        </div>
        {checkoutHref ? (
          <a href={checkoutHref} aria-disabled={lines.length === 0} className={`${goldBtn} mt-4 ${lines.length === 0 ? "pointer-events-none opacity-60" : ""}`}>
            Go to checkout
          </a>
        ) : (
          <button type="button" onClick={onCheckout} disabled={lines.length === 0} className={`${goldBtn} mt-4`}>
            Done
          </button>
        )}
      </div>
    </Panel>
  );
}
