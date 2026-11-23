"use client";

import { useState, type CSSProperties } from "react";
import { Icon, personColourLight, initial, firstName, BRANCH } from "../ui";
import { ManagerFrame, PageHead, PAGE as C, panel, btnWhite, useJson, postJson } from "../ManagerShell";

/* 37 · Lateness: rota shifts against clock-ins. Values from the design canvas. */

type Status = "on_time" | "late" | "excused" | "no_show" | "not_in_yet" | "upcoming";
type Shift = { date: string; start: string; end: string; branch: string; clockIn: string | null; minsLate: number; status: Status; reason: string; excusedBy: string; runningLateMins: number | null };
type Data = {
  period: string; from: string; to: string; grace: number; alertAfter: number;
  stats: { shifts: number; onTimePct: number | null; late: number; noShows: number; minsLost: number; avgLate: number; flagged: string[] };
  people: { id: number; name: string; branch: string; shifts: { date: string; start: string; status: Status; minsLate: number }[]; late: number; noShows: number; excused: number; minsLost: number; pattern: string; streak: number; flagged: boolean }[];
  notInYet: (Shift & { id: number; name: string; lateThisMonth: number })[];
  runningLate: (Shift & { id: number; name: string })[];
  recent: (Shift & { id: number; name: string })[];
};

const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const DAYSHORT = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
const mono = "var(--font-geist-mono), 'Geist Mono', monospace";

/** One shift as a small bar: green on time, amber 5 to 15 min late, dark orange over 15 or no-show, outlined excused. */
const bar = (s: { status: Status; minsLate: number }): CSSProperties => {
  const base: CSSProperties = { width: 12, height: 22, borderRadius: 4, flex: "none" };
  if (s.status === "on_time") return { ...base, background: "#16a34a" };
  if (s.status === "excused") return { ...base, border: "2px solid #a8a29e", boxSizing: "border-box" };
  if (s.status === "no_show" || s.minsLate > 15) return { ...base, background: "#c2410c" };
  return { ...base, background: "#f59e0b" };
};
const what = (s: { status: Status; minsLate: number; date: string; start: string }) =>
  `${DAYSHORT(s.date)} ${s.start}: ${s.status === "on_time" ? "on time" : s.status === "excused" ? "excused" : s.status === "no_show" ? "didn't clock in" : `${s.minsLate} min late`}`;

export default function LatenessPage() {
  const [period, setPeriod] = useState("4w");
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const { data, error, reload } = useJson<Data>(`/api/meet/lateness?period=${period}${branch ? `&branch=${branch}` : ""}`, [period, branch]);

  async function act(body: object, key: string, done: string) {
    setBusy(key);
    const r = await postJson("/api/meet/lateness", body);
    setBusy("");
    setNote(r.ok ? done : r.data.error || "Couldn't do that");
    if (r.ok) reload();
  }

  const stat = (l: string, v: string, sub: string, hot = false) => (
    <div style={hot ? { borderRadius: 20, background: C.coralBg, padding: 16 } : { borderRadius: 20, background: "#ffffff", padding: 16, boxShadow: "0 1px 2px rgba(20,20,20,0.05)" }}>
      <p style={{ margin: 0, fontSize: 13, color: hot ? "#9a3412" : C.sub }}>{l}</p>
      <p style={{ margin: "6px 0 0", fontSize: 28, fontWeight: 600, letterSpacing: "-0.03em", color: hot ? C.coral : C.ink }}>{v}</p>
      <p style={{ margin: "2px 0 0", fontSize: 12, color: hot ? "#9a3412" : C.sub }}>{sub}</p>
    </div>
  );
  const s = data?.stats;
  const pill = (on: boolean): CSSProperties => ({ height: 32, padding: "0 14px", border: 0, borderRadius: 16, background: on ? "#ffffff" : "transparent", fontSize: 13, fontWeight: on ? 600 : 500, fontFamily: "inherit", boxShadow: on ? "0 1px 2px rgba(20,20,20,0.08)" : "none", cursor: "pointer", color: C.ink });

  return (
    <ManagerFrame current="lateness" badges={{ lateness: data?.notInYet.length || 0 }}>
      <PageHead over="Clock-ins against the rota" title="Lateness">
        <div role="group" aria-label="Period" style={{ display: "flex", gap: 4, padding: 4, borderRadius: 20, background: "#ebe7e2" }}>
          {([["week", "This week"], ["4w", "Last 4 weeks"], ["3m", "3 months"]] as const).map(([k, l]) => <button key={k} aria-pressed={period === k} onClick={() => setPeriod(k)} style={pill(period === k)}>{l}</button>)}
        </div>
        <label style={{ ...btnWhite, position: "relative" }}><Icon name="storefront" size={19} />{branch ? BRANCH[branch] : "Both branches"}<Icon name="expand_more" size={18} />
          <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}>
            <option value="">Both branches</option><option value="cricklewood">Cricklewood</option><option value="streatham">Streatham</option>
          </select>
        </label>
      </PageHead>

      {error && <p role="alert" style={{ margin: 0, color: "#b91c1c" }}>{error}</p>}
      {note && <p role="status" style={{ margin: 0, fontSize: 13, color: C.body }}>{note}</p>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
        {stat("Shifts started on time", s?.onTimePct == null ? "–" : `${s.onTimePct}%`, s ? `${s.shifts} shifts` : "")}
        {stat("Late arrivals", s ? String(s.late) : "–", s ? (s.noShows ? `and ${s.noShows} didn't clock in` : `of ${s.shifts} shifts`) : "")}
        {stat("Time lost", s ? hm(s.minsLost) : "–", s?.late ? `Average ${s.avgLate} min when late` : "")}
        {stat("Late 3 times or more", s ? String(s.flagged.length) : "–", s?.flagged.length ? s.flagged.join(", ") : "In the last 4 weeks", !!s?.flagged.length)}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <section aria-labelledby="per-h" style={{ ...panel, flex: "999 1 520px", minWidth: 0, padding: 18, overflowX: "auto" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
            <h2 id="per-h" style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>By person</h2>
            <div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: C.sub }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 14, borderRadius: 5, background: "#16a34a" }} />On time</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 14, borderRadius: 5, background: "#f59e0b" }} />{data?.grace ?? 5} to 15 min late</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 14, borderRadius: 5, background: "#c2410c" }} />Over 15 min or no clock-in</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 14, borderRadius: 5, border: "2px solid #a8a29e", boxSizing: "border-box" }} />Excused</span>
            </div>
          </div>
          {!data && !error && <p style={{ margin: 0, color: C.sub }}>Loading…</p>}
          {data && data.people.length === 0 && <p style={{ margin: 0, color: C.sub }}>No shifts on the rota in this period.</p>}
          {data && data.people.length > 0 && (
            <table style={{ width: "100%", minWidth: 620, borderCollapse: "separate", borderSpacing: "0 4px", fontSize: 14 }}>
              <thead>
                <tr style={{ fontSize: 12, color: C.sub }}>
                  <th scope="col" style={{ textAlign: "left", fontWeight: 500, padding: "0 8px 6px" }}>Person</th>
                  <th scope="col" style={{ textAlign: "left", fontWeight: 500, padding: "0 8px 6px" }}>Shift by shift</th>
                  <th scope="col" style={{ textAlign: "right", fontWeight: 500, padding: "0 8px 6px" }}>Late</th>
                  <th scope="col" style={{ textAlign: "right", fontWeight: 500, padding: "0 8px 6px" }}>Time lost</th>
                  <th scope="col" style={{ textAlign: "left", fontWeight: 500, padding: "0 8px 6px" }}>Pattern</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => {
                  const col = personColourLight(p.id);
                  const hot = p.flagged;
                  return (
                    <tr key={p.id} style={hot ? { background: "#fff8f5" } : undefined}>
                      <th scope="row" style={{ textAlign: "left", fontWeight: 500, padding: 8, borderRadius: "12px 0 0 12px", whiteSpace: "nowrap" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}><span style={{ width: 28, height: 28, borderRadius: "50%", background: col.bg, color: col.fg, fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{initial(p.name)}</span>{firstName(p.name)} <span style={{ fontWeight: 400, color: C.sub }}>{BRANCH[p.branch] || ""}</span></span>
                      </th>
                      <td style={{ padding: "0 8px" }}>
                        <span role="img" aria-label={`${p.shifts.length} shifts: ${p.late} late, ${p.noShows} without a clock-in, ${p.excused} excused`} style={{ display: "inline-flex", flexWrap: "wrap", gap: 3, maxWidth: 360 }}>
                          {p.shifts.slice(-24).map((sh, i) => <span key={i} title={what(sh)} style={bar(sh)} />)}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", padding: "0 8px", fontWeight: 600, color: hot ? C.coral : C.ink }}>{p.late + p.noShows}</td>
                      <td style={{ textAlign: "right", padding: "0 8px", fontFamily: mono, fontSize: 13 }}>{hm(p.minsLost)}</td>
                      <td style={{ padding: "0 8px", borderRadius: "0 12px 12px 0" }}>
                        {p.pattern ? <span style={{ display: "inline-flex", alignItems: "center", height: 24, padding: "0 10px", borderRadius: 12, background: "#fde4da", color: "#9a3412", fontSize: 12, fontWeight: 500, whiteSpace: "nowrap" }}>{p.pattern}</span>
                          : p.late + p.noShows === 0 ? <span style={{ fontSize: 13, color: "#047857" }}>{p.streak ? `${p.streak} on time in a row` : "On time"}</span>
                          : <span style={{ fontSize: 13, color: C.sub }}>{p.excused ? `${p.excused} excused` : "No pattern"}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p style={{ margin: 0, fontSize: 12, color: C.sub }}>Late means clocked in more than {data?.grace ?? 5} minutes after the shift starts on the rota they were sent. Hover a bar for the day and times.</p>
        </section>

        <div style={{ flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <section aria-labelledby="now-h" style={{ ...panel, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2 id="now-h" style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Not in yet</h2>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 22, padding: "0 9px", borderRadius: 11, background: C.coralBg, color: C.coral, fontSize: 12, fontWeight: 600 }}><span style={{ width: 6, height: 6, borderRadius: "50%", background: C.accent }} />Live</span>
            </div>
            {data && data.notInYet.length === 0 && data.runningLate.length === 0 && <p style={{ margin: 0, fontSize: 13, color: C.sub }}>Everyone whose shift has started is in.</p>}
            {(data?.notInYet || []).map((r) => {
              const col = personColourLight(r.id);
              return (
                <div key={`${r.id}${r.start}`} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, borderRadius: 18, background: "#fff8f5" }}>
                    <span style={{ width: 36, height: 36, flex: "none", borderRadius: "50%", background: col.bg, color: col.fg, fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center" }}>{initial(r.name)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}><p style={{ margin: 0, fontWeight: 500 }}>{firstName(r.name)}</p><p style={{ margin: "2px 0 0", fontSize: 12, color: C.sub }}>Shift started {r.start}{BRANCH[r.branch] ? ` · ${BRANCH[r.branch]}` : ""}</p></div>
                    <span style={{ fontFamily: mono, fontSize: 15, fontWeight: 500, color: C.coral }}>{r.minsLate} min</span>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button disabled={!!busy} onClick={() => act({ action: "nudge", clockinId: r.id, date: r.date, start: r.start }, `n${r.id}`, `${firstName(r.name)} has been nudged.`)} style={{ flex: 1, height: 40, border: 0, borderRadius: 20, background: C.ink, color: "#ffffff", fontSize: 14, fontWeight: 500, fontFamily: "inherit", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer" }}><Icon name="notifications" size={18} />{busy === `n${r.id}` ? "Sending…" : `Nudge ${firstName(r.name)}`}</button>
                    <button disabled={!!busy} onClick={() => act({ action: "excuse", clockinId: r.id, date: r.date, start: r.start }, `e${r.id}`, `${firstName(r.name)}'s shift is excused.`)} style={{ height: 40, padding: "0 14px", border: 0, borderRadius: 20, background: C.page, fontSize: 14, fontWeight: 500, fontFamily: "inherit", cursor: "pointer", color: C.ink }}>Excuse</button>
                  </div>
                </div>
              );
            })}
            {(data?.runningLate || []).map((r) => (
              <div key={`rl${r.id}${r.start}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, borderRadius: 18, background: C.page }}>
                <Icon name="alarm" size={20} style={{ color: "#b45309" }} />
                <div style={{ flex: 1, minWidth: 0 }}><p style={{ margin: 0, fontWeight: 500 }}>{firstName(r.name)} is running late</p><p style={{ margin: "2px 0 0", fontSize: 12, color: C.sub }}>Shift {r.start} · said about {r.runningLateMins} min{r.reason ? `: "${r.reason}"` : ""}</p></div>
              </div>
            ))}
          </section>

          <section aria-labelledby="rec-h" style={{ ...panel, padding: 18, gap: 4 }}>
            <h2 id="rec-h" style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 600 }}>Recent late arrivals</h2>
            {data && data.recent.length === 0 && <p style={{ margin: 0, fontSize: 13, color: C.sub }}>No one was late in this period.</p>}
            {(data?.recent || []).map((r) => (
              <div key={`${r.id}${r.date}${r.start}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: `1px solid ${C.line}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ margin: 0, fontWeight: 500 }}>{firstName(r.name)} · {DAYSHORT(r.date)}</p>
                  <p style={{ margin: "2px 0 0", fontSize: 12, color: C.sub }}>Due {r.start}, {r.clockIn ? <>in at <span style={{ fontFamily: mono }}>{r.clockIn}</span></> : "didn't clock in"}{r.reason ? ` · "${r.reason}"` : ""}{r.status === "excused" && r.excusedBy ? ` · Excused by ${firstName(r.excusedBy)}` : ""}</p>
                </div>
                <span style={{ fontWeight: r.status === "excused" ? 500 : 600, color: r.status === "excused" ? C.sub : r.status === "no_show" || r.minsLate > 15 ? C.coral : "#b45309", whiteSpace: "nowrap" }}>{r.status === "no_show" ? "No clock-in" : `${r.minsLate} min`}</span>
                {r.status === "excused"
                  ? <button disabled={!!busy} onClick={() => act({ action: "excuse", clockinId: r.id, date: r.date, start: r.start, excused: false }, `u${r.id}${r.date}`, "No longer excused.")} style={{ height: 32, padding: "0 12px", borderRadius: 16, border: `1px solid ${C.field}`, background: "transparent", fontSize: 12, color: C.sub, fontFamily: "inherit", cursor: "pointer" }}>Excused</button>
                  : <button disabled={!!busy} onClick={() => act({ action: "excuse", clockinId: r.id, date: r.date, start: r.start }, `x${r.id}${r.date}`, `${firstName(r.name)}'s ${DAYSHORT(r.date)} is excused.`)} style={{ height: 32, padding: "0 12px", border: 0, borderRadius: 16, background: C.page, fontSize: 12, fontWeight: 500, fontFamily: "inherit", cursor: "pointer", color: C.ink }}>Excuse</button>}
              </div>
            ))}
          </section>
        </div>
      </div>
      <p style={{ margin: "0 4px", fontSize: 12, color: C.sub }}>Shift times come from the rota you sent, clock-in times from the clock-in app. Approved hours fixes count; a fix for &ldquo;Tablet not working&rdquo; isn&rsquo;t counted as late. Managers get a notification when someone isn&rsquo;t in {data?.alertAfter ?? 10} minutes after their shift starts.</p>
    </ManagerFrame>
  );
}
