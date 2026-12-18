"use client";

import { useEffect, useState } from "react";
import { BottomSheet, Seg, btn, field, fieldArea, DateField } from "@/components/admin/ui";
import { useClash } from "@/components/admin/useClash";

type Slot = { id: string; startTime: string; remaining: number; available: boolean };

/**
 * A table booking taken by phone or at the door, from the calendar's "New" menu.
 * Saved through /api/admin/bookings, the same path as website bookings (emails, deposits).
 */
export type TablePrefill = { location: string; date: string; partySize: number; name: string; email: string; phone: string; notes: string; enquiryId?: string };

export function NewTableBooking({ open, onClose, locations, date, onSaved, prefill }: { open: boolean; onClose: () => void; locations: { slug: string; name: string }[]; date: string; onSaved: (code?: string) => void; prefill?: TablePrefill | null }) {
  const [f, setF] = useState({ location: "", date, slot: "", partySize: "2", name: "", email: "", phone: "", notes: "" });
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotMsg, setSlotMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  // Same guest already booked that day? (The enquiry being confirmed doesn't count.)
  const clash = useClash({ date: f.date, phone: f.phone, email: f.email, exclude: prefill?.enquiryId });

  useEffect(() => {
    if (open && prefill) {
      // Confirming an enquiry: start from what the guest asked for; staff pick the exact time.
      setF({ location: prefill.location || locations[0]?.slug || "", date: prefill.date, slot: "", partySize: String(prefill.partySize || 2), name: prefill.name, email: prefill.email, phone: prefill.phone, notes: prefill.notes });
      setError("");
      setDone("");
    } else if (open) {
      setF((c) => ({ ...c, date, location: c.location || locations[0]?.slug || "", slot: "" }));
      setError("");
      setDone("");
    }
  }, [open, date, locations, prefill]);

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
    if (!f.name.trim()) return setError("Add the guest's name.");
    const email = f.email.trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError("That email doesn't look right. Fix it or leave it empty.");
    if (!email && !f.phone.trim()) return setError("Add an email or a phone number, so we can reach the guest.");
    if (!clash.ok) return setError("This guest already has something on this day. Check it, then tick the box to book anyway.");
    setSaving(true);
    const res = await fetch("/api/admin/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationSlug: f.location, timeSlotId: slot.id, date: f.date, time: slot.startTime, partySize: Number(f.partySize) || 1, name: f.name.trim(), email, phone: f.phone.trim(), notes: f.notes.trim(), source: "admin", allowClash: clash.allowClash, excludeEnquiryId: prefill?.enquiryId }),
    });
    const b = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.status === 409) clash.fromServer(b.clashes);
    if (!res.ok) return setError(b.error || "Couldn't save the booking.");
    const code = b.booking?.confirmationCode || "a new booking";
    setDone(
      b.paymentRequired
        ? `Saved as ${code}. A deposit is needed for this party size, so it shows as Awaiting deposit.${email ? "" : " With no email, the guest can't pay online, so take the deposit by phone or at the door."}`
        : email
          ? `Saved as ${code}. The guest has been emailed.`
          : `Saved as ${code}. No email was given, so the guest won't get a confirmation. Tell them the details on the phone.`,
    );
    onSaved(b.booking?.confirmationCode);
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
      <label className={`${lab} sm:col-span-2`}>Email (optional, the confirmation goes here)<input className={field} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className={`${lab} sm:col-span-2`}>Notes<textarea rows={2} className={fieldArea} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      {clash.box && <div className="sm:col-span-2">{clash.box}</div>}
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
