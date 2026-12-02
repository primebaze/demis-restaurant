"use client";

import { useEffect, useState, useCallback, type ReactNode } from "react";
import EmailEveryonePanel from "@/components/admin/EmailEveryonePanel";
import {
  CalendarX2, Check, CircleCheck, Clock, Forward, Loader2, Mail, MailPlus, Trash2, Undo2, UserCheck, Users,
} from "lucide-react";
import { OwnLayout, PageHead, GlassStats, Sheet, SheetTitle, SheetFooter, Tag, Empty, btn, table, tableWrap, type Tone } from "@/components/admin/ui";

type Booking = {
  id: string; date: string; prettyDate: string; branch: string; branchName: string; name: string; email: string; phone: string; partySize: number; arrivalTime: string;
  pricePerHead: number; heardFrom: string; status: string; confirmSentAt: string | null; confirmedAt: string | null; createdAt: string;
};
type Summary = { reservations: number; people: number; confirmed: number; cancelled: number; revenue: number };
type BranchRow = { branch: string; name: string; capacity: number | null; booked: number; spotsLeft: number | null; soldOut: boolean };
type NightRow = { date: string; prettyDate: string; over: boolean; branches: BranchRow[] };

/** "2026-12-23" to "Wed 23 Dec". */
function shortNight(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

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

const BRANCH_TABS = [
  { key: "", label: "Both" },
  { key: "cricklewood", label: "Cricklewood" },
  { key: "streatham", label: "Streatham Hill" },
];

function fmt(s: string) {
  return new Date(s).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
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

type RowActionProps = { b: Booking; sending: boolean; onConfirm: () => void; onStatus: (status: string) => void; onDelete: () => void };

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
    if (b.status === "booked") items.push(<button key="a" onClick={() => onStatus("arrived")} className={btn.small}>{arrivedIcon}Arrived</button>);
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
  if (b.status === "booked") {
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

const EMPTY: Summary = { reservations: 0, people: 0, confirmed: 0, cancelled: 0, revenue: 0 };

export default function AdminChristmasEvePage() {
  const [branch, setBranch] = useState(""); // "" = both
  const [night, setNight] = useState(""); // "" = both nights
  const [dates, setDates] = useState<{ date: string; prettyDate: string }[]>([]);
  const [prettyDate, setPrettyDate] = useState("");
  const [hours, setHours] = useState("");
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY);
  const [heardFrom, setHeardFrom] = useState<{ label: string; count: number }[]>([]);
  const [nights, setNights] = useState<NightRow[]>([]);
  const [bookingsOpen, setBookingsOpen] = useState<boolean | null>(null);
  const [over, setOver] = useState(false);
  const [notMigrated, setNotMigrated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingOpen, setSavingOpen] = useState(false);
  const [savingCap, setSavingCap] = useState("");
  const [capNote, setCapNote] = useState("");

  // "Email everyone" composer
  const [mailOpen, setMailOpen] = useState(false);
  const [mailSubject, setMailSubject] = useState("");
  const [mailMessage, setMailMessage] = useState("");
  const [mailing, setMailing] = useState(false);
  const [mailNote, setMailNote] = useState("");
  // "day" = guests booked for Christmas Eve (on screen); "all" = past Sunday Feast and Buffet guests.
  const [mailScope, setMailScope] = useState<"day" | "all">("day");
  const [allCount, setAllCount] = useState<number | null>(null);

  type MailTemplate = { key: string; name: string; subject: string; body: string };
  const [mailTemplates, setMailTemplates] = useState<MailTemplate[]>([]);

  // "Ask guests to confirm": everyone on screen, or one guest
  const [confirming, setConfirming] = useState(false);
  const [confirmNote, setConfirmNote] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const withEmail = bookings.filter((b) => b.status !== "cancelled" && b.email).length;
  const branchLabel = BRANCH_TABS.find((t) => t.key === branch)?.label || "Both";
  const nightLabel = night ? dates.find((d) => d.date === night)?.prettyDate || night : "";
  const who = `${night ? `on ${nightLabel}` : "on both nights"} ${branch ? `at ${branchLabel}` : "at both branches"}`;

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (night) q.set("date", night);
      if (branch) q.set("branch", branch);
      const res = await fetch(`/api/admin/christmas-eve${q.toString() ? `?${q}` : ""}`);
      const d = await res.json();
      setBookings(d.bookings || []);
      setSummary(d.summary || EMPTY);
      setHeardFrom(d.heardFrom || []);
      setNights(d.nights || []);
      setDates(d.dates || []);
      setPrettyDate(d.prettyDate || "");
      setHours(d.hours || "");
      setBookingsOpen(typeof d.open === "boolean" ? d.open : true);
      setOver(!!d.over);
      setNotMigrated(!!d.notMigrated);
    } finally {
      setLoading(false);
    }
  }, [branch, night]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const fetchMailTemplates = useCallback(async () => {
    const res = await fetch("/api/admin/mailing/templates?scope=xmas");
    if (!res.ok) return;
    const data = await res.json();
    setMailTemplates(data.templates || []);
  }, []);

  useEffect(() => { fetchMailTemplates(); }, [fetchMailTemplates]);

  async function toggleBookings() {
    if (bookingsOpen === null) return;
    const next = !bookingsOpen;
    if (!next && !confirm("Turn off Christmas Eve Set Menu bookings? Guests won't be able to book either night, at either branch, until you turn them back on.")) return;
    setSavingOpen(true);
    try {
      const res = await fetch("/api/admin/christmas-eve", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open", open: next }),
      });
      if (res.ok) setBookingsOpen(next);
    } finally {
      setSavingOpen(false);
    }
  }

  async function saveCapacity(date: string, b: string, raw: string, current: number | null) {
    const value = raw.trim() === "" ? null : Number(raw.trim());
    if (value === current) return;
    if (value !== null && (!Number.isInteger(value) || value < 0)) { setCapNote("Enter a whole number, or leave it empty for no limit."); return; }
    setSavingCap(`${date}|${b}`);
    setCapNote("");
    try {
      const res = await fetch("/api/admin/christmas-eve", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "capacity", date, branch: b, capacity: value }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setCapNote(d.error || "Couldn't save that.");
      await fetchData();
    } finally {
      setSavingCap("");
    }
  }

  async function setStatus(id: string, status: string) {
    await fetch(`/api/admin/christmas-eve/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
    });
    fetchData();
  }
  async function remove(id: string) {
    if (!confirm("Delete this reservation?")) return;
    await fetch(`/api/admin/christmas-eve/${id}`, { method: "DELETE" });
    fetchData();
  }

  async function saveMailTemplate() {
    const name = window.prompt("Save this email as:", "")?.trim();
    if (!name) return;
    const res = await fetch("/api/admin/mailing/templates", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, subject: mailSubject, body: mailMessage, scope: "xmas" }),
    });
    if (!res.ok) { setMailNote("Could not save that one."); return; }
    await fetchMailTemplates();
    setMailNote(`Saved as "${name}".`);
  }

  function openMail() {
    const opening = !mailOpen;
    setMailOpen(opening);
    if (!opening) return;
    if (withEmail === 0) setMailScope("all");
    fetch("/api/admin/christmas-eve/mail?scope=all")
      .then((r) => r.json())
      .then((d) => setAllCount(typeof d.total === "number" ? d.total : 0))
      .catch(() => setAllCount(0));
  }

  async function sendMail() {
    if (!mailSubject.trim() || !mailMessage.trim()) { setMailNote("Add a subject and a message first."); return; }
    const all = mailScope === "all";
    const total = all ? allCount ?? 0 : withEmail;
    const question = all
      ? `Email all ${total} past Sunday Feast and Sunday Buffet guests? Each person gets one email. Anyone already booked for Christmas Eve is left out.`
      : `Email all ${total} guest${total === 1 ? "" : "s"} booked ${who}?`;
    if (!confirm(question)) return;
    setMailing(true);
    setMailNote("");
    let sent = 0, failed = 0, offset: number | null = 0;
    try {
      // The server sends 25 at a time; keep asking until it says we're done.
      while (offset !== null) {
        const res: Response = await fetch("/api/admin/christmas-eve/mail", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: all ? "all" : "day", date: night, branch, offset, subject: mailSubject, message: mailMessage }),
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

  async function askToConfirm(b?: Booking) {
    const prompt = b
      ? `Send ${b.name} the confirmation email now?`
      : `Email all ${withEmail} guest${withEmail === 1 ? "" : "s"} booked ${who} a link to confirm they're coming?`;
    if (!confirm(prompt)) return;
    if (b) setConfirmingId(b.id); else setConfirming(true);
    setConfirmNote("");
    try {
      const res = await fetch("/api/admin/christmas-eve/confirm-request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: night, branch, id: b?.id }),
      });
      const d = await res.json();
      if (!res.ok) { setConfirmNote(d.error || "Could not send."); return; }
      setConfirmNote(b ? `Confirmation email sent to ${b.name}.` : `Confirmation request sent to ${d.sent} of ${d.total}${d.failed ? ` (${d.failed} failed)` : ""}.`);
      fetchData();
    } finally {
      if (b) setConfirmingId(null); else setConfirming(false);
    }
  }

  return (
    <OwnLayout>
      <PageHead
        title="Christmas Eve Set Menu"
        subtitle={`${prettyDate || "23 & 24 December"} · Cricklewood and Streatham Hill${hours ? ` · ${hours}` : ""}`}
        actions={
          <>
            <div
              className={`${gseg} gap-3 pl-[18px] pr-2 text-[15px] font-light text-white`}
              title={bookingsOpen === false ? "Guests see “Bookings closed” and can’t reserve. Existing reservations are kept." : "Guests can reserve on the Christmas Eve page."}
            >
              <span>Bookings {bookingsOpen === null ? "…" : bookingsOpen ? "on" : "off"}</span>
              <button
                onClick={toggleBookings}
                disabled={bookingsOpen === null || savingOpen}
                role="switch"
                aria-checked={!!bookingsOpen}
                aria-label="Christmas Eve bookings"
                className={`relative h-[30px] w-[52px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${bookingsOpen ? "bg-honey-300" : "bg-white/25"}`}
              >
                <span className={`absolute left-[3px] top-[3px] h-6 w-6 rounded-full bg-sand-50 shadow transition-transform ${bookingsOpen ? "translate-x-[22px]" : ""}`} />
              </button>
            </div>
            <div className={gseg} role="group" aria-label="Choose a night">
              {[{ date: "", label: "Both nights" }, ...dates.map((d) => ({ date: d.date, label: shortNight(d.date).replace(/ \w+$/, "") }))].map((t) => (
                <button
                  key={t.date || "both"}
                  onClick={() => setNight(t.date)}
                  aria-pressed={night === t.date}
                  className={`${gsegBtn} ${night === t.date ? "bg-sand-50 font-normal text-stone-900" : "text-white hover:bg-white/10"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className={gseg} role="group" aria-label="Choose a branch">
              {BRANCH_TABS.map((t) => (
                <button
                  key={t.key || "both"}
                  onClick={() => setBranch(t.key)}
                  aria-pressed={branch === t.key}
                  className={`${gsegBtn} ${branch === t.key ? "bg-sand-50 font-normal text-stone-900" : "text-white hover:bg-white/10"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      {notMigrated && (
        <p className="mb-4 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="status">
          <span className="font-medium">The Christmas Eve table isn&rsquo;t in the database yet.</span> Run <code>npx prisma db push</code>, then reload.
        </p>
      )}
      {over ? (
        <p className="mb-4 rounded-[18px] bg-sand-200 px-4 py-3 text-sm text-stone-800" role="status">
          Christmas Eve has passed, so guests can no longer book. The reservations stay here.
        </p>
      ) : bookingsOpen === false ? (
        <p className="mb-4 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="status">
          <span className="font-medium">Christmas Eve bookings are off.</span> Guests see “Bookings closed” and can’t reserve. Existing reservations are kept.
        </p>
      ) : null}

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
            <SheetTitle>Reservations</SheetTitle>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => askToConfirm()} disabled={withEmail === 0 || confirming} className={`${btn.primary} h-10 px-4 text-sm`}>
                {confirming ? <Loader2 className="h-[18px] w-[18px] animate-spin" strokeWidth={1.75} /> : <CircleCheck className="h-[18px] w-[18px]" strokeWidth={1.75} />}
                {confirming ? "Sending…" : `Ask guests to confirm${withEmail ? ` (${withEmail})` : ""}`}
              </button>
              <button onClick={openMail} aria-expanded={mailOpen} className={mailOpen ? btn.dark : btn.light}>
                <Mail className="h-[18px] w-[18px]" strokeWidth={1.5} />
                Email everyone{withEmail ? ` (${withEmail})` : ""}
              </button>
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
              <Empty>No reservations {who} yet.</Empty>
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
                            <a href={`tel:${b.phone.replace(/\s+/g, "")}`} className="text-xs text-stone-500 underline-offset-2 hover:underline">{b.phone}</a>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-xs text-stone-500">{shortNight(b.date)}</div>
                          <div className="font-medium tabular-nums">{b.arrivalTime}</div>
                          <div className="mt-0.5 inline-flex items-center gap-1 text-sm">
                            <Users className="h-4 w-4 text-stone-500" strokeWidth={1.5} />
                            {b.partySize}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 text-xs text-stone-500">
                        {b.branchName} · £{b.pricePerHead} pp · £{b.pricePerHead * b.partySize}
                      </div>
                      <div className="mt-0.5 text-xs text-stone-500">Heard: {b.heardFrom || "Not said"}</div>
                      <div className="mt-2 flex items-start justify-between gap-3">
                        <StatusBits b={b} />
                        <span className="pt-1 text-xs text-stone-500">Booked {fmt(b.createdAt)}</span>
                      </div>
                      <div className="mt-3">
                        <RowActions b={b} labels sending={confirmingId === b.id} onConfirm={() => askToConfirm(b)} onStatus={(s) => setStatus(b.id, s)} onDelete={() => remove(b.id)} />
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
                        <th>Night · arrives</th>
                        <th>Party</th>
                        <th>Branch</th>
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
                            <div className="font-medium tabular-nums">{shortNight(b.date)} · {b.arrivalTime}</div>
                            <div className="text-xs text-stone-500">Booked {fmt(b.createdAt)}</div>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-4 w-4 text-stone-500" strokeWidth={1.5} />
                              {b.partySize}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            <div>{b.branchName}</div>
                            <div className="text-xs text-stone-500">£{b.pricePerHead} pp · £{b.pricePerHead * b.partySize}</div>
                          </td>
                          <td className="whitespace-nowrap text-[13px]">{b.heardFrom || <span className="text-stone-500">Not said</span>}</td>
                          <td><StatusBits b={b} /></td>
                          <td className="text-right">
                            <RowActions b={b} sending={confirmingId === b.id} onConfirm={() => askToConfirm(b)} onStatus={(s) => setStatus(b.id, s)} onDelete={() => remove(b.id)} />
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
                {bookings.length} {bookings.length === 1 ? "reservation" : "reservations"} {who}
              </span>
            </SheetFooter>
          </div>
        </Sheet>

        <div className="contents lg:sticky lg:top-[96px] lg:max-h-[calc(100vh-112px)] lg:overflow-y-auto lg:flex lg:min-w-0 lg:flex-col lg:gap-3 lg:self-start">
          {mailOpen && (
            <EmailEveryonePanel
              className="order-first lg:order-none"
              dayLabel={`${night ? shortNight(night) : "both nights"}${branch ? `, ${branchLabel}` : ""}`}
              withEmail={withEmail}
              allCount={allCount}
              scope={mailScope}
              onScope={setMailScope}
              scopeHelp={
                mailScope === "day"
                  ? `Goes to the ${withEmail} guest${withEmail === 1 ? "" : "s"} booked ${who} with an email. Cancelled bookings are left out.`
                  : "One email each to everyone who has been to the Sunday Feast or the Sunday Buffet. Anyone already booked for the Christmas Eve Set Menu, and anyone who unsubscribed, is left out."
              }
              templates={mailTemplates}
              onLoadTemplate={(t) => { setMailSubject(t.subject); setMailMessage(t.body); setMailNote(`Loaded "${t.name}".`); }}
              onSaveTemplate={saveMailTemplate}
              subject={mailSubject}
              onSubject={setMailSubject}
              message={mailMessage}
              onMessage={setMailMessage}
              messagePlaceholder="Your message. Line breaks are kept."
              messageHint={<>Type {"{xmas}"} for a link to book.</>}
              sending={mailing}
              onSend={sendMail}
              onClose={() => { setMailOpen(false); setMailNote(""); }}
              note={mailNote}
            />
          )}

          <Sheet label="Spaces and heard about us" className="p-[18px]">
            {/* The most people each branch takes, night by night */}
            <h2 className="font-outfit text-[17px] font-normal tracking-tight">Spaces</h2>
            {nights.map((n) => (
              <div key={n.date} className="mt-3">
                <div className="flex items-center gap-2 text-[13px] font-medium">
                  {n.prettyDate}
                  {n.over && <Tag tone="off">Passed</Tag>}
                </div>
                {n.branches.map((b) => {
                  const k = `${n.date}|${b.branch}`;
                  return (
                    <div key={k} className="mt-2 flex items-center gap-2 border-t border-sand-200 pt-2.5 text-[13px]">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{b.name}</span>
                        <span className="block text-xs text-stone-500">
                          {b.booked} booked{b.capacity !== null ? ` of ${b.capacity}` : ""}{b.soldOut ? " · full" : ""}
                        </span>
                      </span>
                      <label className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-sand-300 bg-sand-100 pl-3 pr-1 text-xs text-stone-500 focus-within:border-stone-500 focus-within:bg-sand-50">
                        Max
                        <input
                          key={`${k}-${b.capacity}`}
                          type="number"
                          inputMode="numeric"
                          min={0}
                          defaultValue={b.capacity ?? ""}
                          placeholder="No limit"
                          aria-label={`Most people at ${b.name} on ${n.prettyDate}`}
                          onBlur={(e) => saveCapacity(n.date, b.branch, e.target.value, b.capacity)}
                          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                          className="h-7 w-[64px] bg-transparent text-[13px] text-stone-900 outline-none placeholder:text-stone-500 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                        {savingCap === k && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />}
                      </label>
                    </div>
                  );
                })}
              </div>
            ))}
            <p className="mt-3 text-xs text-stone-500">
              {capNote || "The most people each branch takes on each night. When it's reached, that branch shows Sold out for that night. Leave it empty for no limit."}
            </p>

            {summary.reservations > 0 && (
              <div className="mt-5">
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
              </div>
            )}
          </Sheet>
        </div>
      </div>
    </OwnLayout>
  );
}
