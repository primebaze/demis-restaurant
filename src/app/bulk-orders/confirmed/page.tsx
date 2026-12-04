import type { Metadata } from "next";
import Link from "next/link";
import { timingSafeEqual } from "node:crypto";
import { Check } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { syncPaymentFromStripe } from "@/lib/bulk-orders-sync";
import { BULK_BRANCHES, isBulkBranch, money, shortDay, windowLabel, type OrderLine } from "@/lib/bulk-orders";
import { googleCalendarUrl, londonToUtc } from "@/lib/ics";
import { ClearBasket, RefreshSoon } from "./client";

export const metadata: Metadata = { title: "Order confirmed | Christmas Bulk Orders", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const btn = "inline-flex h-[52px] flex-1 items-center justify-center rounded-full text-base font-semibold transition";

export default async function ConfirmedPage(
  props: { searchParams: Promise<{ code?: string; t?: string; payerror?: string }> }
) {
  const searchParams = await props.searchParams;
  const code = String(searchParams.code || "");
  const token = String(searchParams.t || "");
  let order = code ? await prisma.bulkOrder.findUnique({ where: { code } }) : null;
  if (!order || !token || !sameToken(token, order.viewToken)) {
    return (
      <Shell>
        <h1 className="text-[32px] font-semibold tracking-[-0.025em] md:text-[44px]">Order not found</h1>
        <p className="mt-2 text-stone-300">Please check the link in your email, or call us on 020 3904 6977.</p>
      </Shell>
    );
  }
  if (order.paymentStatus !== "paid") {
    await syncPaymentFromStripe(order.id).catch((e) => console.error("[Bulk orders] sync failed", e));
    order = (await prisma.bulkOrder.findUnique({ where: { id: order.id } }))!;
  }

  const lines = order.items as unknown as OrderLine[];
  const site = isBulkBranch(order.branch) ? BULK_BRANCHES[order.branch] : BULK_BRANCHES.cricklewood;
  const paid = order.paymentStatus === "paid";
  const onTheDay = order.paymentStatus === "on_the_day";
  const first = order.name.split(" ")[0];
  const cal = googleCalendarUrl({
    uid: `bulk-${order.id}`,
    start: londonToUtc(order.date, order.windowStart),
    end: londonToUtc(order.date, order.windowEnd),
    summary: order.fulfilment === "delivery" ? "Demi's Christmas order delivery" : `Collect your Demi's Christmas order (${site.name})`,
    description: `Order ${order.code}`,
    location: order.fulfilment === "delivery" ? `${order.address}, ${order.postcode}` : site.address,
  });

  if (order.status === "cancelled") {
    return (
      <Shell>
        <h1 className="text-[32px] font-semibold tracking-[-0.025em] md:text-[44px]">Order cancelled</h1>
        <p className="mt-2 text-stone-300">Order {order.code} was cancelled. Questions? Call {site.phone}.</p>
      </Shell>
    );
  }

  if (!paid && !onTheDay) {
    // Back from Stripe before the payment is confirmed (or the guest left the payment page).
    const pending = order.source === "web" && order.status === "pending_payment";
    return (
      <Shell>
        {pending && <RefreshSoon />}
        <h1 className="text-[32px] font-semibold tracking-[-0.025em] md:text-[44px]">{pending ? "Confirming your payment" : "Not paid yet"}</h1>
        <p className="mt-2 text-stone-300">
          {pending
            ? "This takes a few seconds. This page updates by itself."
            : searchParams.payerror
            ? "We couldn't open the payment page just now. Please try the link again in a moment."
            : `Order ${order.code} isn't paid yet.`}
        </p>
        {order.source === "phone" && (
          <a href={`/bulk-orders/pay/${encodeURIComponent(order.code)}?t=${encodeURIComponent(order.viewToken)}`} className={`${btn} mt-6 w-full bg-gold-300 text-ink-900 hover:bg-gold-400`}>
            Pay {money(order.totalPence)}
          </a>
        )}
        {order.source === "web" && !pending && (
          <Link href="/bulk-orders/checkout" className={`${btn} mt-6 w-full bg-gold-300 text-ink-900 hover:bg-gold-400`}>Back to checkout</Link>
        )}
      </Shell>
    );
  }

  return (
    <Shell>
      <ClearBasket />
      <span aria-hidden className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-gold-300 text-ink-900">
        <Check className="h-6 w-6" strokeWidth={2.4} />
      </span>
      <h1 className="mt-[18px] text-[32px] font-semibold tracking-[-0.025em] md:text-[44px]">Order confirmed</h1>
      <p className="mt-2 text-stone-300">
        Thank you, {first}. {order.email ? "A confirmation is on its way to your email." : ""}
        {onTheDay ? ` Please pay ${money(order.totalPence)} ${order.fulfilment === "delivery" ? "when it's delivered" : "when you collect"}.` : ""}
      </p>

      <section aria-label="Your order" className="mt-7 rounded-[20px] bg-ink-800 p-6">
        <div className="flex items-baseline justify-between"><span className="text-sm text-stone-400">Order</span><span className="font-bold">{order.code}</span></div>
        <div className="my-4 border-t border-white/[0.06]" />
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5 text-sm">
          <dt className="text-stone-400">When</dt>
          <dd className="text-right">{shortDay(order.date)}, {windowLabel(order.windowStart, order.windowEnd)}</dd>
          <dt className="text-stone-400">{order.fulfilment === "delivery" ? "Delivery to" : "Pick up from"}</dt>
          <dd className="text-right">{order.fulfilment === "delivery" ? `${order.address}, ${order.postcode}` : `${site.name}, ${site.address}`}</dd>
          {lines.map((l) => (
            <div key={l.packageId} className="contents">
              <dt className="text-stone-400">{l.name} &times; {l.qty}</dt>
              <dd className="text-right">{money(l.pricePence * l.qty)}</dd>
            </div>
          ))}
          <dt className="text-stone-400">{order.fulfilment === "delivery" ? "Delivery" : "Pick up"}</dt>
          <dd className="text-right">{order.deliveryPence ? money(order.deliveryPence) : "Free"}</dd>
        </dl>
        <div className="my-4 border-t border-white/[0.06]" />
        <div className="flex items-baseline justify-between"><span className="font-bold">{paid ? "Paid" : "To pay on the day"}</span><span className="text-xl font-bold">{money(order.totalPence)}</span></div>
      </section>

      <div className="mt-5 flex gap-2.5">
        <a href={cal} target="_blank" rel="noopener" className={`${btn} bg-gold-300 text-ink-900 hover:bg-gold-400`}>Add to calendar</a>
        <Link href="/bulk-orders" className={`${btn} bg-ink-700 text-white hover:bg-ink-600`}>Order more</Link>
      </div>
      <p className="mt-6 text-sm text-stone-400">Need to change something? Call {site.phone} at least 24 hours before and quote {order.code}.</p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="pb-16">
      <header className="px-6 pt-6 text-center">
        <Link href="/" aria-label="Demi's home" className="inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Demi's Nigerian Restaurant" className="mx-auto h-7 w-auto" />
        </Link>
      </header>
      <main className="mx-auto max-w-[560px] px-6 pt-10">{children}</main>
    </div>
  );
}
