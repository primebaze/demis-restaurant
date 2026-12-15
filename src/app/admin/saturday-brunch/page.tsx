"use client";

import { useEffect, useState, useCallback, type ReactNode } from "react";
import EmailEveryonePanel from "@/components/admin/EmailEveryonePanel";
import {
  Ban, CalendarCheck, CalendarDays, CalendarX2, Check, ChevronLeft, ChevronRight, CircleCheck, Clock, Eye, EyeOff, Forward,
  Loader2, Mail, MailPlus, Trash2, Undo2, UserCheck, Users, X,
} from "lucide-react";
import {
  OwnLayout, PageHead, GlassStats, Sheet, SheetTitle, SheetFooter, Tag, Empty, btn, table, tableWrap, type Tone } from "@/components/admin/ui";

type Booking = { id: string; name: string; email: string; phone: string; partySize: number; arrivalTime: string; package: string; packageLabel: string; pricePerHead: number; heardFrom: string; fromPopup?: boolean; status: string; confirmSentAt: string | null; confirmedAt: string | null; createdAt: string };
type Summary = { reservations: number; people: number; drinkers: number; confirmed: number; cancelled: number; revenue: number; fromPopup?: number };

/** What goes in the cancellation email after "Your table for 4 … has been cancelled." Edited copies are remembered on this computer. */
const CANCEL_MESSAGE_KEY = "feast_cancel_message";
const DEFAULT_CANCEL_MESSAGE = `We have a private event at the restaurant that day. The team has been working hard to get ready for it, and we didn't pause Sunday Feast bookings in time. We're really sorry for the inconvenience this has caused you.

We'd love to have all {people} of you next time. On the day, we'll take **5% off your total bill**, with **complimentary hot drinks**.

Again, our apologies.`;

const STATUS: Record<string, { tone: Tone; label: string }> = {
  booked: { tone: "gold", label: "Booked" },
  arrived: { tone: "ok", label: "Arrived" },
  cancelled: { tone: "off", label: "Cancelled" },
};

/** Glass segmented group that sits on the photo. */
const gseg = "inline-flex h-[46px] items-center gap-0.5 rounded-full border border-white/10 bg-[rgba(58,52,48,0.48)] p-1 backdrop-blur-xl";
const gsegBtn = "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-light whitespace-nowrap transition disabled:opacity-40";
/** Small round icon button on a white sheet. */
const ibtn =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-sand-300 bg-sand-50 text-stone-600 transition hover:border-stone-300 hover:text-stone-900 disabled:opacity-40";

/** "2026-11-22" to "22 Nov", or "Sun 22 Nov" with the weekday. */
function shortDate(iso: string, weekday = false) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", ...(weekday ? { weekday: "short" as const } : {}) });
}

function StatusBits({ b }: { b: Booking }) {
  const s = STATUS[b.status] || { tone: "off" as Tone, label: b.status };
  return (
    <div className="flex flex-col items-start gap-0.5">
      <Tag tone={s.tone}>{s.label}</Tag>
      {b.status !== "cancelled" &&
        (b.confirmedAt ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-stone-900" title={`Confirmed ${fmt(b.confirmedAt)}`}>
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
            confirmed
          </span>
        ) : b.confirmSentAt ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-stone-500" title={`Confirmation requested ${fmt(b.confirmSentAt)}`}>
            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
            awaiting
          </span>
        ) : null)}
    </div>
  );
}

type RowActionProps = {
  b: Booking;
  sending: boolean;
  onConfirm: () => void;
  onStatus: (status: string) => void;
  onDelete: () => void;
};

/** Row actions: icon buttons in the table, labelled buttons on phone cards. */
function RowActions({ b, sending, onConfirm, onStatus, onDelete, labels = false }: RowActionProps & { labels?: boolean }) {
  const confirmTitle = b.confirmedAt ? `Resend the confirmation email to ${b.name}` : `Email ${b.name} a link to confirm they're coming`;
  const confirmIcon = sending ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} /> : b.confirmSentAt ? <Forward className="h-4 w-4" strokeWidth={1.5} /> : <MailPlus className="h-4 w-4" strokeWidth={1.5} />;
  const cancelLabel = b.status !== "cancelled" ? "Cancel" : "Restore";
  const cancelIcon = b.status !== "cancelled" ? <CalendarX2 className="h-4 w-4" strokeWidth={1.5} /> : <Undo2 className="h-4 w-4" strokeWidth={1.5} />;
  const onCancel = () => onStatus(b.status !== "cancelled" ? "cancelled" : "booked");
  const arrivedIcon = <UserCheck className="h-4 w-4" strokeWidth={1.5} />;
  const trashIcon = <Trash2 className="h-4 w-4" strokeWidth={1.5} />;

  const items: ReactNode[] = [];
  if (labels) {
    if (b.email && b.status !== "cancelled") {
      items.push(
        <button key="c" onClick={onConfirm} disabled={sending} title={confirmTitle} className={btn.small}>
          {confirmIcon}
          {sending ? "Sending…" : b.confirmSentAt ? "Resend" : "Ask to confirm"}
        </button>,
      );
    }
    if (b.status !== "arrived") items.push(<button key="a" onClick={() => onStatus("arrived")} className={btn.small}>{arrivedIcon}Arrived</button>);
    items.push(<button key="x" onClick={onCancel} className={btn.small}>{cancelIcon}{cancelLabel}</button>);
    items.push(<button key="d" onClick={onDelete} className={`${btn.small} text-red-700`}>{trashIcon}Delete</button>);
    return <div className="flex flex-wrap gap-1.5">{items}</div>;
  }
  if (b.email && b.status !== "cancelled") {
    items.push(
      <button key="c" onClick={onConfirm} disabled={sending} title={confirmTitle} aria-label={confirmTitle} className={ibtn}>
        {confirmIcon}
      </button>,
    );
  }
  if (b.status !== "arrived") {
    items.push(
      <button key="a" onClick={() => onStatus("arrived")} title="Arrived" aria-label={`Mark ${b.name} as arrived`} className={ibtn}>
        {arrivedIcon}
      </button>,
    );
  }
  items.push(
    <button key="x" onClick={onCancel} title={cancelLabel} aria-label={`${cancelLabel} ${b.name}`} className={ibtn}>
      {cancelIcon}
    </button>,
  );
  items.push(
    <button key="d" onClick={onDelete} title="Delete" aria-label={`Delete ${b.name}`} className={`${ibtn} hover:text-red-700`}>
      {trashIcon}
    </button>,
  );
  return <div className="inline-flex items-center gap-1">{items}</div>;
}

function shiftWeeks(iso: string, weeks: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + weeks * 7);
  return dt.toISOString().slice(0, 10);
}

function fmt(s: string) {
  return new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

type DateRow = { date: string; prettyDate: string; blocked: boolean; hidden: boolean; capacity: number | null; booked: number; soldOut: boolean; note: string; extra?: boolean };

const EMPTY: Summary = { reservations: 0, people: 0, drinkers: 0, confirmed: 0, cancelled: 0, revenue: 0 };

export default function AdminSaturdayBrunchPage() {
  const [date, setDate] = useState("");
  const [resolvedDate, setResolvedDate] = useState("");
  const [prettyDate, setPrettyDate] = useState("");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY);
  // "Where did you hear about us?" answers for the selected Sunday.
  const [heardFrom, setHeardFrom] = useState<{ label: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [dateRows, setDateRows] = useState<DateRow[]>([]);
  const [savingDate, setSavingDate] = useState("");
  // Later Sundays that can be opened when the upcoming one sells out.
  const [openable, setOpenable] = useState<{ date: string; prettyDate: string }[]>([]);
  const [openPick, setOpenPick] = useState("");

  // "Email everyone" composer (bulk custom message)
  const [mailOpen, setMailOpen] = useState(false);
  const [mailSubject, setMailSubject] = useState("");
  const [mailMessage, setMailMessage] = useState("");
  const [mailing, setMailing] = useState(false);
  const [mailNote, setMailNote] = useState("");
  // "day" = guests booked for the Sunday on screen; "all" = everyone from past Sundays.
  const [mailScope, setMailScope] = useState<"day" | "all">("day");
  const [allCount, setAllCount] = useState<number | null>(null);

  // Saved emails scoped to this screen. They omit the greeting and sign-off,
  // which this route adds, so they are not interchangeable with blast templates.
  type MailTemplate = { key: string; name: string; subject: string; body: string };
  const [mailTemplates, setMailTemplates] = useState<MailTemplate[]>([]);

  const fetchMailTemplates = useCallback(async () => {
    const res = await fetch("/api/admin/mailing/templates?scope=feast");
    if (!res.ok) return;
    const data = await res.json();
    setMailTemplates(data.templates || []);
  }, []);

  useEffect(() => {
    fetchMailTemplates();
  }, [fetchMailTemplates]);

  async function saveMailTemplate() {
    const name = window.prompt("Save this email as:", "")?.trim();
    if (!name) return;
    const res = await fetch("/api/admin/mailing/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, subject: mailSubject, body: mailMessage, scope: "feast" }),
    });
    if (!res.ok) { setMailNote("Could not save that one."); return; }
    await fetchMailTemplates();
    setMailNote(`Saved as "${name}".`);
  }

  // "Ask guests to confirm attendance": everyone at once, or one guest
  const [confirming, setConfirming] = useState(false);
  const [confirmNote, setConfirmNote] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const withEmail = bookings.filter((b) => b.status !== "cancelled" && b.email).length;
  const active = bookings.filter((b) => b.status !== "cancelled");

  // Cancelling, with an optional email to say so: one booking, or the whole Sunday ("day").
  const [cancelFor, setCancelFor] = useState<Booking | "day" | null>(null);
  // The panel only shows after a tap, so reading this computer's saved copy here can't clash with the server render.
  const [cancelMsg, setCancelMsg] = useState(() => (typeof window !== "undefined" && window.localStorage.getItem(CANCEL_MESSAGE_KEY)) || DEFAULT_CANCEL_MESSAGE);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [cancelPreview, setCancelPreview] = useState("");
  const cancelTargets = cancelFor === "day" ? active : cancelFor ? [cancelFor] : [];
  const cancelWithEmail = cancelTargets.filter((b) => b.email).length;
  function openCancel(target: Booking | "day") {
    setCancelFor(target); setCancelNote(""); setCancelPreview("");
  }
  async function previewCancel() {
    if (cancelPreview) return setCancelPreview("");
    const res = await fetch("/api/admin/saturday-brunch/cancel", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(cancelFor === "day" ? { date: resolvedDate } : { id: (cancelFor as Booking).id }), message: cancelMsg, preview: true }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.html) setCancelPreview(d.html); else setCancelNote(d.error || "Couldn't make the preview");
  }
  async function doCancel(notify: boolean) {
    if (!cancelFor) return;
    const n = cancelTargets.length;
    const what = cancelFor === "day" ? `all ${n} booking${n === 1 ? "" : "s"} for ${prettyDate}` : `${cancelFor.name}'s booking`;
    if (!confirm(notify ? `Cancel ${what} and email ${cancelWithEmail === 1 ? "them" : `${cancelWithEmail} guests`}?` : `Cancel ${what} without emailing?`)) return;
    setCancelBusy(true); setCancelNote("");
    try {
      if (notify) window.localStorage.setItem(CANCEL_MESSAGE_KEY, cancelMsg);
      const res = await fetch("/api/admin/saturday-brunch/cancel", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(cancelFor === "day" ? { date: resolvedDate } : { id: cancelFor.id }), notify, message: cancelMsg }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setCancelNote(d.error || "Couldn't cancel"); return; }
      const parts = [`Cancelled ${d.cancelled}.`];
      if (notify) parts.push(`Emailed ${d.emailed}.`);
      if (d.failed) parts.push(`${d.failed} email${d.failed === 1 ? "" : "s"} didn't send.`);
      if (d.noEmail) parts.push(`${d.noEmail} had no email: call them.`);
      setCancelFor(null);
      setConfirmNote(parts.join(" "));
      fetchData();
      fetchDates(); // "11 booked" in Availability goes down too
    } finally {
      setCancelBusy(false);
    }
  }

  // Master on/off for brunch bookings. null while loading.
  const [bookingsOpen, setBookingsOpen] = useState<boolean | null>(null);
  const [savingOpen, setSavingOpen] = useState(false);

  useEffect(() => {
    fetch("/api/admin/saturday-brunch/bookings-open")
      .then((r) => r.json())
      .then((d) => setBookingsOpen(typeof d.open === "boolean" ? d.open : true))
      .catch(() => setBookingsOpen(true));
  }, []);

  async function toggleBookings() {
    if (bookingsOpen === null) return;
    const next = !bookingsOpen;
    if (!next && !confirm("Turn off Sunday Feast bookings? Guests won't be able to book until you turn them back on.")) return;
    setSavingOpen(true);
    try {
      const res = await fetch("/api/admin/saturday-brunch/bookings-open", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ open: next }),
      });
      if (res.ok) setBookingsOpen(next);
    } finally {
      setSavingOpen(false);
    }
  }

  const fetchDates = useCallback(async () => {
    const res = await fetch("/api/admin/saturday-brunch/dates");
    const d = await res.json();
    setDateRows(d.dates || []);
    setOpenable(d.openable || []);
  }, []);

  useEffect(() => { fetchDates(); }, [fetchDates]);

  async function saveDate(date: string, patch: { blocked?: boolean; hidden?: boolean; capacity?: number | null; open?: boolean }) {
    setSavingDate(date);
    try {
      await fetch("/api/admin/saturday-brunch/dates", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, ...patch }),
      });
      await fetchDates();
    } finally {
      setSavingDate("");
    }
  }

  const fetchData = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/admin/saturday-brunch${date ? `?date=${date}` : ""}`);
    const d = await res.json();
    setBookings(d.bookings || []);
    setSummary(d.summary || EMPTY);
    setHeardFrom(d.heardFrom || []);
    setResolvedDate(d.date || "");
    setPrettyDate(d.prettyDate || "");
    setLoading(false);
  }, [date]);

  useEffect(() => { fetchData(); }, [fetchData]);

  async function setStatus(id: string, status: string) {
    await fetch(`/api/admin/saturday-brunch/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
    });
    fetchData();
    fetchDates();
  }
  async function remove(id: string) {
    if (!confirm("Delete this reservation?")) return;
    await fetch(`/api/admin/saturday-brunch/${id}`, { method: "DELETE" });
    fetchData();
  }
  async function openMail() {
    const opening = !mailOpen;
    setMailOpen(opening);
    if (!opening) return;
    if (withEmail === 0) setMailScope("all");
    fetch("/api/admin/saturday-brunch/mail?scope=all")
      .then((r) => r.json())
      .then((d) => setAllCount(typeof d.total === "number" ? d.total : 0))
      .catch(() => setAllCount(0));
  }

  async function sendMailEveryone() {
    const total = allCount ?? 0;
    if (!confirm(`Email all ${total} past Sunday Feast guests? Each person gets one email.`)) return;
    setMailing(true);
    setMailNote("");
    let sent = 0, failed = 0, offset: number | null = 0;
    try {
      // The server sends 25 at a time; keep asking until it says we're done.
      while (offset !== null) {
        const res: Response = await fetch("/api/admin/saturday-brunch/mail", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: "all", offset, subject: mailSubject, message: mailMessage }),
        });
        const d: { sent: number; failed: number; total: number; nextOffset: number | null; error?: string } = await res.json();
        if (!res.ok) {
          setMailNote(`${d.error || "Could not send."}${sent ? ` ${sent} sent before it stopped.` : ""}`);
          return;
        }
        sent += d.sent; failed += d.failed;
        offset = d.nextOffset;
        if (offset !== null) setMailNote(`Sending… ${sent + failed} of ${d.total}`);
      }
      setMailNote(`Sent to ${sent} of ${sent + failed}${failed ? ` (${failed} failed)` : ""}.`);
      setMailSubject(""); setMailMessage("");
    } finally {
      setMailing(false);
    }
  }

  async function sendMailAll() {
    if (!mailSubject.trim() || !mailMessage.trim()) { setMailNote("Add a subject and a message first."); return; }
    if (mailScope === "all") return sendMailEveryone();
    if (!confirm(`Email all ${withEmail} guest${withEmail === 1 ? "" : "s"} booked for ${prettyDate}?`)) return;
    setMailing(true);
    setMailNote("");
    try {
      const res = await fetch("/api/admin/saturday-brunch/mail", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: resolvedDate, subject: mailSubject, message: mailMessage }),
      });
      const d = await res.json();
      if (!res.ok) { setMailNote(d.error || "Could not send."); return; }
      setMailNote(`Sent to ${d.sent} of ${d.total}${d.failed ? ` (${d.failed} failed)` : ""}.`);
      setMailSubject(""); setMailMessage("");
    } finally {
      setMailing(false);
    }
  }

  async function askToConfirm(b?: Booking) {
    const prompt = b
      ? `Send ${b.name} the confirmation email now?`
      : `Email all ${withEmail} guest${withEmail === 1 ? "" : "s"} a link to confirm they're coming on ${prettyDate}?`;
    if (!confirm(prompt)) return;
    if (b) setConfirmingId(b.id); else setConfirming(true);
    setConfirmNote("");
    try {
      const res = await fetch("/api/admin/saturday-brunch/confirm-request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: resolvedDate, id: b?.id }),
      });
      const d = await res.json();
      if (!res.ok) { setConfirmNote(d.error || "Could not send."); return; }
      setConfirmNote(b ? `Confirmation email sent to ${b.name}.` : `Confirmation request sent to ${d.sent} of ${d.total}${d.failed ? ` (${d.failed} failed)` : ""}.`);
    } finally {
      if (b) setConfirmingId(null); else setConfirming(false);
    }
  }


  const isThisSunday = date === "";
  const dayLabel = shortDate(resolvedDate);

  return (
    <OwnLayout>
      <PageHead
        title="Sunday Feast"
        subtitle={`${prettyDate ? `Reservations for ${prettyDate} · ` : ""}Cricklewood · 1.30pm to 6pm`}
        actions={
          <>
            <div
              className={`${gseg} gap-3 pl-[18px] pr-2 text-[15px] font-light text-white`}
              title={bookingsOpen === false ? "Guests see “Bookings closed” and can’t reserve. Existing reservations are kept." : "Guests can reserve on the Sunday Feast page."}
            >
              <span>Bookings {bookingsOpen === null ? "…" : bookingsOpen ? "on" : "off"}</span>
              <button
                onClick={toggleBookings}
                disabled={bookingsOpen === null || savingOpen}
                role="switch"
                aria-checked={!!bookingsOpen}
                aria-label="Sunday Feast bookings"
                className={`relative h-[30px] w-[52px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${bookingsOpen ? "bg-honey-300" : "bg-white/25"}`}
              >
                <span className={`absolute left-[3px] top-[3px] h-6 w-6 rounded-full bg-sand-50 shadow transition-transform ${bookingsOpen ? "translate-x-[22px]" : ""}`} />
              </button>
            </div>
            <div className={gseg} role="group" aria-label="Choose a Sunday">
              <button onClick={() => setDate(shiftWeeks(resolvedDate, -1))} disabled={!resolvedDate} aria-label="Previous Sunday" className={`${gsegBtn} w-9 justify-center px-0 text-white hover:bg-white/10`}>
                <ChevronLeft className="h-5 w-5" strokeWidth={1.75} />
              </button>
              <button
                onClick={() => setDate("")}
                aria-pressed={isThisSunday}
                title={isThisSunday ? undefined : "Back to this Sunday"}
                className={`${gsegBtn} ${isThisSunday ? "bg-sand-50 font-normal text-stone-900" : "text-white hover:bg-white/10"}`}
              >
                <CalendarDays className="h-4 w-4" strokeWidth={1.75} />
                {isThisSunday || !resolvedDate
                  ? "This Sunday"
                  : new Date(resolvedDate + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
              </button>
              <button onClick={() => setDate(shiftWeeks(resolvedDate, 1))} disabled={!resolvedDate} aria-label="Next Sunday" className={`${gsegBtn} w-9 justify-center px-0 text-white hover:bg-white/10`}>
                <ChevronRight className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>
          </>
        }
      />

      {bookingsOpen === false && (
        <p className="mb-4 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="status">
          <span className="font-medium">Sunday Feast bookings are off.</span> Guests see “Bookings closed” and can’t reserve. Existing reservations are kept.
        </p>
      )}

      <GlassStats
        items={[
          { label: "Reservations", value: summary.reservations },
          { label: "People", value: summary.people },
          { label: "Confirmed", value: summary.confirmed },
          { label: "Expected", value: `£${summary.revenue.toLocaleString("en-GB")}` },
          { label: "Cancelled", value: summary.cancelled },
        ]}
      />

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <Sheet label="Reservations" className="min-w-0 pt-[18px]">
          <div className="px-4 md:px-5">
            <SheetTitle>
              Reservations
            </SheetTitle>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => askToConfirm()} disabled={withEmail === 0 || confirming} className={`${btn.primary} h-10 px-4 text-sm`}>
                {confirming ? <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} /> : <CircleCheck className="h-[18px] w-[18px]" strokeWidth={1.75} />}
                {confirming ? "Sending…" : `Ask guests to confirm${withEmail ? ` (${withEmail})` : ""}`}
              </button>
              <button onClick={openMail} aria-expanded={mailOpen} className={mailOpen ? btn.dark : btn.light}>
                <Mail className="h-[18px] w-[18px]" strokeWidth={1.5} />
                Email everyone{withEmail ? ` (${withEmail})` : ""}
              </button>
              {active.length > 0 && (
                <button onClick={() => openCancel("day")} aria-expanded={cancelFor === "day"} className={cancelFor === "day" ? btn.dark : btn.light}>
                  <CalendarX2 className="h-[18px] w-[18px]" strokeWidth={1.5} />
                  Cancel this Sunday ({active.length})
                </button>
              )}
            </div>
            {confirmNote && (
              <p className="mt-3 flex items-center gap-2 rounded-xl bg-sand-200 px-3 py-2 text-[13px] text-stone-900" role="status">
                <CircleCheck className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {confirmNote}
              </p>
            )}
          </div>

          <div className={`mt-3 transition-opacity ${loading && bookings.length ? "opacity-50" : ""}`}>
            {loading && bookings.length === 0 ? (
              <Empty>Loading…</Empty>
            ) : bookings.length === 0 ? (
              <Empty>No reservations for this Sunday yet.</Empty>
            ) : (
              <>
                {/* Phones: one card per booking */}
                <ul className="divide-y divide-sand-200 border-t border-sand-200 md:hidden">
                  {bookings.map((b) => (
                    <li key={b.id} className={`px-4 py-3.5 ${b.status === "cancelled" ? "text-stone-500" : ""}`}>
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px]">{b.name}</div>
                          {b.email && <div className="truncate text-xs text-stone-500">{b.email}</div>}
                          {b.phone && (
                            <a href={`tel:${b.phone.replace(/\s+/g, "")}`} className="text-xs text-stone-500 underline-offset-2 hover:underline">
                              {b.phone}
                            </a>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-medium tabular-nums">{b.arrivalTime}</div>
                          <div className="mt-0.5 inline-flex items-center gap-1 text-sm">
                            <Users className="h-4 w-4 text-stone-500" strokeWidth={1.5} />
                            {b.partySize}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 text-xs text-stone-500">
                        {b.packageLabel} · £{b.pricePerHead} pp · £{b.pricePerHead * b.partySize}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                        <span>Heard: {b.heardFrom || "Not said"}</span>
                        {b.fromPopup && <Tag tone="off">Pop-up</Tag>}
                      </div>
                      <div className="mt-2 flex items-start justify-between gap-3">
                        <StatusBits b={b} />
                        <span className="pt-1 text-xs text-stone-500">Booked {fmt(b.createdAt)}</span>
                      </div>
                      <div className="mt-3">
                        <RowActions b={b} labels sending={confirmingId === b.id} onConfirm={() => askToConfirm(b)} onStatus={(s) => (s === "cancelled" ? openCancel(b) : setStatus(b.id, s))} onDelete={() => remove(b.id)} />
                      </div>
                    </li>
                  ))}
                </ul>

                {/* iPad and up: the table */}
                <div className={`${tableWrap} hidden px-2 md:block`}>
                  <table className={`${table} [&_td]:px-2.5 [&_th]:px-2.5`}>
                    <thead>
                      <tr>
                        <th>Guest</th>
                        <th>Arrives · booked</th>
                        <th>Party</th>
                        <th>Package</th>
                        <th>Heard</th>
                        <th>Status</th>
                        <th><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => (
                        <tr key={b.id} className={`hover:bg-sand-100 ${b.status === "cancelled" ? "text-stone-500" : ""}`}>
                          <td className="whitespace-nowrap">
                            <div>{b.name}</div>
                            <div className="text-xs text-stone-500">{b.email || "No email"}</div>
                            {b.phone && <div className="text-xs text-stone-500">{b.phone}</div>}
                          </td>
                          <td className="whitespace-nowrap">
                            <div className="font-medium tabular-nums">{b.arrivalTime}</div>
                            <div className="text-xs text-stone-500">{fmt(b.createdAt)}</div>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-4 w-4 text-stone-500" strokeWidth={1.5} />
                              {b.partySize}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            <div>{b.packageLabel}</div>
                            <div className="text-xs text-stone-500">£{b.pricePerHead} pp · £{b.pricePerHead * b.partySize}</div>
                          </td>
                          <td className="whitespace-nowrap text-[13px]">
                            {b.heardFrom || <span className="text-stone-500">Not said</span>}
                            {b.fromPopup && <span className="ml-1.5 inline-flex h-5 items-center rounded-full bg-sand-200 px-2 text-[11px] text-stone-600">Pop-up</span>}
                          </td>
                          <td><StatusBits b={b} /></td>
                          <td className="text-right">
                            <RowActions b={b} sending={confirmingId === b.id} onConfirm={() => askToConfirm(b)} onStatus={(s) => (s === "cancelled" ? openCancel(b) : setStatus(b.id, s))} onDelete={() => remove(b.id)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
          <div className="mt-1">
            <SheetFooter>
              <span className="text-stone-500">
                {bookings.length} {bookings.length === 1 ? "reservation" : "reservations"}
                {dayLabel ? ` for ${dayLabel}` : ""}
              </span>
            </SheetFooter>
          </div>
        </Sheet>

        <div className="contents lg:sticky lg:top-[96px] lg:max-h-[calc(100vh-112px)] lg:overflow-y-auto lg:flex lg:min-w-0 lg:flex-col lg:gap-3 lg:self-start">
          {cancelFor && (
            <section aria-label="Cancel bookings" className="order-first shrink-0 overflow-hidden rounded-[22px] bg-sand-50 text-stone-900 shadow-[0_20px_50px_-30px_rgba(0,0,0,0.6)] lg:order-none">
              <div className="flex items-center border-b border-sand-200 px-5 pb-3.5 pt-5">
                <h2 className="font-outfit text-[22px] font-normal tracking-tight">{cancelFor === "day" ? "Cancel this Sunday" : "Cancel booking"}</h2>
                <button type="button" onClick={() => setCancelFor(null)} className="ml-auto text-sm text-stone-500 transition hover:text-stone-900">Close</button>
              </div>
              <div className="px-5 py-4">
                <p className="text-[13px] leading-relaxed text-stone-700">
                  {cancelFor === "day"
                    ? `Cancels all ${cancelTargets.length} booking${cancelTargets.length === 1 ? "" : "s"} (${cancelTargets.reduce((n, b) => n + b.partySize, 0)} people) for ${prettyDate}. ${cancelWithEmail} ha${cancelWithEmail === 1 ? "s" : "ve"} an email.`
                    : `Cancels ${cancelFor.name}'s table for ${cancelFor.partySize} on ${prettyDate}.${cancelFor.email ? "" : " No email on this booking, so call them."}`}
                </p>
                <label className="mt-3 block text-[13px] text-stone-900" htmlFor="cancel-msg">Message in the email</label>
                <textarea
                  id="cancel-msg"
                  value={cancelMsg}
                  onChange={(e) => { setCancelMsg(e.target.value); setCancelPreview(""); }}
                  rows={10}
                  className="mt-1.5 w-full rounded-2xl border border-sand-300 bg-sand-100 px-3.5 py-3 text-[13px] leading-relaxed text-stone-900 outline-none focus:border-stone-500 focus:bg-sand-50"
                />
                <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
                  Comes after &ldquo;Your table for 4 at our Sunday Feast on {prettyDate || "the day"} has been cancelled.&rdquo; A blank line starts a new paragraph. {"{people}"} becomes their group size, and **words** go bold.
                </p>
                <div className="mt-2 flex items-center gap-3">
                  <button type="button" onClick={previewCancel} className="text-[13px] text-stone-900 underline underline-offset-2">{cancelPreview ? "Hide preview" : "Preview email"}</button>
                  <button type="button" onClick={() => { setCancelMsg(DEFAULT_CANCEL_MESSAGE); setCancelPreview(""); }} className="text-[13px] text-stone-500 underline underline-offset-2">Reset message</button>
                </div>
                {cancelPreview && (
                  <iframe title="Email preview" srcDoc={cancelPreview.replace("<body", `<style>table{width:100%!important;max-width:100%!important}body>table{padding:12px 8px!important}td{padding-left:18px!important;padding-right:18px!important}</style><body`)} sandbox="" className="mt-3 h-[520px] w-full rounded-2xl border border-sand-300 bg-white" />
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {cancelWithEmail > 0 && (
                    <button onClick={() => doCancel(true)} disabled={cancelBusy || !cancelMsg.trim()} className={btn.dark}>
                      {cancelBusy ? <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} /> : <Mail className="h-[18px] w-[18px]" strokeWidth={1.5} />}
                      {cancelFor === "day" ? `Cancel and email ${cancelWithEmail}` : "Cancel and email"}
                    </button>
                  )}
                  <button onClick={() => doCancel(false)} disabled={cancelBusy} className={btn.light}>
                    Cancel without email
                  </button>
                </div>
                {cancelNote && <p className="mt-3 text-[13px] text-red-700" role="status">{cancelNote}</p>}
              </div>
            </section>
          )}

          {mailOpen && (
            <EmailEveryonePanel
              className="order-first shrink-0 lg:order-none"
              dayLabel={dayLabel || prettyDate}
              withEmail={withEmail}
              allCount={allCount}
              scope={mailScope}
              onScope={setMailScope}
              scopeHelp={
                mailScope === "day"
                  ? `Goes to the ${withEmail} guest${withEmail === 1 ? "" : "s"} booked for ${prettyDate} with an email. Cancelled bookings are left out.`
                  : `One email each to everyone who has been to the Sunday Feast, even if they came more than once. Upcoming and cancelled bookings are left out.`
              }
              templates={mailTemplates}
              onLoadTemplate={(t) => { setMailSubject(t.subject); setMailMessage(t.body); setMailNote(`Loaded "${t.name}".`); }}
              onSaveTemplate={saveMailTemplate}
              subject={mailSubject}
              onSubject={setMailSubject}
              message={mailMessage}
              onMessage={setMailMessage}
              messagePlaceholder="Your message. Line breaks are kept."
              messageHint={<>Type {"{feast}"} for a link to book.</>}
              sending={mailing}
              onSend={sendMailAll}
              onClose={() => { setMailOpen(false); setMailNote(""); }}
              note={mailNote}
            />
          )}

          <Sheet label={summary.reservations > 0 ? "Heard about us and availability" : "Availability"} className="p-[18px]">
            {/* Where guests heard about the feast */}
            {summary.reservations > 0 && (
              <div className="mb-5">
                <SheetTitle>Heard about us</SheetTitle>
                <div className="mt-2.5">
                  {heardFrom.map((h) => {
                    const pct = summary.reservations ? Math.round((h.count / summary.reservations) * 100) : 0;
                    return (
                      <div key={h.label} className="grid h-[26px] grid-cols-[96px_1fr_64px] items-center gap-2.5 text-[13px]">
                        <span className="truncate text-stone-500">{h.label}</span>
                        <div className="h-2 overflow-hidden rounded-full bg-sand-200">
                          <div className="h-full rounded-full bg-honey-300" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-right tabular-nums">
                          {h.count} <span className="text-xs text-stone-500">{pct}%</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-xs text-stone-500">Counted per booking. The question is optional on the booking form.</p>
                <p className="mt-2.5 rounded-[14px] bg-sand-200 px-3.5 py-2.5 text-xs">
                  Booked through the website pop-up: <b className="font-medium tabular-nums">{summary.fromPopup ?? 0}</b>{" "}
                  <span className="text-stone-500">of {summary.reservations}</span>
                </p>
              </div>
            )}

            {/* Availability: block / unblock each upcoming Sunday */}
            <h2 className="font-outfit text-[17px] font-normal tracking-tight">Availability</h2>
            <div className="mt-2">
              {dateRows.length === 0 ? (
                <p className="py-3 text-xs text-stone-500">Loading dates…</p>
              ) : (
                dateRows.map((d) => (
                  <div key={d.date} className="border-t border-sand-200 py-3 text-[13px]">
                    <div className={`flex items-center gap-2 ${d.hidden ? "opacity-60" : ""}`}>
                      <span className="whitespace-nowrap text-[15px]" title={d.prettyDate}>{shortDate(d.date, true)}</span>
                      {d.hidden ? <Tag tone="off">Hidden</Tag> : d.soldOut ? <Tag tone="bad">Sold out</Tag> : <Tag tone="ok">Open</Tag>}
                      <span className="ml-auto whitespace-nowrap text-xs text-stone-500">
                        {d.booked} booked{d.capacity !== null ? ` of ${d.capacity}` : ""}
                      </span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <label className="flex h-9 items-center gap-1.5 rounded-full border border-sand-300 bg-sand-100 pl-3 pr-1 text-xs text-stone-500 focus-within:border-stone-500 focus-within:bg-sand-50">
                        Max
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          defaultValue={d.capacity ?? ""}
                          placeholder="No limit"
                          aria-label={`Most covers for ${d.prettyDate}`}
                          onBlur={(e) => {
                            const raw = e.target.value.trim();
                            const next = raw === "" ? null : parseInt(raw);
                            if (next !== d.capacity) saveDate(d.date, { capacity: next });
                          }}
                          className="h-7 w-[64px] bg-transparent text-[13px] text-stone-900 outline-none placeholder:text-stone-500 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                      </label>
                      <button
                        onClick={() => saveDate(d.date, { blocked: !d.blocked })}
                        disabled={savingDate === d.date}
                        aria-label={`${d.blocked ? "Reopen" : "Mark sold out"} ${d.prettyDate}`}
                        className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs transition disabled:opacity-50 ${d.blocked ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" : "border-sand-300 bg-sand-50 text-stone-800 hover:border-red-200 hover:text-red-700"}`}
                      >
                        {savingDate === d.date ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} /> : d.blocked ? <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.75} /> : <Ban className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        {d.blocked ? "Reopen" : "Sold out"}
                      </button>
                      <button
                        onClick={() => saveDate(d.date, { hidden: !d.hidden })}
                        disabled={savingDate === d.date}
                        aria-label={`${d.hidden ? "Show" : "Hide"} ${d.prettyDate}`}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-sand-300 bg-sand-50 px-3 text-xs text-stone-800 transition hover:border-stone-300 disabled:opacity-50"
                      >
                        {d.hidden ? <Eye className="h-3.5 w-3.5" strokeWidth={1.75} /> : <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />}
                        {d.hidden ? "Show" : "Hide"}
                      </button>
                      {d.extra && (
                        <button
                          onClick={() => {
                            if (d.booked > 0 && !confirm(`${d.booked} booked for ${d.prettyDate}. Take it off the booking page anyway? Their bookings stay.`)) return;
                            saveDate(d.date, { open: false });
                          }}
                          disabled={savingDate === d.date}
                          aria-label={`Take ${d.prettyDate} off the booking page`}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-sand-300 bg-sand-50 px-3 text-xs text-stone-800 transition hover:border-red-200 hover:text-red-700 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            {/* Every Sunday on offer is sold out (or hidden): let the admin open the next one. */}
            {dateRows.length > 0 && !dateRows.some((d) => !d.soldOut && !d.hidden) && openable.length > 0 && (
              <div className="mt-1 border-t border-sand-200 pt-3">
                <p className="text-[13px] text-stone-900">Open another Sunday</p>
                <p className="mt-0.5 text-xs text-stone-500">Guests see the sold-out date crossed out and can book this one instead.</p>
                <div className="mt-2.5 flex items-center gap-2">
                  <select
                    value={openPick || openable[0].date}
                    onChange={(e) => setOpenPick(e.target.value)}
                    aria-label="Sunday to open for booking"
                    className="h-9 rounded-full border border-sand-300 bg-sand-100 px-3 text-[13px] text-stone-900 outline-none focus:border-stone-500"
                  >
                    {openable.map((o) => (
                      <option key={o.date} value={o.date}>{shortDate(o.date, true)}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => { const pick = openPick || openable[0].date; setOpenPick(""); saveDate(pick, { open: true }); }}
                    disabled={!!savingDate}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-xs text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {savingDate ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} /> : <CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.75} />}
                    Open for booking
                  </button>
                </div>
              </div>
            )}
          </Sheet>
        </div>
      </div>
    </OwnLayout>
  );
}
