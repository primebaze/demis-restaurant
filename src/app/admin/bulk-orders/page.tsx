"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Settings2, StickyNote } from "lucide-react";
import { OwnLayout, PageHead, GlassStats, Sheet, SheetTitle, Empty, btn, table, tableWrap } from "@/components/admin/ui";
import { BRANCH_NAMES, PayTag, StatusTag, Switch, gseg, gsegBtn, longDay, money, windowLabel } from "./common";

type Day = { date: string; label: string; count: number; closed: boolean };
type Row = {
  id: string; code: string; source: string; status: string; paymentStatus: string; fulfilment: string; branch: string; windowStart: string; windowEnd: string;
  name: string; phone: string; postcode: string; totalPence: number; packages: string; notes: string;
};
type Data = {
  open: boolean; date: string; days: Day[];
  stats: { orders: number; packages: number; valuePence: number; paidPence: number; onTheDayPence: number; awaitingPence: number };
  kitchen: { name: string; amount: string }[];
  orders: Row[];
};

export default function BulkOrdersAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [savingOpen, setSavingOpen] = useState(false);

  const load = useCallback(async (d: string) => {
    setError("");
    const res = await fetch(`/api/admin/bulk-orders${d ? `?date=${d}` : ""}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error || "Couldn't load the orders. If this is the first time, run npx prisma db push.");
    setData(body);
    if (!d) setDate(body.date);
  }, []);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("date") || "";
    setDate(fromUrl);
    load(fromUrl);
  }, [load]);

  const pick = (d: string) => {
    setDate(d);
    window.history.replaceState(null, "", `?date=${d}`);
    load(d);
  };

  async function toggleOpen(v: boolean) {
    setSavingOpen(true);
    const cur = await fetch("/api/admin/bulk-orders/settings").then((r) => r.json());
    await fetch("/api/admin/bulk-orders/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...cur.settings, open: v }) });
    setSavingOpen(false);
    load(date);
  }

  const live = data?.orders.filter((o) => !["cancelled", "expired"].includes(o.status)) || [];
  const cancelled = data?.orders.filter((o) => o.status === "cancelled") || [];

  return (
    <OwnLayout>
      <PageHead
        title="Christmas bulk orders"
        subtitle="Party packages, delivered or collected · orders from the website and by phone"
        actions={
          <>
            <div className={`${gseg} gap-3 pl-[18px] pr-2 text-[15px] font-light text-white`} title="When off, the website still shows the packages but says orders are closed. Phone orders still work.">
              <span>Orders {data ? (data.open ? "on" : "off") : "…"}</span>
              <Switch glass on={!!data?.open} onChange={toggleOpen} disabled={!data || savingOpen} label="Website orders" />
            </div>
            <Link href="/admin/bulk-orders/settings" className={btn.glass}>
              <Settings2 className="h-[18px] w-[18px]" strokeWidth={1.5} /> Packages and settings
            </Link>
            <Link href="/admin/bulk-orders/new" className={btn.primary}>
              <Plus className="h-[18px] w-[18px]" strokeWidth={1.75} /> New phone order
            </Link>
          </>
        }
      />

      {error && <p className="mb-4 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}
      {data && !data.open && (
        <p className="mb-4 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="status">
          <span className="font-medium">Website orders are off.</span> The page shows the packages but says orders are closed. Phone orders still work.
        </p>
      )}

      {data && (
        <div className={`${gseg} mb-4 h-auto max-w-full flex-wrap`} role="group" aria-label="Choose a day">
          {data.days.map((d) => (
            <button
              key={d.date}
              onClick={() => pick(d.date)}
              aria-pressed={date === d.date}
              className={`${gsegBtn} ${date === d.date ? "bg-sand-50 font-normal text-stone-900" : "text-white hover:bg-white/10"} ${d.closed ? "line-through opacity-70" : ""}`}
              title={d.closed ? "Closed for orders on the website" : undefined}
            >
              {d.label.replace(/ \w+$/, "")}
              {d.count > 0 && <span className={date === d.date ? "text-stone-500" : "text-white/70"}>&middot; {d.count}</span>}
            </button>
          ))}
        </div>
      )}

      {data && (
        <GlassStats
          items={[
            { label: "Orders", value: data.stats.orders },
            { label: "Packages", value: data.stats.packages },
            { label: "Order value", value: money(data.stats.valuePence) },
            { label: "Paid", value: money(data.stats.paidPence) },
            { label: "To take on the day", value: money(data.stats.onTheDayPence) },
            { label: "Awaiting payment", value: money(data.stats.awaitingPence) },
          ]}
        />
      )}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <Sheet label="Orders" className="min-w-0 pt-[18px]">
          <div className="px-[18px]"><SheetTitle>{date ? longDay(date) : "Orders"}</SheetTitle></div>
          {!data ? (
            <Empty>Loading…</Empty>
          ) : !data.orders.length ? (
            <Empty>No orders for this day yet.</Empty>
          ) : (
            <>
              <div className={`${tableWrap} mt-2 hidden px-2 pb-2 md:block`}>
                <table className={`${table} [&_td]:px-2.5 [&_th]:px-2.5`}>
                  <thead>
                    <tr><th>Time</th><th>Customer</th><th>Packages</th><th>Where</th><th>Total</th><th>Payment</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {[...live, ...cancelled].map((o) => (
                      <tr key={o.id} className={`cursor-pointer hover:bg-sand-100 ${o.status === "cancelled" ? "opacity-60" : ""}`} onClick={() => (window.location.href = `/admin/bulk-orders/${o.id}`)}>
                        <td className="whitespace-nowrap">{windowLabel(o.windowStart, o.windowEnd)}</td>
                        <td>
                          <Link href={`/admin/bulk-orders/${o.id}`} className="text-stone-900 hover:underline" onClick={(e) => e.stopPropagation()}>{o.name}</Link>
                          <div className="text-xs text-stone-500">{o.code} &middot; {o.source === "phone" ? "Phone" : "Website"}</div>
                        </td>
                        <td className="max-w-[240px]">
                          {o.packages}
                          {o.notes && <div className="mt-0.5 flex items-start gap-1 text-xs text-ember-700"><StickyNote className="mt-px h-3 w-3 shrink-0" strokeWidth={1.5} />{o.notes}</div>}
                        </td>
                        <td className="whitespace-nowrap">{o.fulfilment === "delivery" ? `Delivery ${o.postcode.split(" ")[0]}` : `Pick up, ${BRANCH_NAMES[o.branch] || o.branch}`}</td>
                        <td className="whitespace-nowrap">{money(o.totalPence)}</td>
                        <td><PayTag status={o.paymentStatus} /></td>
                        <td><StatusTag status={o.status} fulfilment={o.fulfilment} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="mt-3 space-y-2 px-3 pb-3 md:hidden">
                {[...live, ...cancelled].map((o) => (
                  <li key={o.id}>
                    <Link href={`/admin/bulk-orders/${o.id}`} className={`block rounded-[18px] bg-sand-100 px-4 py-3 ${o.status === "cancelled" ? "opacity-60" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[15px] text-stone-900">{o.name}</span>
                        <span className="text-sm">{money(o.totalPence)}</span>
                      </div>
                      <div className="mt-1 text-xs text-stone-600">{windowLabel(o.windowStart, o.windowEnd)} &middot; {o.fulfilment === "delivery" ? `Delivery ${o.postcode.split(" ")[0]}` : `Pick up, ${BRANCH_NAMES[o.branch] || o.branch}`}</div>
                      <div className="mt-1 text-xs text-stone-600">{o.packages}</div>
                      <div className="mt-2 flex gap-1.5"><PayTag status={o.paymentStatus} /><StatusTag status={o.status} fulfilment={o.fulfilment} /></div>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Sheet>

        <Sheet label="Kitchen list" className="p-[18px] lg:sticky lg:top-24">
          <SheetTitle>Kitchen list</SheetTitle>
          <p className="mt-1 text-[13px] font-light text-stone-500">Everything to cook {date ? `for ${longDay(date).replace(/^\w+ /, "")}` : ""}, all orders added up. Cancelled orders are left out.</p>
          {data && data.kitchen.length ? (
            <ul className="mt-3 divide-y divide-sand-200">
              {data.kitchen.map((k) => (
                <li key={k.name + k.amount} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="text-stone-700">{k.name}</span>
                  <span className="font-medium text-stone-900">{k.amount}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm font-light text-stone-500">Nothing to cook yet.</p>
          )}
          {data && data.kitchen.length > 0 && (
            <button onClick={() => window.print()} className={`${btn.light} mt-4`}>Print the kitchen list</button>
          )}
        </Sheet>
      </div>
    </OwnLayout>
  );
}
