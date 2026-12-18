/**
 * Enquiries: bookings or orders asked for by phone or message, taken in admin and followed up later.
 * Shared by the admin pages and the API (no server-only imports here).
 */

export const ENQUIRY_KINDS = [
  { value: "table", label: "Table booking", confirm: "Confirm as table booking" },
  { value: "feast", label: "Sunday Feast", confirm: "Confirm as Sunday Feast booking" },
  { value: "sunday_buffet", label: "Sunday Buffet", confirm: "Confirm as Sunday Buffet booking" },
  { value: "christmas_eve", label: "Christmas Eve", confirm: "Confirm as Christmas Eve table" },
  { value: "bulk", label: "Christmas order", confirm: "Create Christmas order" },
  { value: "set_menu", label: "Set Menu", confirm: "Create Set Menu group" },
  { value: "group_buffet", label: "Group Buffet", confirm: "Create Group Buffet booking" },
  { value: "other", label: "Other", confirm: "Mark as done" },
] as const;
export type EnquiryKind = (typeof ENQUIRY_KINDS)[number]["value"];
export const ENQUIRY_KIND_VALUES = ENQUIRY_KINDS.map((k) => k.value) as readonly string[];
export const kindLabel = (k: string) => ENQUIRY_KINDS.find((x) => x.value === k)?.label || "Other";
/** "1 person", "20 people" for orders; "1 guest", "6 guests" otherwise. */
export const partyText = (k: string, n: number) => (k === "bulk" ? `${n} ${n === 1 ? "person" : "people"}` : `${n} ${n === 1 ? "guest" : "guests"}`);


export const ENQUIRY_VIA = [
  { value: "phone", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "social", label: "Social media" },
  { value: "person", label: "In person" },
] as const;
export const viaLabel = (v: string) => ENQUIRY_VIA.find((x) => x.value === v)?.label || "Phone call";

export const BRANCH_NAMES: Record<string, string> = { cricklewood: "Cricklewood", streatham: "Streatham Hill" };

export type EnquiryNote = { at: string; by: string; text: string };

export type EnquiryRow = {
  id: string;
  kind: string;
  via: string;
  branch: string;
  date: string;
  timeText: string;
  partySize: number;
  name: string;
  phone: string;
  email: string;
  status: "open" | "confirmed" | "closed";
  closedReason: string;
  confirmedRef: string;
  notes: EnquiryNote[];
  createdBy: string;
  createdAt: string;
  doneAt: string | null;
};
