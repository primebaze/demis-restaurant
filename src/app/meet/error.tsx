"use client";

import { useEffect } from "react";
import { reportError } from "./call/CallProvider";

/**
 * A screen in the meetings app crashed. Instead of a blank white page: say so, offer to try
 * again, and quietly tell the server what went wrong (so it can be fixed).
 */
export default function MeetError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { reportError("screen", error); }, [error]);
  const btn = { height: 52, border: 0, borderRadius: 26, fontSize: 15, fontWeight: 500, fontFamily: "inherit", cursor: "pointer" } as const;
  return (
    <div style={{ minHeight: "100dvh", background: "#111111", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px", boxSizing: "border-box" }}>
      <div style={{ width: "100%", maxWidth: 360, display: "flex", flexDirection: "column", gap: 12, textAlign: "center" }}>
        <h1 style={{ margin: 0, fontSize: 21, fontWeight: 600 }}>This screen didn&rsquo;t load</h1>
        <p style={{ margin: "0 0 8px", fontSize: 14, color: "#a3a3a3", lineHeight: 1.5 }}>We&rsquo;ve been told about it. If you&rsquo;re in a call, it&rsquo;s still going.</p>
        <button onClick={reset} style={{ ...btn, background: "#ffffff", color: "#111111" }}>Try again</button>
        <button onClick={() => window.location.assign("/meet")} style={{ ...btn, background: "#232323", color: "#ffffff" }}>Back to Home</button>
      </div>
    </div>
  );
}
