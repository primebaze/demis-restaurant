"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";

export type Clash = { kind: string; ref: string; name: string; time: string; partySize: number; where: string; href: string };

/**
 * Date clash check for admin booking forms: as the day, phone and email are filled in,
 * looks for anything this guest already has on that day and shows it.
 * Saving should wait for `ok` (no clash, or admin ticked "book anyway").
 * Pass `allowClash` to the API so the server lets it through.
 */
export function useClash({ date, phone, email, exclude }: { date: string; phone: string; email: string; exclude?: string }) {
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [allow, setAllow] = useState(false);

  useEffect(() => {
    const p = phone.replace(/\D/g, "");
    const e = email.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (p.length < 7 && !e.includes("@"))) {
      setClashes([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      fetch("/api/admin/clash", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, phone, email: e, exclude }) })
        .then((r) => r.json())
        .then((d) => {
          if (!live) return;
          setClashes(d.clashes || []);
          setAllow(false);
        })
        .catch(() => {});
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [date, phone, email, exclude]);

  const ok = clashes.length === 0 || allow;

  /** Server said no (409): show what it found. */
  const fromServer = (list: Clash[] | undefined) => {
    if (list?.length) {
      setClashes(list);
      setAllow(false);
    }
  };

  const box = clashes.length ? (
    <div role="alert" className="rounded-[16px] border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-stone-900">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
        Already booked on this day
      </p>
      <ul className="mt-2 space-y-1.5">
        {clashes.map((c, i) => (
          <li key={i} className="text-[13px] text-stone-700">
            <a href={c.href} target="_blank" rel="noopener" className="text-stone-900 underline underline-offset-2">{c.kind}</a>
            {c.ref && <> · {c.ref}</>} · {c.name}
            {c.time && <> · {c.time}</>}
            {c.partySize > 0 && <> · {c.partySize} {c.partySize === 1 ? "guest" : "guests"}</>}
            {c.where && <> · {c.where}</>}
          </li>
        ))}
      </ul>
      <label className="mt-2.5 flex items-center gap-2 text-[13px] text-stone-800">
        <input type="checkbox" checked={allow} onChange={(ev) => setAllow(ev.target.checked)} className="h-4 w-4 accent-stone-900" />
        It&rsquo;s not a mistake, book this as well
      </label>
    </div>
  ) : null;

  return { clashes, ok, allowClash: allow, box, fromServer };
}
