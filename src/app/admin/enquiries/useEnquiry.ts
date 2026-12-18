"use client";

import { useCallback, useEffect, useState } from "react";
import type { EnquiryRow } from "@/lib/enquiries";

/**
 * For the order and booking forms opened from an enquiry ("?enquiry=<id>" in the address):
 * loads the enquiry to fill the form in, and marks it confirmed once the real thing is saved.
 */
export function useEnquiryPrefill() {
  const [enquiry, setEnquiry] = useState<EnquiryRow | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("enquiry");
    if (!id) return;
    fetch(`/api/admin/enquiries/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => b?.enquiry?.status === "open" && setEnquiry(b.enquiry))
      .catch(() => {});
  }, []);
  const markConfirmed = useCallback(
    async (ref: string) => {
      if (!enquiry) return;
      await fetch(`/api/admin/enquiries/${enquiry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", ref }),
      }).catch(() => {});
    },
    [enquiry],
  );
  // The first note is what the guest asked for; later ones are follow-up calls, which don't belong on the booking.
  const notesText = enquiry?.notes[0]?.text || "";
  return { enquiry, markConfirmed, notesText };
}
