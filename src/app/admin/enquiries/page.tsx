"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, CalendarDays, Clock, MapPin, Mail, Phone, Plus, StickyNote, Users } from "lucide-react";
import { Avatar, BottomSheet, DateField, Empty, GlassStats, OwnLayout, PageHead, Seg, Sheet, Tag, btn, field, fieldArea } from "@/components/admin/ui";
import { BRANCH_NAMES, ENQUIRY_KINDS, ENQUIRY_VIA, kindLabel, viaLabel, type EnquiryRow } from "@/lib/enquiries";
import { kindColour, kindPill } from "@/components/admin/enquiry-colours";
import { useClash } from "@/components/admin/useClash";
import { londonToday } from "@/lib/london-time";
import { NewTableBooking } from "../calendar/NewTableBooking";

type Stats = { open: number; late: number; confirmed: number; closed: number };

// Kinds confirmed through another admin page's form, opened filled in.
const FORM_PAGE: Record<string, string> = {
  bulk: "/admin/bulk-orders/new",
  group_buffet: "/admin/buffet",
  set_menu: "/admin/set-menu",
};
// Kinds admin can't add yet: staff book it on the website page, then mark the enquiry confirmed.
const WEBSITE_PAGE: Record<string, string> = {
  feast: "/sunday-feast",
  sunday_buffet: "/sunday-buffet",
  christmas_eve: "/christmas-eve",
};

function dayLabel(d: string) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
function stamp(iso: string) {
  const d = new Date(iso);
  const day = londonToday(d) === londonToday() ? "Today" : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });
  return `${day}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}`;
}
function waitingDays(e: EnquiryRow) {
  return Math.round((Date.parse(`${londonToday()}T12:00:00Z`) - Date.parse(`${londonToday(new Date(e.createdAt))}T12:00:00Z`)) / 86400000);
}
function waitTag(e: EnquiryRow) {
  const n = waitingDays(e);
  return <Tag tone={n >= 1 ? "wait" : "off"}>{n <= 0 ? "Added today" : `Waiting ${n} day${n === 1 ? "" : "s"}`}</Tag>;
}
function doneTag(e: EnquiryRow) {
  return e.status === "confirmed" ? <Tag tone="ok">Confirmed{e.confirmedRef ? ` · ${e.confirmedRef}` : ""}</Tag> : <Tag tone="bad">{e.closedReason === "Date passed" ? "Closed, date passed" : "Not going ahead"}</Tag>;
}

export default function EnquiriesPage() {
  const router = useRouter();
  const [show, setShow] = useState<"open" | "done">("open");
  const [kind, setKind] = useState("");
  const [list, setList] = useState<EnquiryRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [locations, setLocations] = useState<{ slug: string; name: string }[]>([]);
  const [tableFor, setTableFor] = useState<EnquiryRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const b = await fetch(`/api/admin/enquiries?show=${show}`).then((r) => r.json()).catch(() => ({}));
    setList(b.enquiries || []);
    setStats(b.stats || null);
    setLoading(false);
  }, [show]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch("/api/admin/settings").then((r) => r.json()).then((d) => d.locations && setLocations(d.locations)).catch(() => {});
    const q = new URLSearchParams(window.location.search);
    if (q.get("new") === "1") setAdding(true);
    if (q.get("id")) setSelected(q.get("id") || "");
  }, []);

  const shown = list.filter((e) => !kind || e.kind === kind);
  const current = shown.find((e) => e.id === selected) || shown[0] || null;

  async function act(e: EnquiryRow, body: Record<string, string>) {
    const res = await fetch(`/api/admin/enquiries/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return b.error || "Couldn't save that.";
    if (body.action === "note") setList((l) => l.map((x) => (x.id === e.id ? b.enquiry : x)));
    else { setMobileOpen(false); await load(); }
    return "";
  }

  function confirm(e: EnquiryRow) {
    if (e.kind === "table") return setTableFor(e);
    if (FORM_PAGE[e.kind]) router.push(`${FORM_PAGE[e.kind]}?enquiry=${e.id}`);
  }

  const detail = current ? <Detail key={current.id} e={current} onAct={act} onConfirm={confirm} /> : null;

  return (
    <OwnLayout>
      <PageHead
        title="Enquiries"
        subtitle="Bookings and orders asked for by phone or message, waiting for a follow-up"
        actions={
          <button onClick={() => setAdding(true)} className={btn.primary}>
            <Plus className="h-[18px] w-[18px]" strokeWidth={1.75} />
            Add enquiry
          </button>
        }
      />

      <GlassStats
        items={[
          { label: "To follow up", value: stats ? stats.open : "…" },
          { label: "Waiting over a day", value: stats ? stats.late : "…" },
          { label: "Confirmed this month", value: stats ? stats.confirmed : "…" },
          { label: "Not going ahead this month", value: stats ? stats.closed : "…" },
        ]}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <Sheet label="Enquiries list" className="min-w-0 p-4 md:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="font-outfit text-xl font-normal tracking-tight">{show === "open" ? "To follow up" : "Done"}</h2>
            <div className="sm:ml-auto">
              <Seg label="Show" value={show} onChange={(v) => { setShow(v); setSelected(""); }} options={[{ value: "open", label: `To follow up${stats ? ` · ${stats.open}` : ""}` }, { value: "done", label: "Done" }]} />
            </div>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="What it's for">
            <button onClick={() => setKind("")} aria-pressed={!kind} className={!kind ? btn.dark : btn.small}>All</button>
            {ENQUIRY_KINDS.map((k) => (
              <button key={k.value} onClick={() => setKind(k.value)} aria-pressed={kind === k.value} className={`${kind === k.value ? btn.dark : btn.small} gap-1.5`}>
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${kindColour(k.value).dot}`} />
                {k.label}
              </button>
            ))}
          </div>
          {loading ? (
            <Empty>Loading…</Empty>
          ) : shown.length === 0 ? (
            <Empty>{show === "open" ? "Nothing to follow up. Add an enquiry when someone calls or messages about a booking." : "Nothing here yet."}</Empty>
          ) : (
            <ul>
              {shown.map((e) => {
                const last = e.notes[e.notes.length - 1];
                return (
                  <li key={e.id}>
                    <button
                      onClick={() => { setSelected(e.id); setMobileOpen(true); }}
                      className={`flex w-full items-start gap-3 rounded-[18px] px-3 py-3 text-left transition ${current?.id === e.id ? "bg-sand-200" : "hover:bg-sand-100"}`}
                    >
                      <Avatar name={e.name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="min-w-0 truncate text-[15px]">{e.name}</span>
                          <span className="ml-auto shrink-0">{e.status === "open" ? waitTag(e) : doneTag(e)}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                          <span className={kindPill(e.kind)}>{kindLabel(e.kind)}</span>
                          <span>{dayLabel(e.date)}</span>
                          {e.timeText && <span>{e.timeText}</span>}
                          <span>{e.partySize} {e.kind === "bulk" ? "people" : e.partySize === 1 ? "guest" : "guests"}</span>
                          <span>{BRANCH_NAMES[e.branch] || e.branch}</span>
                        </div>
                        {last && (
                          <p className="mt-1 flex items-start gap-1.5 text-[13px] text-stone-500">
                            <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                            <span className="min-w-0 whitespace-pre-line break-words">{last.text}</span>
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Sheet>

        <Sheet label="Enquiry" className="hidden p-5 lg:sticky lg:top-[96px] lg:block">
          {detail || <p className="py-10 text-center text-sm font-light text-stone-500">Pick an enquiry to see it here.</p>}
        </Sheet>
      </div>

      <div className="lg:hidden">
        <BottomSheet open={mobileOpen && !!current} onClose={() => setMobileOpen(false)} title="Enquiry">{detail}</BottomSheet>
      </div>

      <AddEnquiry open={adding} onClose={() => setAdding(false)} onSaved={(e) => { setAdding(false); setShow("open"); setSelected(e.id); load(); }} />

      <NewTableBooking
        open={!!tableFor}
        onClose={() => setTableFor(null)}
        locations={locations}
        date={tableFor?.date || londonToday()}
        prefill={tableFor ? { location: tableFor.branch, date: tableFor.date, partySize: tableFor.partySize, name: tableFor.name, email: tableFor.email, phone: tableFor.phone, notes: tableFor.notes[0]?.text || "", enquiryId: tableFor.id } : null}
        onSaved={async (code) => {
          const e = tableFor;
          setTableFor(null);
          if (e) await act(e, { action: "confirm", ref: code || "" });
        }}
      />
    </OwnLayout>
  );
}

function Detail({ e, onAct, onConfirm }: { e: EnquiryRow; onAct: (e: EnquiryRow, body: Record<string, string>) => Promise<string>; onConfirm: (e: EnquiryRow) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState("");
  const [website, setWebsite] = useState(false);
  const k = ENQUIRY_KINDS.find((x) => x.value === e.kind) || ENQUIRY_KINDS[ENQUIRY_KINDS.length - 1];

  async function run(body: Record<string, string>) {
    setBusy(true);
    setError("");
    const err = await onAct(e, body);
    setBusy(false);
    if (err) setError(err);
    return !err;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar name={e.name} />
        <div className="min-w-0">
          <div className="text-[17px]">{e.name}</div>
          <div className="text-xs font-light text-stone-500">{viaLabel(e.via)} · added {stamp(e.createdAt)}{e.createdBy ? ` by ${e.createdBy}` : ""}</div>
        </div>
        <div className="ml-auto">{e.status === "open" ? <Tag tone="wait">To follow up</Tag> : doneTag(e)}</div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="col-span-2 rounded-[16px] bg-sand-100 px-3.5 py-2.5">
          <div className="text-[12px] font-light text-stone-500">For</div>
          <div className="mt-1"><span className={kindPill(e.kind)}>{k.label}</span></div>
        </div>
        <Info icon={<CalendarDays className="h-4 w-4" strokeWidth={1.5} />} label="Day">{dayLabel(e.date)}</Info>
        <Info icon={<Clock className="h-4 w-4" strokeWidth={1.5} />} label="Time">{e.timeText || <span className="text-stone-500">Not given</span>}</Info>
        <Info icon={<Users className="h-4 w-4" strokeWidth={1.5} />} label={e.kind === "bulk" ? "People" : "Party"}>{e.partySize}</Info>
        <Info icon={<MapPin className="h-4 w-4" strokeWidth={1.5} />} label="Branch">{BRANCH_NAMES[e.branch] || e.branch}</Info>
        <Info icon={<Phone className="h-4 w-4" strokeWidth={1.5} />} label="Phone">{e.phone ? <a href={`tel:${e.phone.replace(/\s+/g, "")}`} className="underline underline-offset-2">{e.phone}</a> : <span className="text-stone-500">Not given</span>}</Info>
        <Info icon={<Mail className="h-4 w-4" strokeWidth={1.5} />} label="Email">{e.email || <span className="text-stone-500">Not given</span>}</Info>
      </div>

      <div>
        <h3 className="mb-2 text-[13px] text-stone-500">Notes</h3>
        {e.notes.length === 0 && <p className="text-sm font-light text-stone-500">No notes yet.</p>}
        <ol className="space-y-2">
          {e.notes.map((n, i) => (
            <li key={i} className="rounded-[16px] bg-sand-100 px-3.5 py-2.5">
              <div className="text-[12px] font-light text-stone-500">{stamp(n.at)} · {n.by}</div>
              <div className="mt-0.5 whitespace-pre-wrap text-sm text-stone-900">{n.text}</div>
            </li>
          ))}
        </ol>
        {e.status === "open" && (
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (ev) => {
              ev.preventDefault();
              if (!note.trim()) return;
              if (await run({ action: "note", text: note })) setNote("");
            }}
          >
            <input className={field} value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Add a note, e.g. called, no answer" aria-label="Note" />
            <button type="submit" disabled={busy || !note.trim()} className={btn.light}>Add</button>
          </form>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {e.status === "open" ? (
        <div className="space-y-3 border-t border-sand-200 pt-4">
          {website ? (
            <div className="rounded-[16px] bg-sand-100 px-3.5 py-3 text-sm">
              <p>Admin can&apos;t add {k.label} bookings yet. Book it for the guest on the website, then mark this as confirmed.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={WEBSITE_PAGE[e.kind]} target="_blank" rel="noreferrer" className={btn.light}>Open the {k.label} page <ArrowUpRight className="h-4 w-4" strokeWidth={1.5} /></a>
                <button disabled={busy} onClick={() => run({ action: "confirm", ref: "" })} className={btn.dark}>Mark as confirmed</button>
              </div>
            </div>
          ) : closing ? (
            <div className="rounded-[16px] bg-sand-100 px-3.5 py-3">
              <label className="flex flex-col gap-1.5 text-sm text-stone-600">
                Why not? (optional)
                <input className={field} value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="e.g. booked somewhere else, fully booked" />
              </label>
              <div className="mt-3 flex gap-2">
                <button disabled={busy} onClick={() => run({ action: "close", text: reason })} className={btn.dark}>Not going ahead</button>
                <button onClick={() => setClosing(false)} className={btn.light}>Back</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy}
                onClick={() => (WEBSITE_PAGE[e.kind] ? setWebsite(true) : e.kind === "other" ? run({ action: "confirm", ref: "" }) : onConfirm(e))}
                className={btn.dark}
              >
                {k.confirm}
              </button>
              <button onClick={() => setClosing(true)} className={btn.light}>Not going ahead</button>
            </div>
          )}
          <p className="text-[12px] font-light text-stone-500">It closes by itself if the day passes with no follow-up.</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 border-t border-sand-200 pt-4">
          {e.status === "confirmed" && e.kind === "table" && e.confirmedRef && (
            <Link href={`/admin/calendar?date=${e.date}`} className={btn.light}>See it on the calendar</Link>
          )}
          {e.date >= londonToday() && <button disabled={busy} onClick={() => run({ action: "reopen" })} className={btn.light}>Reopen</button>}
        </div>
      )}
    </div>
  );
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-[16px] bg-sand-100 px-3.5 py-2.5">
      <div className="flex items-center gap-1.5 text-[12px] font-light text-stone-500">{icon}{label}</div>
      <div className="mt-0.5 truncate">{children}</div>
    </div>
  );
}

function AddEnquiry({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (e: EnquiryRow) => void }) {
  const blank = () => ({ kind: "table", via: "phone", branch: "cricklewood", date: londonToday(), partySize: "2", timeText: "", name: "", phone: "", email: "", note: "" });
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const clash = useClash({ date: f.date, phone: f.phone, email: f.email });

  useEffect(() => {
    if (open) { setF(blank()); setError(""); }
  }, [open]);

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    setError("");
    if (!f.name.trim()) return setError("Add the guest's name.");
    if (!f.phone.trim() && !f.email.trim()) return setError("Add a phone number or an email, so we can reach them.");
    if (!clash.ok) return setError("This guest already has something on this day. Check it, then tick the box to save anyway.");
    setSaving(true);
    const res = await fetch("/api/admin/enquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, partySize: Number(f.partySize) || 1, allowClash: clash.allowClash }) });
    const b = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.status === 409) clash.fromServer(b.clashes);
    if (!res.ok) return setError(b.error || "Couldn't save the enquiry.");
    onSaved(b.enquiry);
  }

  const bulk = f.kind === "bulk";
  const lab = "flex flex-col gap-1.5 text-sm text-stone-600";
  const body = (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Seg label="Branch" value={f.branch} onChange={(v) => setF({ ...f, branch: v })} options={[{ value: "cricklewood", label: "Cricklewood" }, { value: "streatham", label: "Streatham Hill" }]} />
      </div>
      <div className={`${lab} sm:col-span-2`}>
        What it&apos;s for
        <div className="flex flex-wrap gap-1.5">
          {ENQUIRY_KINDS.map((k) => (
            <button key={k.value} type="button" onClick={() => setF({ ...f, kind: k.value })} aria-pressed={f.kind === k.value} className={f.kind === k.value ? btn.dark : btn.small}>{k.label}</button>
          ))}
        </div>
      </div>
      <div className={`${lab} sm:col-span-2`}>
        How they got in touch
        <div className="flex flex-wrap gap-1.5">
          {ENQUIRY_VIA.map((v) => (
            <button key={v.value} type="button" onClick={() => setF({ ...f, via: v.value })} aria-pressed={f.via === v.value} className={f.via === v.value ? btn.dark : btn.small}>{v.label}</button>
          ))}
        </div>
      </div>
      <div className={lab}>Day<DateField value={f.date} onChange={(v) => setF({ ...f, date: v })} ariaLabel="Day" /></div>
      <label className={lab}>{bulk ? "Number of people (rough)" : "Party size"}<input className={field} inputMode="numeric" value={f.partySize} onChange={(ev) => setF({ ...f, partySize: ev.target.value.replace(/\D/g, "") })} /></label>
      <label className={`${lab} sm:col-span-2`}>{bulk ? "Collection or delivery time" : "Time they'd like"}<input className={field} value={f.timeText} onChange={(ev) => setF({ ...f, timeText: ev.target.value })} placeholder="e.g. 19:00, or around 7pm, or evening" /></label>
      <label className={lab}>Name<input className={field} value={f.name} onChange={(ev) => setF({ ...f, name: ev.target.value })} /></label>
      <label className={lab}>Phone<input className={field} type="tel" value={f.phone} onChange={(ev) => setF({ ...f, phone: ev.target.value })} /></label>
      <label className={`${lab} sm:col-span-2`}>Email (optional)<input className={field} type="email" value={f.email} onChange={(ev) => setF({ ...f, email: ev.target.value })} /></label>
      <label className={`${lab} sm:col-span-2`}>Notes<textarea rows={2} className={fieldArea} value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} placeholder={bulk ? "What they want to order, when to call back" : "What they asked for, when to call back"} /></label>
      {clash.box && <div className="sm:col-span-2">{clash.box}</div>}
      <p className="text-[13px] font-light text-stone-500 sm:col-span-2">This doesn&apos;t hold a table and nothing is sent to the guest. The admin email gets an alert straight away.</p>
      {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={saving} className={btn.dark}>{saving ? "Saving…" : "Save enquiry"}</button>
        <button type="button" onClick={onClose} className={btn.light}>Cancel</button>
      </div>
    </form>
  );
  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-[60] hidden items-center justify-center bg-black/50 p-6 lg:flex" onClick={onClose}>
        <div role="dialog" aria-label="New enquiry" className="max-h-[calc(100vh-48px)] w-full max-w-[600px] overflow-y-auto rounded-[22px] bg-sand-50 p-6 text-stone-900" onClick={(ev) => ev.stopPropagation()}>
          <h2 className="mb-4 font-outfit text-xl">New enquiry</h2>
          {body}
        </div>
      </div>
      <div className="lg:hidden">
        <BottomSheet open={open} onClose={onClose} title="New enquiry">{body}</BottomSheet>
      </div>
    </>
  );
}
