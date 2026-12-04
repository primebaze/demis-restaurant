"use client";

import { useEffect, useState } from "react";
import { BottomSheet, Seg, btn, field, fieldArea, DateField } from "@/components/admin/ui";

type Slot = { id: string; startTime: string; remaining: number; available: boolean };

/**
 * A table booking taken by phone or at the door, from the calendar's "New" menu.
 * Saved through /api/admin/bookings, the same path as website bookings (emails, deposits).
 */
export function NewTableBooking({ open, onClose, locations, date, onSaved }: { open: boolean; onClose: () => void; locations: { slug: string; name: string }[]; date: string; onSaved: () => void }) {
  const [f, setF] = useState({ location: "", date, slot: "", partySize: "2", name: "", email: "", phone: "", notes: "" });
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotMsg, setSlotMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    if (open) {
      setF((c) => ({ ...c, date, location: c.location || locations[0]?.slug || "", slot: "" }));
      setError("");
      setDone("");
    }
  }, [open, date, locations]);

  useEffect(() => {
    if (!open || !f.location || !f.date) return;
    setSlots([]);
    setSlotMsg("Loading times…");
    fetch(`/api/availability?location=${f.location}&date=${f.date}`)
      .then((r) => r.json())
      .then((b) => {
        const list: Slot[] = (b.slots || []).map((x: Slot) => ({ id: x.id, startTime: x.startTime, remaining: x.remaining, available: x.available }));
        setSlots(list);
        setSlotMsg(list.length ? "" : b.reason || "No times on this day.");
      })
      .catch(() => setSlotMsg("Couldn't load the times."));
  }, [open, f.location, f.date]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const slot = slots.find((x) => x.id === f.slot);
    if (!slot) return setError("Choose a time.");
    if (!f.name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return setError("Add the guest's name and email (the confirmation goes there).");
    setSaving(true);
    const res = await fetch("/api/admin/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationSlug: f.location, timeSlotId: slot.id, date: f.date, time: slot.startTime, partySize: Number(f.partySize) || 1, name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), notes: f.notes.trim(), source: "admin" }),
    });
    const b = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(b.error || "Couldn't save the booking.");
    setDone(b.paymentRequired ? `Saved as ${b.booking?.confirmationCode}. A deposit is needed for this party size, so it shows as Awaiting deposit.` : `Saved as ${b.booking?.confirmationCode || "a new booking"}. The guest has been emailed.`);
    onSaved();
  }

  const lab = "flex flex-col gap-1.5 text-sm text-stone-600";
  const body = done ? (
    <div>
      <p className="text-sm text-stone-800">{done}</p>
      <button onClick={onClose} className={`${btn.dark} mt-4`}>Close</button>
    </div>
  ) : (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Seg label="Branch" value={f.location} onChange={(v) => setF({ ...f, location: v, slot: "" })} options={locations.map((l) => ({ value: l.slug, label: l.name }))} />
      </div>
      <div className={lab}>Day<DateField value={f.date} onChange={(v) => setF({ ...f, date: v, slot: "" })} ariaLabel="Day" /></div>
      <label className={lab}>Party size<input className={field} inputMode="numeric" value={f.partySize} onChange={(e) => setF({ ...f, partySize: e.target.value.replace(/\D/g, "") })} /></label>
      <div className={`${lab} sm:col-span-2`}>
        Time
        {slotMsg ? (
          <p className="text-sm text-stone-500">{slotMsg}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {slots.map((x) => (
              <button key={x.id} type="button" disabled={!x.available} onClick={() => setF({ ...f, slot: x.id })} aria-pressed={f.slot === x.id} className={f.slot === x.id ? btn.dark : btn.small}>
                {x.startTime}
              </button>
            ))}
          </div>
        )}
      </div>
      <label className={lab}>Name<input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className={lab}>Phone<input className={field} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      <label className={`${lab} sm:col-span-2`}>Email (the confirmation goes here)<input className={field} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className={`${lab} sm:col-span-2`}>Notes<textarea rows={2} className={fieldArea} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={saving} className={btn.dark}>{saving ? "Saving…" : "Save booking"}</button>
        <button type="button" onClick={onClose} className={btn.light}>Cancel</button>
      </div>
    </form>
  );

  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-[60] hidden items-center justify-center bg-black/50 p-6 lg:flex" onClick={onClose}>
        <div role="dialog" aria-label="New table booking" className="w-full max-w-[600px] rounded-[22px] bg-sand-50 p-6 text-stone-900" onClick={(e) => e.stopPropagation()}>
          <h2 className="mb-4 font-outfit text-xl">New table booking</h2>
          {body}
        </div>
      </div>
      <div className="lg:hidden">
        <BottomSheet open={open} onClose={onClose} title="New table booking">{body}</BottomSheet>
      </div>
    </>
  );
}
