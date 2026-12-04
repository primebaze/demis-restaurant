"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from "lucide-react";
import { OwnLayout, PageHead, Sheet, SheetTitle, Tag, btn, field, fieldArea, DateField } from "@/components/admin/ui";
import { Switch, money, shortDay } from "../common";

type Pkg = { id: string; name: string; serves: string; pricePence: number; items: string; photo: string; active: boolean; sortOrder: number };
type Win = { start: string; end: string; max: number | null };
type Settings = {
  open: boolean; firstDay: string; lastDay: string; closedDays: string[]; noticeHours: number; windows: Win[];
  delivery: { on: boolean; baseFeePence: number; baseMiles: number; perHalfMilePence: number; freeOverPence: number | null };
  area: { mode: "london" | "list"; include: string[]; exclude: string[] };
  collection: { cricklewood: boolean; streatham: boolean };
  notifyEmails: string[];
};

const lab = "flex flex-col gap-1.5 text-sm text-stone-600";
const pounds = (p: number | null) => (p === null ? "" : (p / 100).toFixed(p % 100 ? 2 : 0));
const toPence = (v: string) => (v.trim() === "" ? null : Math.round(Number(v.replace(/[£,\s]/g, "")) * 100));

function daysBetween(a: string, b: string): string[] {
  const out: string[] = [];
  const [y, m, d] = a.split("-").map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  for (let i = 0; i < 120; i++) {
    const iso = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, "0")}-${String(cur.getUTCDate()).padStart(2, "0")}`;
    if (iso > b) break;
    out.push(iso);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export default function BulkSettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [defaultEmail, setDefaultEmail] = useState("");
  const [fee, setFee] = useState({ base: "", miles: "", half: "", free: "" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const b = await fetch("/api/admin/bulk-orders/settings").then((r) => r.json()).catch(() => null);
    if (!b?.settings) return setError("Couldn't load the settings. If this is the first time, run npx prisma db push.");
    setS(b.settings);
    setPkgs(b.packages);
    setPhotos(b.photos);
    setDefaultEmail(b.defaultAlertEmail);
    setFee({ base: pounds(b.settings.delivery.baseFeePence), miles: String(b.settings.delivery.baseMiles), half: pounds(b.settings.delivery.perHalfMilePence), free: pounds(b.settings.delivery.freeOverPence) });
  }, []);
  useEffect(() => { load(); }, [load]);

  async function saveSettings(next?: Settings) {
    const body = next || s;
    if (!body) return;
    setSaving(true);
    setError("");
    const payload = {
      ...body,
      delivery: { ...body.delivery, baseFeePence: toPence(fee.base) ?? 0, baseMiles: Number(fee.miles) || 0, perHalfMilePence: toPence(fee.half) ?? 0, freeOverPence: toPence(fee.free) },
    };
    const res = await fetch("/api/admin/bulk-orders/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const b = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(b.error || "Couldn't save.");
    setS(b.settings);
    setFee({ base: pounds(b.settings.delivery.baseFeePence), miles: String(b.settings.delivery.baseMiles), half: pounds(b.settings.delivery.perHalfMilePence), free: pounds(b.settings.delivery.freeOverPence) });
    setMsg("Saved. The website shows the changes straight away.");
    setTimeout(() => setMsg(""), 4000);
  }

  async function savePkg(p: Pkg, patch: Record<string, unknown>) {
    setError("");
    const res = await fetch(`/api/admin/bulk-orders/packages/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setError(b.error || "Couldn't save the package."), false;
    setPkgs((all) => all.map((x) => (x.id === p.id ? b.package : x)));
    setMsg(`${b.package.name} saved.`);
    setTimeout(() => setMsg(""), 3000);
    return true;
  }

  async function addPkg() {
    const res = await fetch("/api/admin/bulk-orders/packages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "New package", serves: "4", price: "100", active: false }) });
    const b = await res.json().catch(() => ({}));
    if (res.ok) setPkgs((all) => [...all, b.package]);
  }

  async function move(i: number, dir: -1 | 1) {
    const next = [...pkgs];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setPkgs(next);
    await fetch("/api/admin/bulk-orders/packages", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: next.map((p) => p.id) }) });
  }

  async function remove(p: Pkg) {
    if (!window.confirm(`Delete ${p.name}?`)) return;
    const res = await fetch(`/api/admin/bulk-orders/packages/${p.id}`, { method: "DELETE" });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setError(b.error || "Couldn't delete.");
    setPkgs((all) => all.filter((x) => x.id !== p.id));
  }

  if (!s) return <OwnLayout><PageHead title="Packages and settings" />{error && <p className="rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}</OwnLayout>;

  const range = s.firstDay <= s.lastDay ? daysBetween(s.firstDay, s.lastDay) : [];
  const exampleMiles = 4;
  const ex = (() => {
    const base = toPence(fee.base) ?? 0;
    const half = toPence(fee.half) ?? 0;
    const extra = Math.max(0, exampleMiles - (Number(fee.miles) || 0));
    const n = Math.ceil(extra / 0.5);
    return { n, total: base + n * half, base, half };
  })();

  return (
    <OwnLayout>
      <Link href="/admin/bulk-orders" className="admin-on-photo mb-3 inline-flex items-center gap-1.5 text-sm font-light text-white/85 hover:text-white">
        <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.6} /> Christmas orders
      </Link>
      <PageHead
        title="Packages and settings"
        subtitle="Everything here shows on the website straight away. Orders already taken keep the price they were sold at."
        actions={<button onClick={() => saveSettings()} disabled={saving} className={btn.primary}>{saving ? "Saving…" : "Save changes"}</button>}
      />
      {msg && <p className="mb-3 rounded-[18px] bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{msg}</p>}
      {error && <p className="mb-3 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Sheet label="Taking orders online" className="flex items-center gap-3.5 p-[18px]">
            <div className="flex-1">
              <h2 className="font-outfit text-lg font-normal">Taking orders online</h2>
              <p className="mt-0.5 text-sm font-light text-stone-500">When off, the page still shows the packages but says &ldquo;Christmas bulk orders are closed. Call us on 020 3904 6977.&rdquo; Phone orders in admin still work.</p>
            </div>
            <Switch on={s.open} label="Taking orders online" onChange={(v) => { const next = { ...s, open: v }; setS(next); saveSettings(next); }} />
          </Sheet>

          <Sheet label="Packages" className="p-[18px]">
            <SheetTitle aside={<button onClick={addPkg} className={btn.light}><Plus className="h-4 w-4" strokeWidth={1.75} /> Add a package</button>}>Packages</SheetTitle>
            <div className="mt-3 flex flex-col gap-2.5">
              {pkgs.map((p, i) => <PackageCard key={p.id} p={p} photos={photos} first={i === 0} last={i === pkgs.length - 1} onMove={(d) => move(i, d)} onSave={(patch) => savePkg(p, patch)} onDelete={() => remove(p)} />)}
            </div>
            <p className="mt-2.5 text-xs text-stone-500">A package that has orders can be hidden but not deleted, so old orders keep their details.</p>
          </Sheet>

          <Sheet label="Days and times" className="p-[18px]">
            <SheetTitle>Days and times</SheetTitle>
            <div className="mt-3 grid gap-2.5 md:grid-cols-3">
              <div className={lab}>First day<DateField value={s.firstDay} onChange={(v) => setS({ ...s, firstDay: v })} ariaLabel="First day" /></div>
              <div className={lab}>Last day<DateField value={s.lastDay} onChange={(v) => setS({ ...s, lastDay: v })} ariaLabel="Last day" /></div>
              <label className={lab}>Notice needed (hours)<input className={field} inputMode="numeric" value={String(s.noticeHours)} onChange={(e) => setS({ ...s, noticeHours: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></label>
            </div>
            <p className="mb-1.5 mt-3.5 text-sm text-stone-600">Closed days in that range</p>
            <div className="flex flex-wrap gap-1.5">
              {range.map((d) => {
                const closed = s.closedDays.includes(d);
                return (
                  <button key={d} onClick={() => setS({ ...s, closedDays: closed ? s.closedDays.filter((x) => x !== d) : [...s.closedDays, d] })} aria-pressed={closed} className={closed ? btn.dark : btn.small}>
                    {shortDay(d).replace(/ \w+$/, "")}{closed ? " · closed" : ""}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-stone-500">Tap a day to close it for website orders.</p>

            <div className="mt-[18px] flex items-baseline gap-2.5">
              <p className="text-sm text-stone-600">Time windows</p>
              <button onClick={() => setS({ ...s, windows: [...s.windows, { start: "20:00", end: "22:00", max: null }] })} className={`${btn.small} ml-auto`}><Plus className="h-3.5 w-3.5" /> Add a window</button>
            </div>
            <div className="mt-2 overflow-hidden rounded-[16px] border border-sand-200">
              <div className="grid grid-cols-[1fr_1fr_1.4fr_auto] gap-2.5 bg-sand-100 px-3.5 py-2.5 text-xs text-stone-500"><span>From</span><span>To</span><span>Most orders in this window (blank = no limit)</span><span className="w-8" /></div>
              {s.windows.map((w, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1.4fr_auto] items-center gap-2.5 border-t border-sand-200 px-3.5 py-2">
                  <input type="time" step={900} className={field} value={w.start} onChange={(e) => setS({ ...s, windows: s.windows.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) })} aria-label="From" />
                  <input type="time" step={900} className={field} value={w.end} onChange={(e) => setS({ ...s, windows: s.windows.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) })} aria-label="To" />
                  <input inputMode="numeric" className={field} placeholder="No limit" value={w.max === null ? "" : String(w.max)} onChange={(e) => setS({ ...s, windows: s.windows.map((x, j) => (j === i ? { ...x, max: e.target.value.trim() === "" ? null : Number(e.target.value.replace(/\D/g, "")) } : x)) })} aria-label="Most orders" />
                  <button onClick={() => setS({ ...s, windows: s.windows.filter((_, j) => j !== i) })} disabled={s.windows.length <= 1} aria-label="Remove this window" className="flex h-8 w-8 items-center justify-center rounded-full text-red-700 hover:bg-red-50 disabled:opacity-30"><Trash2 className="h-4 w-4" strokeWidth={1.6} /></button>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">A full window shows as &ldquo;Full&rdquo; on the website. Staff can still add a phone order to it.</p>
          </Sheet>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Sheet label="Delivery" className="p-[18px]">
            <div className="flex items-center gap-3"><h2 className="flex-1 font-outfit text-xl font-normal">Delivery</h2><Switch on={s.delivery.on} label="Offer delivery" onChange={(v) => setS({ ...s, delivery: { ...s.delivery, on: v } })} /></div>
            <p className="mt-2 text-[13px] font-light text-stone-500">Charged like Uber: a base fee, then a charge for each extra half mile. Distance is the estimated driving distance from the nearest branch.</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <label className={lab}>Base fee (£)<input className={field} inputMode="decimal" value={fee.base} onChange={(e) => setFee({ ...fee, base: e.target.value })} /></label>
              <label className={lab}>Base fee covers (miles)<input className={field} inputMode="decimal" value={fee.miles} onChange={(e) => setFee({ ...fee, miles: e.target.value })} /></label>
              <label className={lab}>Each extra half mile (£)<input className={field} inputMode="decimal" value={fee.half} onChange={(e) => setFee({ ...fee, half: e.target.value })} /></label>
              <label className={lab}>Free delivery over (£)<input className={field} inputMode="decimal" placeholder="Optional" value={fee.free} onChange={(e) => setFee({ ...fee, free: e.target.value })} /></label>
            </div>
            <div className="mt-2.5 rounded-[12px] bg-sand-100 px-3 py-2.5 text-[13px] text-stone-600">
              Example: {exampleMiles} miles away = {money(ex.base)} + {ex.n} half miles &times; {money(ex.half)} = <strong className="font-medium text-stone-900">{money(ex.total)}</strong>
            </div>

            <p className="mb-1.5 mt-3.5 text-sm text-stone-600">Postcode areas we deliver to</p>
            <div role="radiogroup" aria-label="Delivery area" className="flex flex-col gap-1.5">
              {([["london", "All of Greater London", "Every London postcode, inner and outer boroughs"], ["list", "Only the areas I pick", "Type the areas or districts below"]] as const).map(([v, t, d]) => (
                <button key={v} role="radio" aria-checked={s.area.mode === v} onClick={() => setS({ ...s, area: { ...s.area, mode: v } })} className={`rounded-[12px] px-3 py-2.5 text-left ${s.area.mode === v ? "border border-transparent ring-[1.5px] ring-inset ring-stone-900" : "border border-sand-300"} bg-sand-50`}>
                  <span className="block text-sm text-stone-900">{t}</span><span className="block text-xs text-stone-500">{d}</span>
                </button>
              ))}
            </div>
            {s.area.mode === "list" && (
              <label className={`${lab} mt-2.5`}>Areas or districts we deliver to<input className={field} placeholder="e.g. NW, N, W, SE15" value={s.area.include.join(", ")} onChange={(e) => setS({ ...s, area: { ...s.area, include: e.target.value.split(/[,\s]+/).filter(Boolean) } })} /></label>
            )}
            <label className={`${lab} mt-2.5`}>Leave out these districts (optional)<input className={field} placeholder="e.g. RM14, EN9" value={s.area.exclude.join(", ")} onChange={(e) => setS({ ...s, area: { ...s.area, exclude: e.target.value.split(/[,\s]+/).filter(Boolean) } })} /></label>
            <p className="mt-1.5 text-xs text-stone-500">The website checks the postcode before payment, and again when the order is saved.</p>
          </Sheet>

          <Sheet label="Collection" className="p-[18px]">
            <SheetTitle>Pick up from restaurant</SheetTitle>
            <div className="mt-2.5 flex flex-col gap-2">
              {([["cricklewood", "Cricklewood", "89 Cricklewood Broadway, NW2 3JG"], ["streatham", "Streatham Hill", "67 Streatham Hill, SW2 4TX"]] as const).map(([k, n, a]) => (
                <label key={k} className="flex items-center gap-2.5 rounded-[12px] bg-sand-100 px-3 py-2.5">
                  <input type="checkbox" checked={s.collection[k]} onChange={(e) => setS({ ...s, collection: { ...s.collection, [k]: e.target.checked } })} className="h-[18px] w-[18px] accent-stone-900" />
                  <span className="flex-1 text-sm text-stone-900">{n}<span className="block text-xs text-stone-500">{a}</span></span>
                </label>
              ))}
            </div>
          </Sheet>

          <Sheet label="Admin emails for new orders" className="p-[18px]">
            <SheetTitle>Admin emails for new orders</SheetTitle>
            <label className={`${lab} mt-3`}>Send to (as many as you like, separated by commas)
              <textarea rows={2} className={fieldArea} placeholder={defaultEmail} value={s.notifyEmails.join(", ")} onChange={(e) => setS({ ...s, notifyEmails: e.target.value.split(/[,\s;]+/).filter(Boolean) })} />
            </label>
            <p className="mt-1.5 text-xs text-stone-500">An email goes out the moment a website order is paid, and when a phone order is saved. Empty = {defaultEmail}.</p>
          </Sheet>
          <button onClick={() => saveSettings()} disabled={saving} className={`${btn.dark} h-11 justify-center`}>{saving ? "Saving…" : "Save changes"}</button>
        </div>
      </div>
    </OwnLayout>
  );
}

function PackageCard({ p, photos, first, last, onMove, onSave, onDelete }: { p: Pkg; photos: string[]; first: boolean; last: boolean; onMove: (d: -1 | 1) => void; onSave: (patch: Record<string, unknown>) => Promise<boolean>; onDelete: () => void }) {
  const [f, setF] = useState({ name: p.name, serves: p.serves, price: pounds(p.pricePence), items: p.items, photo: p.photo });
  const [busy, setBusy] = useState(false);
  useEffect(() => setF({ name: p.name, serves: p.serves, price: pounds(p.pricePence), items: p.items, photo: p.photo }), [p]);
  const dirty = f.name !== p.name || f.serves !== p.serves || f.price !== pounds(p.pricePence) || f.items !== p.items || f.photo !== p.photo;
  return (
    <div className={`rounded-[18px] border border-sand-200 p-3.5 ${p.active ? "bg-sand-50" : "bg-sand-100"}`}>
      <div className="flex flex-col gap-3.5 md:flex-row">
        <div className="flex shrink-0 flex-row gap-2 md:w-[120px] md:flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={f.photo || "/christmas/bulk/family.webp"} alt="" className={`h-[84px] w-[112px] rounded-[12px] bg-ink-800 object-contain ${f.photo ? "" : "opacity-30"}`} />
          <select className={`${field} h-9 text-xs`} value={photos.includes(f.photo) ? f.photo : ""} onChange={(e) => setF({ ...f, photo: e.target.value || f.photo })} aria-label="Photo">
            <option value="">{photos.includes(f.photo) ? "Choose a photo" : "Own photo link"}</option>
            {photos.map((x) => <option key={x} value={x}>{x.split("/").pop()?.replace(/\.\w+$/, "")}</option>)}
          </select>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2.5 md:grid-cols-[2fr_1fr_1fr]">
          <label className={`${lab} col-span-2 md:col-span-1`}>Name<input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className={lab}>Serves<input className={field} value={f.serves} onChange={(e) => setF({ ...f, serves: e.target.value })} /></label>
          <label className={lab}>Price (£)<input className={field} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label className={`${lab} col-span-2 md:col-span-3`}>What&rsquo;s in it (one item per line; the kitchen list adds these up)<textarea rows={4} className={fieldArea} value={f.items} onChange={(e) => setF({ ...f, items: e.target.value })} /></label>
          <label className={`${lab} col-span-2 md:col-span-3`}>Photo link (optional, for a photo not in the list)<input className={field} placeholder="/christmas/bulk/… or https://…" value={f.photo} onChange={(e) => setF({ ...f, photo: e.target.value })} /></label>
        </div>
        <div className="flex shrink-0 flex-row flex-wrap items-start gap-2 md:w-[120px] md:flex-col md:items-end">
          <Tag tone={p.active ? "ok" : "off"}>{p.active ? "On sale" : "Hidden"}</Tag>
          <button onClick={() => onSave({ active: !p.active })} className={btn.small}>{p.active ? "Hide" : "Put on sale"}</button>
          <div className="flex gap-1">
            <button onClick={() => onMove(-1)} disabled={first} aria-label="Move up" className={`${btn.small} px-2`}><ArrowUp className="h-3.5 w-3.5" /></button>
            <button onClick={() => onMove(1)} disabled={last} aria-label="Move down" className={`${btn.small} px-2`}><ArrowDown className="h-3.5 w-3.5" /></button>
          </div>
          <button onClick={onDelete} className={`${btn.small} text-red-700`}><Trash2 className="h-3.5 w-3.5" /> Delete</button>
        </div>
      </div>
      {dirty && (
        <div className="mt-3 flex gap-2">
          <button disabled={busy} onClick={async () => { setBusy(true); await onSave(f); setBusy(false); }} className={btn.dark}>{busy ? "Saving…" : "Save package"}</button>
          <button onClick={() => setF({ name: p.name, serves: p.serves, price: pounds(p.pricePence), items: p.items, photo: p.photo })} className={btn.light}>Undo</button>
        </div>
      )}
    </div>
  );
}
